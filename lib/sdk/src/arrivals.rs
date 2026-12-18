use crate::Result;
use crate::vehicles::{BusEntry, Features};

use std::collections::HashMap;

pub type UpcomingByLine = HashMap<String, Vec<UpcomingArrival>>;

#[async_trait::async_trait]
pub trait Arrivals: Send + Sync {
  async fn upcoming(&self, stop_id: &str, lines: &[String]) -> Result<UpcomingByLine>;
}

#[derive(Clone, Debug)]
pub struct UpcomingArrival {
  pub bus: BusEntry,
  /// s
  pub eta_s: Option<i64>,
  /// s
  pub authority_s: Option<i64>,
  /// s
  pub operator_s: Option<i64>,
  pub operator: Option<Features>,
}

impl UpcomingArrival {
  pub fn absorb(&mut self, other: Self) {
    self.eta_s = self.eta_s.or(other.eta_s);
    self.authority_s = self.authority_s.or(other.authority_s);
    self.operator_s = self.operator_s.or(other.operator_s);
    self.operator = self.operator.take().or(other.operator);
  }
}

#[derive(Clone, Copy, Debug)]
pub struct Calibration {
  pub exact_s: i64,
  pub factor: f64,
}

impl Calibration {
  pub fn apply(self, secs: i64) -> i64 {
    secs.min(self.exact_s) + ((secs - self.exact_s).max(0) as f64 * self.factor).round() as i64
  }
}
