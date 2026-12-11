use crate::api::StmApi;
use crate::api::models::Subsystem;
use crate::sdk::prelude::*;

use std::sync::Arc;

#[derive(Clone)]
pub struct Stm {
  api: Arc<StmApi>,
}
impl Stm {
  pub fn new(api: Arc<StmApi>) -> Self {
    Self { api }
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

  fn stop(&self, raw: &str) -> StopName {
    crate::names::stop_name(raw)
  }
}

#[async_trait::async_trait]
impl Arrivals for Stm {
  async fn upcoming(&self, stop_id: &str, lines: &[String]) -> Result<UpcomingByLine> {
    let by_line = self.api.upcoming_lines(stop_id, lines).await?;
    Ok(
      by_line.into_iter().map(|(line, buses)| (line, buses.into_iter().map(UpcomingArrival::from).collect())).collect(),
    )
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
