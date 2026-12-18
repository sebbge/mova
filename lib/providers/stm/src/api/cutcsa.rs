// https://cutcsa.com.uy/informacion/mapa
use super::models::StmLineBus;
use crate::CutcsaConfig;
use crate::sdk::arrivals::{Calibration, UpcomingArrival};
use crate::sdk::vehicles::{Access, BusEntry, Features};
use crate::sdk::{Error, Result, http};

use reqwest::StatusCode;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

type Predictions = Arc<[CutcsaPrediction]>;

pub struct CutcsaApi {
  http: reqwest::Client,
  url: String,
  predictions: Mutex<HashMap<String, (Instant, Predictions)>>,
}

impl CutcsaApi {
  pub const COMPANY: u32 = 50;

  pub fn new(config: CutcsaConfig) -> Result<Self> {
    for (key, value) in [("CUTCSA_URL", &config.api_url), ("CUTCSA_KEY", &config.key)] {
      if value.trim().is_empty() {
        return Err(Error::Config(format!("cutcsa: missing {key}")));
      }
    }
    let http = http::client(Duration::from_secs(8))?;
    let url = format!("{}/GetStopPrediction/V1/{}/", config.api_url.trim_end_matches('/'), config.key);
    Ok(Self { http, url, predictions: Mutex::default() })
  }
}

//# GET <CUTCSA>/GetStopPrediction/V1/{key}/{stop_id}

impl CutcsaApi {
  const TTL: Duration = Duration::from_secs(15);

  pub async fn predictions(&self, stop_id: &str) -> Result<Predictions> {
    if let Ok(mut cached) = self.predictions.lock() {
      cached.retain(|_, (at, _)| at.elapsed() < Self::TTL);
      if let Some((_, predictions)) = cached.get(stop_id) {
        return Ok(predictions.clone());
      }
    }

    let predictions = self.fetch(stop_id).await?;
    if let Ok(mut cached) = self.predictions.lock() {
      cached.insert(stop_id.to_owned(), (Instant::now(), predictions.clone()));
    }
    Ok(predictions)
  }

  async fn fetch(&self, stop_id: &str) -> Result<Predictions> {
    let res = http::fetch(self.http.get(format!("{}{stop_id}", self.url)), "[cutcsa/predictions]").await?;
    if res.status() == StatusCode::NO_CONTENT {
      return Ok(Arc::new([]));
    }
    let bytes = http::bytes(res, "[cutcsa/predictions]").await?;
    if bytes.is_empty() {
      return Ok(Arc::new([]));
    }
    let body: CutcsaPredictions = serde_json::from_slice(&bytes)
      .map_err(|e| Error::External(format!("cutcsa predictions at stop {stop_id}: {e}")))?;

    let predictions: Predictions = body.data.into_iter().filter(CutcsaPrediction::live).collect();
    tracing::info!(stop = stop_id, buses = predictions.len(), "[cutcsa/predictions] OK");
    Ok(predictions)
  }
}

#[derive(Deserialize)]
struct CutcsaPredictions {
  #[serde(rename = "PredictionsData", default)]
  data: Vec<CutcsaPrediction>,
}

// -1: no bus
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct CutcsaPrediction {
  pub route: String,
  #[serde(rename = "ExpectedTime")]
  pub minutes: i64,
  #[serde(rename = "UnitID")]
  pub unit: i64,
  #[serde(rename = "UniversalAccess")]
  pub accessible: bool,
  #[serde(rename = "TieneAireAc")]
  pub air_conditioning: bool,
  #[serde(rename = "TieneUsb")]
  pub usb: bool,
}

impl CutcsaPrediction {
  fn live(&self) -> bool {
    self.unit > 0 && self.minutes >= 0
  }

  pub fn line<'a>(&self, requested: &'a [String]) -> Option<&'a String> {
    let bare = |s: &str| s.split_whitespace().collect::<String>().to_uppercase();
    let route = bare(&self.route);
    requested.iter().find(|line| bare(line) == route)
  }

  pub fn arrival(&self, im: &StmLineBus, calibration: Option<Calibration>) -> UpcomingArrival {
    let secs = self.minutes * 60;
    UpcomingArrival {
      bus: BusEntry::from(im.clone()),
      eta_s: Some(calibration.map_or(secs, |c| c.apply(secs))),
      authority_s: None,
      operator_s: Some(secs),
      operator: Some(Features::from(self)),
    }
  }
}

impl From<&CutcsaPrediction> for Features {
  fn from(p: &CutcsaPrediction) -> Self {
    Features {
      access: Some(if p.accessible { Access::Accessible } else { Access::Inaccessible }),
      emissions: None,
      air_conditioning: Some(p.air_conditioning),
      heating: None,
      usb: Some(p.usb),
    }
  }
}

#[cfg(test)]
mod tests {
  use super::{CutcsaPrediction, CutcsaPredictions};

  #[test]
  fn keeps_live_rows() {
    let body: CutcsaPredictions = serde_json::from_value(serde_json::json!({ "PredictionsData": [
      { "Type": 1, "ExternalID": 3663, "Route": "124SD", "Destination": "MONTEVIDEO", "ExpectedTime": 4, "UnitID": 889,
        "UniversalAccess": true, "TieneAireAc": true, "TieneUsb": true, "IsPrediction": false, "NroServicio": 52,
        "VariantID": 5239, "RouteID": 2303 },
      { "Type": 1, "ExternalID": 3663, "Route": "100", "Destination": null, "ExpectedTime": -1, "UnitID": -1,
        "UniversalAccess": false, "TieneAireAc": false, "TieneUsb": false, "IsPrediction": false, "NroServicio": 0,
        "VariantID": -1, "RouteID": 1008 },
    ]}))
    .unwrap();
    let live: Vec<CutcsaPrediction> = body.data.into_iter().filter(CutcsaPrediction::live).collect();
    assert_eq!(live.len(), 1);

    let requested = ["124".to_string(), "124 SD".to_string()];
    assert_eq!(live[0].line(&requested), Some(&requested[1]));
    assert_eq!(live[0].line(&requested[..1]), None);
  }
}
