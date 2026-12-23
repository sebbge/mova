use crate::api::StmApi;
use crate::api::cutcsa::CutcsaApi;
use crate::api::models::Subsystem;
use crate::sdk::prelude::*;

use std::collections::HashMap;
use std::sync::Arc;

#[derive(Clone)]
pub struct Stm {
  api: Arc<StmApi>,
  cutcsa: CutcsaArrivals,
}
impl Stm {
  pub fn new(api: Arc<StmApi>, cutcsa: Arc<CutcsaApi>) -> Self {
    Self { cutcsa: CutcsaArrivals::urban(cutcsa, api.clone()), api }
  }

  async fn im_upcoming(&self, stop_id: &str, lines: &[String]) -> Result<UpcomingByLine> {
    let by_line = self.api.upcoming_lines(stop_id, lines).await?;
    Ok(
      by_line.into_iter().map(|(line, buses)| (line, buses.into_iter().map(UpcomingArrival::from).collect())).collect(),
    )
  }
}

#[async_trait::async_trait]
impl Feed for Stm {
  async fn version(&self) -> Result<String> {
    self.api.gtfs_version().await
  }

  async fn download(&self) -> Result<Static> {
    let (gtfs, ends) = tokio::join!(self.api.gtfs_download(), self.api.ends());
    let ends = ends.inspect_err(|e| tracing::warn!(error = ?e, "[stm/linevariants] GTFS headsigns kept")).ok();
    Ok(Static { gtfs: gtfs?, variants: vec![], lines_by_stop: None, ends })
  }

  fn route(&self, raw: &str) -> String {
    crate::names::route_name(raw)
  }

  fn company(&self, _: &str) -> Option<String> {
    None
  }

  fn stop(&self, raw: &str) -> StopName {
    crate::names::stop_name(raw)
  }
}

#[async_trait::async_trait]
impl Arrivals for Stm {
  async fn upcoming(&self, stop_id: &str, lines: &[String]) -> Result<UpcomingByLine> {
    let (im, cutcsa) = tokio::join!(self.im_upcoming(stop_id, lines), self.cutcsa.upcoming(stop_id, lines));
    let cutcsa =
      cutcsa.inspect_err(|e| tracing::warn!(stop = stop_id, error = ?e, "[cutcsa] IM alone")).unwrap_or_default();
    let mut by_line = match im {
      Ok(im) => im,
      Err(e) if !cutcsa.is_empty() => {
        tracing::warn!(stop = stop_id, error = ?e, "[stm/upcoming] CUTCSA alone");
        HashMap::new()
      }
      Err(e) => return Err(e),
    };
    for (line, arrivals) in cutcsa {
      let row = by_line.entry(line).or_default();
      for arrival in arrivals {
        match row.iter_mut().find(|u| u.bus.id == arrival.bus.id) {
          Some(same) => same.absorb(arrival),
          None => row.push(arrival),
        }
      }
    }
    Ok(by_line)
  }
}

#[derive(Clone)]
pub struct CutcsaArrivals {
  cutcsa: Arc<CutcsaApi>,
  im: Arc<StmApi>,
  calibration: Option<Calibration>,
}
impl CutcsaArrivals {
  const SUBURBAN: Calibration = Calibration { exact_s: 120, factor: 0.8 };

  pub fn urban(cutcsa: Arc<CutcsaApi>, im: Arc<StmApi>) -> Self {
    Self { cutcsa, im, calibration: None }
  }

  pub fn suburban(cutcsa: Arc<CutcsaApi>, im: Arc<StmApi>) -> Self {
    Self { cutcsa, im, calibration: Some(Self::SUBURBAN) }
  }
}

#[async_trait::async_trait]
impl Arrivals for CutcsaArrivals {
  async fn upcoming(&self, stop_id: &str, lines: &[String]) -> Result<UpcomingByLine> {
    let predictions = self.cutcsa.predictions(stop_id).await?;
    let wanted: Vec<_> = predictions.iter().filter_map(|p| Some((p.line(lines)?, p))).collect();
    if wanted.is_empty() {
      return Ok(UpcomingByLine::new());
    }
    let fleet = self.im.recent_fleet().await?;
    let units: HashMap<u32, _> =
      fleet.iter().filter(|b| b.bus.id.company == CutcsaApi::COMPANY).map(|b| (b.bus.id.unit, b)).collect();

    let mut by_line = UpcomingByLine::new();
    for (line, p) in wanted {
      let Some(im) = u32::try_from(p.unit).ok().and_then(|u| units.get(&u)) else { continue };
      by_line.entry(line.clone()).or_default().push(p.arrival(im, self.calibration));
    }
    Ok(by_line)
  }
}

pub struct StmFleet {
  api: Arc<StmApi>,
  subsystems: &'static [Subsystem],
}
impl StmFleet {
  pub fn new(api: Arc<StmApi>, subsystems: &'static [Subsystem]) -> Self {
    Self { api, subsystems }
  }
}

#[async_trait::async_trait]
impl Fleet for StmFleet {
  async fn fleet(&self) -> Result<Vec<BusEntry>> {
    self.api.buses(self.subsystems).await
  }
}
