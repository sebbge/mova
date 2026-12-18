use super::*;
use crate::scope::Scope;

mod repository;

//# Bus def
#[skip_serializing_none]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Bus {
  #[serde(flatten)]
  pub seen: BusEntry,
  #[serde(flatten)]
  pub card: UnitCard,

  pub headsign: Option<String>,
  pub service: Option<Service>,
  pub line_company: Option<String>,
  pub bearing_deg: Option<f64>,
  pub freshness: BusFreshness,
  pub still: bool,
  pub past_stop: bool,
}

#[derive(Default, Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BusFreshness {
  #[default]
  Live,
  LowPrecision,
  Imprecise,
}
impl BusFreshness {
  const LOW_PRECISION_S: i64 = 30;
  const GHOST_MAX_S: i64 = 70;

  pub fn from_missing_s(missing_s: i64) -> Option<Self> {
    if missing_s <= Self::LOW_PRECISION_S {
      Some(Self::LowPrecision)
    } else if missing_s <= Self::GHOST_MAX_S {
      Some(Self::Imprecise)
    } else {
      None
    }
  }
}

//# Line def
use super::stop::{StopKey, StopPass};
use super::unit::Claimant;
use crate::cache::Tracked;
use crate::sdk::arrivals::UpcomingByLine;
use crate::sdk::geo::Point;
use crate::sdk::provider::Service;
use crate::sdk::vehicles::{BusEntry, StopRef, UnitCard};

use std::time::Duration;

pub type Headsigns = (Vec<String>, Vec<String>);

/// Columns for `unnest`
#[derive(Default)]
struct Positions {
  ids: Vec<String>,
  lines: Vec<String>,
  lats: Vec<f64>,
  lngs: Vec<f64>,
  dests: Vec<Option<String>>,
  bearings: Vec<Option<f64>>,
  shapes: Vec<Option<String>>,
}

impl Positions {
  fn without_next_stop(buses: &[Bus]) -> Self {
    Self::of(buses.iter().filter(|b| b.seen.next_stop.is_none()))
  }

  fn without_shape<'a>(buses: impl Iterator<Item = &'a Bus>) -> Self {
    Self::of(buses.filter(|b| b.seen.shape_id.is_none() && !b.seen.line.is_empty()))
  }

  fn of<'a>(buses: impl Iterator<Item = &'a Bus>) -> Self {
    let mut p = Self::default();
    for b in buses {
      p.ids.push(b.seen.id.clone());
      p.lines.push(b.seen.line.clone());
      p.lats.push(b.seen.location.lat);
      p.lngs.push(b.seen.location.lng);
      p.dests.push(b.seen.destination.clone());
      p.bearings.push(b.bearing_deg);
      p.shapes.push(b.seen.shape_id.clone());
    }
    p
  }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Line {
  pub line_id: String,
  pub company: String,
  pub destination: Option<String>,
  pub buses: Vec<Bus>,
}

//# Bus impl
impl Bus {
  const STALE_DIST: f64 = 20.0;
  const BEARING_DIST: f64 = 3.0;
  const STALE_THRESHOLD: u8 = 3;

  pub fn live(seen: BusEntry) -> Self {
    Self {
      seen,
      card: UnitCard::default(),
      headsign: None,
      service: None,
      line_company: None,
      bearing_deg: None,
      freshness: BusFreshness::Live,
      still: false,
      past_stop: false,
    }
  }

  pub fn from_observation(mut obs: BusEntry, prev: Option<&Tracked>) -> (Self, u8) {
    let last = prev.map(|t| (&t.bus, t.stale_count));
    let repeated = last.filter(|(bus, _)| bus.seen.timestamp.is_some() && bus.seen.timestamp == obs.timestamp);

    let (bearing_deg, still, stale_count) = if let Some((bus, stale_count)) = repeated {
      (bus.bearing_deg, bus.still, stale_count)
    } else if let Some((bus, stale_count)) = last {
      let dist = bus.seen.location.distance_to(&obs.location);

      let bearing_deg =
        if dist >= Self::BEARING_DIST { Some(bus.seen.location.bearing_to(&obs.location)) } else { bus.bearing_deg };

      let (still, stale_count) = if dist < Self::STALE_DIST {
        let count = (stale_count + 1).min(Self::STALE_THRESHOLD);
        (count >= Self::STALE_THRESHOLD, count)
      } else {
        (false, 0)
      };

      (bearing_deg, still, stale_count)
    } else {
      (None, false, 0)
    };

    if still {
      obs.speed = Some(0.0);
    }
    (Self { bearing_deg, still, ..Self::live(obs) }, stale_count)
  }
}

//# Region
/// Bus with its provider
#[derive(Debug, Serialize)]
pub struct RegionBus {
  pub provider: String,
  #[serde(flatten)]
  pub bus: Bus,
}

//# Line impl
pub type Lines = HashMap<String, Line>;
impl Line {
  pub const FLEET_STALE: Duration = Duration::from_secs(60);
  /// GPS noise below this
  const AHEAD_M: f64 = 5.0;
  const FLEET_WAIT: Duration = Duration::from_secs(15);

  pub async fn fetch(state: &crate::Transit, scope: &Scope, line_ids: &[String]) -> crate::Result<Lines> {
    let tracker = state.cache.tracker();
    if scope.fleet().is_some() {
      tracker.touch(scope.provider);
    }

    let mut lines: Lines = HashMap::new();
    let mut uncached: Vec<String> = Vec::new();

    for line_id in line_ids {
      if let Some(cached) = Line::cache_get(&state.cache, scope.region.id(), scope.provider, line_id).await {
        lines.insert(line_id.clone(), cached);
      } else {
        uncached.push(line_id.clone());
      }
    }
    if uncached.is_empty() {
      Self::freshen(tracker, scope.provider, &mut lines).await;
      return Ok(lines);
    }

    if scope.fleet().is_some() {
      let view =
        tracker.wait_view(scope.provider, Self::FLEET_STALE, Self::FLEET_WAIT).await.ok_or(crate::Error::Timeout)?;
      for line_id in &uncached {
        let buses = view.by_line.get(line_id).cloned().unwrap_or_default();
        let line = Line::enrich(state, scope, line_id, buses).await;
        lines.insert(line_id.clone(), line);
      }
    }

    Self::freshen(tracker, scope.provider, &mut lines).await;
    Ok(lines)
  }

  /// Each bus with the newest pool reading
  async fn freshen(tracker: &crate::cache::BusTracker, provider: &str, lines: &mut Lines) {
    for bus in lines.values_mut().flat_map(|l| l.buses.iter_mut()) {
      let Some(latest) = tracker.get(provider, &bus.seen.id).await else {
        continue;
      };
      if latest.seen.timestamp > bus.seen.timestamp {
        bus.seen.location = latest.seen.location;
        bus.seen.timestamp = latest.seen.timestamp;
        bus.seen.speed = latest.seen.speed;
        bus.bearing_deg = latest.bearing_deg;
        bus.still = latest.still;
      }
    }
  }

  /// Arrival API buses into the pool, known ones only when closer to the stop
  pub async fn observe_upcoming(state: &crate::Transit, scope: &Scope, stop: &Point, upcoming: &mut UpcomingByLine) {
    let readings = upcoming.values().flatten().map(|u| (u.bus.id.as_str(), &u.bus.features));
    state.units.learn(&state.db, scope, Claimant::Provider, readings).await;
    let operator = upcoming.values().flatten().filter_map(|u| Some((u.bus.id.as_str(), u.operator.as_ref()?)));
    state.units.learn(&state.db, scope, Claimant::Operator, operator).await;

    let tracker = state.cache.tracker();
    let now = chrono::Utc::now();
    for u in upcoming.values_mut().flatten() {
      Self::own_stops(scope, &mut u.bus);
      let known = tracker.get(scope.provider, &u.bus.id).await;
      // timestamped: tracker decides, else distance to the stop
      let ahead = u.bus.timestamp.is_some()
        || known
          .as_ref()
          .is_none_or(|k| stop.distance_to(&u.bus.location) < stop.distance_to(&k.seen.location) - Self::AHEAD_M);
      let latest = if ahead {
        match u.bus.timestamp {
          Some(_) => tracker.observe(scope.provider, u.bus.clone()).await,
          None => tracker.observe_unstamped(scope.provider, BusEntry { timestamp: Some(now), ..u.bus.clone() }).await,
        }
      } else if let Some(k) = known {
        k
      } else {
        continue;
      };
      u.bus.location = latest.seen.location;
      u.bus.timestamp = latest.seen.timestamp;
      u.bus.speed = latest.seen.speed;
    }
  }

  /// Fleet buses of an authority, for small regions
  pub async fn region(state: &crate::Transit, region: &str) -> crate::Result<Vec<RegionBus>> {
    let scopes: Vec<Scope> = state.scopes().filter(|s| s.region.id() == region).collect();
    if scopes.is_empty() {
      return Err(crate::Error::NotFound(format!("unknown region: {region}")));
    }

    let mut views = tokio::task::JoinSet::new();
    for scope in scopes.into_iter().filter(|s| s.fleet().is_some()) {
      let state = state.clone();
      views.spawn(async move {
        let tracker = state.cache.tracker();
        tracker.touch(scope.provider);
        let view = tracker.wait_view(scope.provider, Self::FLEET_STALE, Self::FLEET_WAIT).await;
        (scope.provider, view)
      });
    }

    let mut buses = Vec::new();
    while let Some(joined) = views.join_next().await {
      match joined {
        Ok((provider, Some(view))) => buses.extend(
          view.by_line.values().flatten().map(|bus| RegionBus { provider: provider.to_string(), bus: bus.clone() }),
        ),
        Ok((provider, None)) => tracing::warn!(provider, "[fleet] no view in time, left out of region"),
        Err(e) => tracing::warn!(error = ?e, "[fleet] region view task failed"),
      }
    }
    Ok(buses)
  }

  pub async fn observe_fleet(state: &crate::Transit, scope: &Scope, fleet: Vec<BusEntry>) {
    let tracker = state.cache.tracker();
    let provider = scope.provider;
    if tracker.view(provider, Self::FLEET_STALE).await.is_none() {
      tracker.forget(provider).await;
    }

    let inferring = state.infers_stops(provider);
    let mut by_line: HashMap<String, Vec<Bus>> = HashMap::new();
    let mut seen_ids = HashSet::new();
    let mut passes = Vec::new();
    let mut points = Vec::new();
    for mut obs in fleet {
      if !seen_ids.insert(obs.id.clone()) {
        continue;
      }
      points.push(obs.location);
      Self::own_stops(scope, &mut obs);
      if inferring {
        let before = tracker.get(provider, &obs.id).await;
        passes.extend(StopPass::detect(scope, before.as_ref(), &obs));
      }
      let bus = tracker.observe(provider, obs).await;
      by_line.entry(bus.seen.line.clone()).or_default().push(bus);
    }
    StopPass::save(&state.db, scope, &passes).await;
    state.footprint.record(&state.db, provider, points).await;
    let readings = by_line.values().flatten().map(|b| (b.seen.id.as_str(), &b.seen.features));
    state.units.learn(&state.db, scope, Claimant::Provider, readings).await;

    let ghosts = Self::ghosts(tracker, provider, &seen_ids).await;
    tracing::debug!(provider, live = seen_ids.len(), ghosts = ghosts.len(), "[fleet] observed");
    for ghost in ghosts {
      by_line.entry(ghost.seen.line.clone()).or_default().push(ghost);
    }
    Self::bind_shapes(&state.db, scope, &mut by_line).await;
    Self::bind_routes(&state.db, scope, &mut by_line).await;
    for bus in by_line.values_mut().flatten() {
      state.units.bind(scope, bus);
    }

    Self::remember_companies(&state.db, scope, by_line.values().flatten()).await;
    tracker.publish(provider, by_line).await;
  }

  /// Nearest shape heading the bus's way
  async fn bind_shapes(db: &crate::Db, scope: &Scope, by_line: &mut HashMap<String, Vec<Bus>>) {
    let p = Positions::without_shape(by_line.values().flatten());
    if p.ids.is_empty() {
      return;
    }
    let shapes: HashMap<String, String> =
      Self::query_shapes(db, scope, &p).await.into_iter().map(|r| (r.bus_id, r.shape_id)).collect();
    for bus in by_line.values_mut().flatten() {
      if bus.seen.shape_id.is_none() {
        bus.seen.shape_id = shapes.get(&bus.seen.id).cloned();
      }
    }
  }

  async fn bind_routes(db: &crate::Db, scope: &Scope, by_line: &mut HashMap<String, Vec<Bus>>) {
    let lines: Vec<&str> = by_line.keys().map(String::as_str).filter(|l| !l.is_empty()).collect();
    if lines.is_empty() {
      return;
    }
    let mut routes: HashMap<String, (Service, Option<String>)> = Self::query_routes(db, scope, &lines)
      .await
      .into_iter()
      .map(|(line, service, company)| (line, (service.0, company)))
      .collect();
    for (line, buses) in by_line.iter_mut() {
      let (service, company) = routes.remove(line).map_or((None, None), |(s, c)| (Some(s), c));
      for bus in buses {
        bus.service = service;
        bus.line_company.clone_from(&company);
      }
    }
  }

  fn own_stops(scope: &Scope, bus: &mut BusEntry) {
    for stop in [&mut bus.stop, &mut bus.next_stop].into_iter().flatten() {
      stop.id = StopKey::new(scope.region, std::mem::take(&mut stop.id)).to_string();
    }
  }

  async fn ghosts(tracker: &crate::cache::BusTracker, provider: &str, seen_ids: &HashSet<String>) -> Vec<Bus> {
    let mut ghosts = Vec::new();
    for id in tracker.missing_ids(provider, seen_ids).await {
      let Some(freshness) = tracker.missing(provider, &id).await else {
        continue;
      };
      let Some(mut bus) = tracker.get(provider, &id).await else {
        continue;
      };
      if bus.seen.line.is_empty() || bus.seen.timestamp.is_none() || bus.seen.company.is_empty() {
        continue;
      }
      bus.freshness = freshness;
      bus.still = true;
      ghosts.push(bus);
    }
    ghosts
  }

  async fn enrich(state: &crate::Transit, scope: &Scope, line: &str, mut buses: Vec<Bus>) -> Self {
    let headsigns = Self::load_headsigns(state, scope, line).await;
    for bus in &mut buses {
      bus.headsign = Self::compute_headsign(&bus.seen.origin, &bus.seen.destination, &headsigns);
    }

    let missing_stops = Positions::without_next_stop(&buses);
    let (_, next_stops) = tokio::join!(
      Self::fill_missing_bearings(state, scope, line, &mut buses),
      Self::locate_next_stops(state, scope, line, missing_stops)
    );
    for bus in &mut buses {
      if let Some(stop) = next_stops.get(&bus.seen.id) {
        bus.seen.next_stop = Some(stop.clone());
      }
    }

    Self::cache_set(&state.cache, scope.region.id(), scope.provider, line, &buses).await;

    let destination = buses.first().map(|b| b.seen.destination.clone()).unwrap_or_default();
    let company = buses.first().map(|b| b.seen.company.clone()).unwrap_or_default();
    Self { line_id: line.to_string(), company, destination, buses }
  }

  async fn fill_missing_bearings(state: &crate::Transit, scope: &Scope, line: &str, positions: &mut [Bus]) {
    let missing: Vec<usize> =
      positions.iter().enumerate().filter(|(_, p)| p.bearing_deg.is_none()).map(|(i, _)| i).collect();

    if missing.is_empty() {
      return;
    }

    let mut p_ids: Vec<String> = Vec::with_capacity(missing.len());
    let mut p_lats: Vec<f64> = Vec::with_capacity(missing.len());
    let mut p_lngs: Vec<f64> = Vec::with_capacity(missing.len());
    let mut p_dests: Vec<Option<String>> = Vec::with_capacity(missing.len());

    for &i in &missing {
      let p = &positions[i];
      p_ids.push(p.seen.id.clone());
      p_lats.push(p.seen.location.lat);
      p_lngs.push(p.seen.location.lng);
      p_dests.push(p.seen.destination.clone());
    }

    let rows = Self::query_bearings(&state.db, scope, line, &p_ids, &p_lats, &p_lngs, &p_dests).await;

    let bearing_map: HashMap<&str, f64> =
      rows.iter().filter_map(|r| r.bearing_deg.map(|b| (r.bus_id.as_str(), b))).collect();

    for &i in &missing {
      let p = &mut positions[i];
      if let Some(&deg) = bearing_map.get(p.seen.id.as_str()) {
        p.bearing_deg = Some(deg);
        state.cache.tracker().set_bearing(scope.provider, &p.seen.id, deg).await;
      }
    }
  }

  /// Next stop ahead on the nearest shape, for sources without one
  async fn locate_next_stops(
    state: &crate::Transit,
    scope: &Scope,
    line: &str,
    p: Positions,
  ) -> HashMap<String, StopRef> {
    if p.ids.is_empty() {
      return HashMap::new();
    }

    let rows = Self::query_next_stops(&state.db, scope, line, &p).await;

    let public = |id| StopKey::new(scope.region, id).to_string();
    rows.into_iter().map(|r| (r.bus_id, StopRef { id: public(r.stop_id), name: r.stop_name })).collect()
  }

  async fn load_headsigns(state: &crate::Transit, scope: &Scope, route_short_name: &str) -> Headsigns {
    if let Some(cached) =
      Self::get_headsigns_cache(&state.cache, scope.region.id(), scope.provider, route_short_name).await
    {
      return cached;
    }

    let rows = Self::query_headsigns(&state.db, scope, route_short_name).await;

    let mut hs: Headsigns = (Vec::new(), Vec::new());
    for r in rows {
      if let Some(h) = r.destination {
        match r.direction_id {
          0 => hs.0.push(h),
          1 => hs.1.push(h),
          _ => {}
        }
      }
    }

    Self::set_headsigns_cache(&state.cache, scope.region.id(), scope.provider, route_short_name, &hs).await;
    hs
  }

  fn compute_headsign(origin: &Option<String>, destination: &Option<String>, headsigns: &Headsigns) -> Option<String> {
    let norm = |s: &str| s.to_uppercase().trim().to_string();
    let matches = |list: &[String], val: &str| list.iter().any(|h| norm(h) == val);

    let (hs0, hs1) = headsigns;

    if let Some(dest) = destination {
      let d = norm(dest);
      if matches(hs0, &d) {
        return Some("Ida".into());
      }
      if matches(hs1, &d) {
        return Some("Vuelta".into());
      }
    }

    if let Some(orig) = origin {
      let o = norm(orig);
      if matches(hs1, &o) {
        return Some("Ida".into());
      }
      if matches(hs0, &o) {
        return Some("Vuelta".into());
      }
    }

    None
  }

  pub fn collect_deduped(line_ids: &[String], bus_positions: &Lines) -> Vec<Bus> {
    let mut best: HashMap<String, usize> = HashMap::new();
    let mut deduped: Vec<Bus> = Vec::new();
    for line_id in line_ids {
      let Some(line) = bus_positions.get(line_id) else {
        continue;
      };
      for bus in &line.buses {
        if let Some(&idx) = best.get(&bus.seen.id) {
          if bus.freshness == BusFreshness::Live && deduped[idx].freshness != BusFreshness::Live {
            deduped[idx] = bus.clone();
          }
        } else {
          best.insert(bus.seen.id.clone(), deduped.len());
          deduped.push(bus.clone());
        }
      }
    }
    deduped
  }
}
