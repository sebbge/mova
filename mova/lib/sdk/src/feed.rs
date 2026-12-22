use crate::{Result, format};

use std::collections::HashMap;

pub type LinesByStop = HashMap<String, Vec<String>>;
pub type EndsByShape = HashMap<String, Ends>;

pub struct Ends {
  pub origin: Option<String>,
  pub destination: String,
}

/// Ids from the same feed's GTFS
pub struct Variant {
  pub id: String,
  pub route: String,
  pub direction: u8,
  pub origin: Option<String>,
  pub destination: String,
  pub stops: Vec<String>,
  pub shape: Option<String>,
}

pub struct Static {
  pub gtfs: Vec<u8>,
  pub variants: Vec<Variant>,
  pub lines_by_stop: Option<LinesByStop>,
  /// Per shape, overrides the destination
  pub ends: Option<EndsByShape>,
}

pub struct StopName {
  pub name: String,
  pub platform: Option<Platform>,
}

pub struct Platform {
  pub station: String,
  pub code: String,
}

#[async_trait::async_trait]
pub trait Feed: Send + Sync {
  async fn version(&self) -> Result<String>;
  async fn download(&self) -> Result<Static>;

  fn place(&self, raw: &str) -> String {
    format::place_name(raw)
  }
  fn route(&self, raw: &str) -> String {
    format::place_name(raw)
  }
  fn line(&self, raw: &str) -> String {
    format::line_name(raw)
  }
  fn company(&self, raw: &str) -> Option<String> {
    Some(format::company_name(raw))
  }

  fn stop(&self, raw: &str) -> StopName {
    StopName { name: self.place(raw), platform: None }
  }
}
