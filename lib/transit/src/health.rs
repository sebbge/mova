use crate::sdk::provider::Provider;
use crate::tasks::FleetPoller;

use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};

#[derive(Default)]
pub(crate) struct Health {
  live: RwLock<HashMap<&'static str, (Instant, Option<Reason>)>>,
  started: AtomicBool,
  syncing: AtomicBool,
}
impl Health {
  const WINDOW: Duration = FleetPoller::DEMAND;

  pub fn observe<T>(&self, provider: &'static str, result: &crate::Result<T>) {
    let reason = match result {
      Ok(_) => None,
      Err(e) => match e.reason() {
        Some(reason) => Some(reason),
        None => return,
      },
    };
    let mut live = self.live.write().unwrap_or_else(|e| e.into_inner());
    live.insert(provider, (Instant::now(), reason));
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
          Some((_, Some(reason))) => Live::Down { reason: *reason },
          Some((_, None)) => Live::Up,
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
}

#[cfg(test)]
mod tests {
  use super::{Health, Live, Reason, Stage};
  use crate::Error;
  use crate::sdk::{provider::Provider, region::Region};

  use std::collections::BTreeMap;
  use std::sync::Arc;

  fn live(health: &Health) -> Live {
    let providers = [Arc::new(Provider::new("p", Region::UyMo, &[Region::UyMo]))];
    health.snapshot(&providers, &BTreeMap::new()).providers.remove("p").map(|p| p.live).unwrap_or(Live::Idle)
  }

  #[test]
  fn readings() {
    let health = Health::default();
    assert!(matches!(live(&health), Live::Idle));

    health.observe::<()>("p", &Err(Error::RateLimited));
    assert!(matches!(live(&health), Live::Down { reason: Reason::RateLimited }));

    health.observe::<()>("p", &Err(Error::NotFound("stop".into())));
    assert!(matches!(live(&health), Live::Down { reason: Reason::RateLimited }));

    health.observe("p", &Ok(()));
    assert!(matches!(live(&health), Live::Up));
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
