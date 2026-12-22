use crate::sdk::arrivals::UpcomingByLine;
use crate::sdk::provider::Provider;
use crate::sdk::vehicles::BusEntry;
use crate::tasks::FleetPoller;

use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};

enum Reading {
  Data,
  Empty,
  Failed(Reason),
}

#[derive(Default)]
pub(crate) struct Health {
  live: RwLock<HashMap<&'static str, (Instant, Reading)>>,
  started: AtomicBool,
  syncing: AtomicBool,
}
impl Health {
  const WINDOW: Duration = FleetPoller::DEMAND;

  pub fn observe_fleet(&self, provider: &'static str, result: &crate::Result<Vec<BusEntry>>) {
    match result {
      Ok(buses) if buses.is_empty() => self.record(provider, Reading::Empty),
      Ok(_) => self.record(provider, Reading::Data),
      Err(e) => self.fail(provider, e),
    }
  }

  pub fn observe_arrivals(&self, provider: &'static str, result: &crate::Result<UpcomingByLine>) {
    match result {
      Ok(upcoming) if upcoming.values().any(|buses| !buses.is_empty()) => self.record(provider, Reading::Data),
      Ok(_) => {}
      Err(e) => self.fail(provider, e),
    }
  }

  fn fail(&self, provider: &'static str, error: &crate::Error) {
    if let Some(reason) = error.reason() {
      self.record(provider, Reading::Failed(reason));
    }
  }

  fn record(&self, provider: &'static str, reading: Reading) {
    let mut live = self.live.write().unwrap_or_else(|e| e.into_inner());
    live.insert(provider, (Instant::now(), reading));
  }

  pub fn begin_sync(&self) {
    self.syncing.store(true, Ordering::Relaxed);
  }

  pub fn end_sync(&self) {
    self.syncing.store(false, Ordering::Relaxed);
    self.started.store(true, Ordering::Relaxed);
  }

  pub fn snapshot(&self, providers: &[Arc<Provider>], versions: &BTreeMap<String, String>) -> Snapshot {
    let live = self.live.read().unwrap_or_else(|e| e.into_inner());
    let providers = providers
      .iter()
      .map(|p| {
        let live = match live.get(p.id) {
          Some((at, _)) if at.elapsed() >= Self::WINDOW => Live::Idle,
          Some((_, Reading::Data)) => Live::Up,
          Some((_, Reading::Empty)) if p.profile.massive => Live::Down { reason: Reason::Empty },
          Some((_, Reading::Empty)) => Live::Empty,
          Some((_, Reading::Failed(reason))) => Live::Down { reason: *reason },
          None => Live::Idle,
        };
        (p.id, ProviderHealth { schedule: versions.contains_key(p.id), live })
      })
      .collect();

    let state = if self.started.load(Ordering::Relaxed) { Stage::Ready } else { Stage::Starting };
    let gtfs = if self.syncing.load(Ordering::Relaxed) { Gtfs::Syncing } else { Gtfs::Idle };
    Snapshot { state, gtfs, providers }
  }
}

//# Snapshot
#[derive(Serialize)]
pub struct Snapshot {
  pub state: Stage,
  pub gtfs: Gtfs,
  pub providers: BTreeMap<&'static str, ProviderHealth>,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
  Starting,
  Ready,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Gtfs {
  Idle,
  Syncing,
}

#[derive(Serialize)]
pub struct ProviderHealth {
  #[serde(rename = "static")]
  pub schedule: bool,
  #[serde(flatten)]
  pub live: Live,
}

#[derive(Serialize)]
#[serde(tag = "live", rename_all = "snake_case")]
pub enum Live {
  Up,
  Empty,
  Down { reason: Reason },
  Idle,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
  RateLimited,
  Timeout,
  Unreachable,
  BadResponse,
  Empty,
}

#[cfg(test)]
mod tests {
  use super::{Health, Live, Reading, Reason, Stage};
  use crate::Error;
  use crate::sdk::provider::{Profile, Provider};
  use crate::sdk::region::Region;

  use std::collections::BTreeMap;
  use std::sync::Arc;

  fn live(health: &Health, massive: bool) -> Live {
    let provider =
      Provider::new("p", "P", Region::UyMo, &[Region::UyMo]).profile(Profile { massive, ..Profile::default() });
    health.snapshot(&[Arc::new(provider)], &BTreeMap::new()).providers.remove("p").map(|p| p.live).unwrap_or(Live::Idle)
  }

  #[test]
  fn readings() {
    let health = Health::default();
    assert!(matches!(live(&health, false), Live::Idle));

    health.observe_fleet("p", &Err(Error::RateLimited));
    assert!(matches!(live(&health, false), Live::Down { reason: Reason::RateLimited }));

    health.observe_fleet("p", &Err(Error::NotFound("stop".into())));
    assert!(matches!(live(&health, false), Live::Down { reason: Reason::RateLimited }));

    health.record("p", Reading::Data);
    assert!(matches!(live(&health, false), Live::Up));
  }

  #[test]
  fn empty_fleet() {
    let health = Health::default();
    health.observe_fleet("p", &Ok(vec![]));
    assert!(matches!(live(&health, false), Live::Empty));
    assert!(matches!(live(&health, true), Live::Down { reason: Reason::Empty }));

    health.observe_arrivals("p", &Ok([("1".to_owned(), vec![])].into()));
    assert!(matches!(live(&health, false), Live::Empty));
  }

  #[test]
  fn starts_after_first_sync() {
    let health = Health::default();
    let state = |h: &Health| h.snapshot(&[], &BTreeMap::new()).state;
    assert!(state(&health) == Stage::Starting);
    health.begin_sync();
    health.end_sync();
    assert!(state(&health) == Stage::Ready);
  }
}
