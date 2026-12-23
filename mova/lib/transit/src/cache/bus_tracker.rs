use crate::entities::{
  bus::{Bus, BusFreshness},
  stop::StopArrival,
};
use crate::sdk::geo::Point;
use crate::sdk::vehicles::BusEntry;

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::{Notify, RwLock};
use tokio::time::Instant;

/// AVL time and position
#[derive(Clone, Copy, Debug)]
pub struct TrailPoint {
  pub t: i64,
  pub at: Point,
}

struct Trail {
  points: VecDeque<TrailPoint>,
}

#[derive(Clone)]
pub struct StopGhost {
  pub arrival: StopArrival,
  pub line: String,
  pub destination: Option<String>,
  seen: Instant,
}

impl StopGhost {
  pub fn new(arrival: StopArrival, line: String, destination: Option<String>) -> Self {
    Self { arrival, line, destination, seen: Instant::now() }
  }
  pub fn missing(&self) -> Option<(BusFreshness, Duration)> {
    let missing = self.seen.elapsed();
    BusFreshness::from_missing_s(missing.as_secs() as i64).map(|f| (f, missing))
  }
}

pub struct Tracked {
  pub bus: Bus,
  pub stale_count: u8,
  last_seen_epoch: i64,
}

impl Tracked {
  fn seen(bus: Bus, stale_count: u8) -> Self {
    Self { bus, stale_count, last_seen_epoch: chrono::Utc::now().timestamp() }
  }
}

pub struct FleetView {
  pub at: Instant,
  pub by_line: HashMap<String, Vec<Bus>>,
}

#[derive(Default)]
pub struct BusTracker {
  buses: RwLock<HashMap<String, Tracked>>,
  stops: RwLock<HashMap<String, HashMap<String, StopGhost>>>,
  views: RwLock<HashMap<String, Arc<FleetView>>>,
  failures: Mutex<HashMap<String, Instant>>,
  trails: RwLock<HashMap<String, Trail>>,
  demand: Mutex<HashMap<String, Instant>>,
  demanded: Notify,
  published: Notify,
}

impl BusTracker {
  /// Trail memory
  const TRAIL_S: i64 = 1800;

  /// Buses keyed by provider, stops by region
  pub fn key(provider: &str, bus_id: &str) -> String {
    format!("{provider}:{bus_id}")
  }

  pub fn split_key(key: &str) -> Option<(&str, &str)> {
    key.split_once(':')
  }

  fn stop_key(region: &str, stop_id: &str) -> String {
    format!("{region}:{stop_id}")
  }

  pub async fn get(&self, provider: &str, bus_id: &str) -> Option<Bus> {
    self.buses.read().await.get(&Self::key(provider, bus_id)).map(|t| t.bus.clone())
  }

  /// Raw ids
  pub async fn missing_ids(&self, provider: &str, seen_ids: &HashSet<String>) -> Vec<String> {
    let prefix = format!("{provider}:");
    self
      .buses
      .read()
      .await
      .keys()
      .filter_map(|key| key.strip_prefix(&prefix))
      .filter(|raw| !seen_ids.contains(*raw))
      .map(str::to_string)
      .collect()
  }

  /// Older readings count as seen without moving the bus
  pub async fn observe(&self, provider: &str, obs: BusEntry) -> Bus {
    self.record(provider, obs, true).await
  }

  /// Untimed reading: pool only, not the trail
  pub async fn observe_unstamped(&self, provider: &str, obs: BusEntry) -> Bus {
    self.record(provider, obs, false).await
  }

  async fn record(&self, provider: &str, obs: BusEntry, stamped: bool) -> Bus {
    let key = Self::key(provider, &obs.id);
    let mut map = self.buses.write().await;
    if let Some(prev) = map.get_mut(&key)
      && matches!((prev.bus.seen.timestamp, obs.timestamp), (Some(have), Some(got)) if got < have)
    {
      *prev = Tracked::seen(prev.bus.clone(), prev.stale_count);
      return prev.bus.clone();
    }
    let (bus, stale_count) = Bus::from_observation(obs, map.get(&key));
    map.insert(key.clone(), Tracked::seen(bus.clone(), stale_count));
    drop(map);
    if stamped {
      self.extend_trail(key, &bus).await;
    }
    bus
  }

  async fn extend_trail(&self, key: String, bus: &Bus) {
    let t = bus.seen.timestamp.map_or_else(|| chrono::Utc::now().timestamp(), |ts| ts.timestamp());
    let mut trails = self.trails.write().await;
    let trail = trails.entry(key).or_insert_with(|| Trail { points: VecDeque::new() });
    if trail.points.back().is_some_and(|p| p.t >= t) {
      return;
    }
    trail.points.push_back(TrailPoint { t, at: bus.seen.location });
    while trail.points.front().is_some_and(|p| p.t < t - Self::TRAIL_S) {
      trail.points.pop_front();
    }
  }

  /// Recent trails inside a bbox, any line
  pub async fn trails_within(
    &self,
    provider: &str,
    since: i64,
    (south, west, north, east): (f64, f64, f64, f64),
  ) -> Vec<Vec<TrailPoint>> {
    let prefix = Self::key(provider, "");
    let inside =
      |p: &TrailPoint| p.t >= since && (south..=north).contains(&p.at.lat) && (west..=east).contains(&p.at.lng);
    let trails = self.trails.read().await;
    trails
      .iter()
      .filter(|(key, _)| key.starts_with(&prefix))
      .map(|(_, trail)| trail.points.iter().filter(|p| inside(p)).copied().collect::<Vec<_>>())
      .filter(|points| points.len() >= 2)
      .collect()
  }

  pub async fn missing(&self, provider: &str, bus_id: &str) -> Option<BusFreshness> {
    let key = Self::key(provider, bus_id);
    let mut map = self.buses.write().await;
    let freshness = BusFreshness::from_missing_s(chrono::Utc::now().timestamp() - map.get(&key)?.last_seen_epoch);
    if freshness.is_none() {
      map.remove(&key);
    }
    freshness
  }

  pub async fn remove(&self, provider: &str, bus_id: &str) {
    self.buses.write().await.remove(&Self::key(provider, bus_id));
  }

  pub async fn forget(&self, provider: &str) {
    let prefix = format!("{provider}:");
    self.buses.write().await.retain(|key, _| !key.starts_with(&prefix));
  }

  pub async fn set_bearing(&self, provider: &str, bus_id: &str, bearing: f64) {
    if let Some(tracked) = self.buses.write().await.get_mut(&Self::key(provider, bus_id)) {
      tracked.bus.bearing_deg = Some(bearing);
    }
  }

  pub async fn stop_ghosts(&self, region: &str, stop_id: &str) -> HashMap<String, StopGhost> {
    self.stops.read().await.get(&Self::stop_key(region, stop_id)).cloned().unwrap_or_default()
  }

  pub async fn set_stop_ghosts(&self, region: &str, stop_id: &str, ghosts: Vec<(String, StopGhost)>) {
    if ghosts.is_empty() {
      return;
    }
    let mut stops = self.stops.write().await;
    stops.retain(|_, inner| {
      inner.retain(|_, ghost| ghost.missing().is_some());
      !inner.is_empty()
    });
    stops.entry(Self::stop_key(region, stop_id)).or_default().extend(ghosts);
  }

  pub async fn remove_stop_ghost(&self, region: &str, stop_id: &str, bus: &str) {
    let mut map = self.stops.write().await;
    let key = Self::stop_key(region, stop_id);
    if let Some(inner) = map.get_mut(&key) {
      inner.remove(bus);
      if inner.is_empty() {
        map.remove(&key);
      }
    }
  }

  //# fleet
  pub fn touch(&self, provider: &str) {
    if let Ok(mut demand) = self.demand.lock() {
      demand.insert(provider.to_string(), Instant::now());
    }
    self.demanded.notify_waiters();
  }

  pub fn demanded(&self, provider: &str, window: Duration) -> bool {
    let Ok(demand) = self.demand.lock() else {
      return true;
    };
    demand.get(provider).is_some_and(|at| at.elapsed() < window)
  }

  pub async fn await_demand(&self, provider: &str, window: Duration) {
    loop {
      let notified = self.demanded.notified();
      tokio::pin!(notified);
      notified.as_mut().enable();
      if self.demanded(provider, window) {
        return;
      }
      notified.await;
    }
  }

  pub async fn view(&self, provider: &str, max_age: Duration) -> Option<Arc<FleetView>> {
    self.views.read().await.get(provider).filter(|view| view.at.elapsed() < max_age).cloned()
  }

  pub async fn wait_view(&self, provider: &str, max_age: Duration, timeout: Duration) -> Option<Arc<FleetView>> {
    let deadline = Instant::now() + timeout;
    loop {
      let notified = self.published.notified();
      tokio::pin!(notified);
      notified.as_mut().enable();
      if let Some(view) = self.view(provider, max_age).await {
        return Some(view);
      }
      if self.failed(provider, max_age) {
        return None;
      }
      if tokio::time::timeout_at(deadline, notified).await.is_err() {
        return None;
      }
    }
  }

  pub async fn publish(&self, provider: &str, by_line: HashMap<String, Vec<Bus>>) {
    let view = Arc::new(FleetView { at: Instant::now(), by_line });
    self.views.write().await.insert(provider.to_string(), view);
    if let Ok(mut failures) = self.failures.lock() {
      failures.remove(provider);
    }
    self.published.notify_waiters();
  }

  pub fn fail(&self, provider: &str) {
    if let Ok(mut failures) = self.failures.lock() {
      failures.insert(provider.to_string(), Instant::now());
    }
    self.published.notify_waiters();
  }

  fn failed(&self, provider: &str, max_age: Duration) -> bool {
    self.failures.lock().is_ok_and(|failures| failures.get(provider).is_some_and(|at| at.elapsed() < max_age))
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[tokio::test]
  async fn failed_fleet_is_not_awaited() {
    let tracker = BusTracker::default();
    let wait = || tracker.wait_view("stm", Duration::from_secs(60), Duration::from_secs(60));

    let (view, ()) = tokio::join!(wait(), async { tracker.fail("stm") });
    assert!(view.is_none());

    tracker.publish("stm", HashMap::new()).await;
    assert!(wait().await.is_some());
  }
}
