use super::*;
use crate::sdk::geo::Point;

mod footprint;
mod repository;
pub(crate) use footprint::Footprint;

///# GET <MOVA>/coverage
#[derive(Debug, Serialize)]
#[serde(tag = "type", rename = "FeatureCollection")]
pub struct Coverage {
  pub features: Vec<ProviderCoverage>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename = "Feature")]
pub struct ProviderCoverage {
  pub properties: CoverageProperties,
  /// MultiPolygon
  pub geometry: serde_json::Value,
}

#[derive(Debug, Serialize)]
pub struct CoverageProperties {
  pub provider: String,
}

impl Coverage {
  const CELL_DEG: f64 = 0.005;
  const MIN_DAYS: i16 = 2;
  const WINDOW_DAYS: i32 = 60;
  const SIMPLIFY_DEG: f64 = 0.002;

  fn cell(point: Point) -> (i32, i32) {
    ((point.lng / Self::CELL_DEG).floor() as i32, (point.lat / Self::CELL_DEG).floor() as i32)
  }
}
