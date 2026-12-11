use super::long_distance::{Corridor, Trip};
use super::places::Place;
use crate::sdk::{Error, Result, gtfs};

use std::collections::{BTreeMap, HashMap};

const AGENCY_URL: &str = "https://www.gub.uy/ministerio-transporte-obras-publicas";
const DAYS: [&str; 7] = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sa", "Do"];

pub fn gtfs(
  trips: &[Trip],
  corridors: &HashMap<(String, String), Corridor>,
  places: &HashMap<&str, Place>,
) -> Result<Vec<u8>> {
  let mut feed = gtfs::Writer::default();
  let mut agency = BTreeMap::new();
  let mut routes = BTreeMap::new();
  let mut services = BTreeMap::new();
  let mut used = BTreeMap::new();
  let (mut holiday_only, mut unplaced, mut too_short) = (0usize, 0usize, 0usize);

  for t in trips {
    let Some(corridor) = corridors.get(&(t.company_code.clone(), t.line_code.clone())) else {
      continue;
    };
    let week = DAYS.map(|d| t.days.iter().any(|x| x == d));
    if !week.contains(&true) {
      holiday_only += 1;
      continue;
    }

    let placed: Vec<_> = t.passings.iter().filter(|p| places.contains_key(p.place.as_str())).collect();
    unplaced += t.passings.len() - placed.len();
    if placed.len() < 2 {
      too_short += 1;
      continue;
    }

    let service_id = format!(
      "{}-{}-{}",
      DAYS.iter().zip(week).filter(|(_, on)| *on).map(|(d, _)| *d).collect::<String>(),
      compact(&t.start),
      compact(&t.end)
    );
    feed.add(gtfs::Trip {
      id: &t.id,
      route: &corridor.route_id,
      service: &service_id,
      direction: corridor.direction_id,
      shape: None,
      headsign: &t.destination,
    });
    for (sequence, p) in placed.iter().enumerate() {
      feed.add(gtfs::StopTime { trip: &t.id, stop: &p.place, time: Some(p.minute * 60), sequence });
      used.entry(p.place.as_str()).or_insert(());
    }

    services.entry(service_id).or_insert((week, compact(&t.start), compact(&t.end)));
    agency.entry(t.company_code.clone()).or_insert_with(|| t.company.clone());
    routes.entry(corridor.route_id.clone()).or_insert((t.company_code.clone(), corridor));
  }

  if holiday_only + unplaced + too_short > 0 {
    tracing::warn!(holiday_only, unplaced, too_short, "[inter/feed] trips or stops left out");
  }
  if routes.is_empty() {
    return Err(Error::External("long-distance feed came out empty".into()));
  }

  for (id, name) in &agency {
    feed.add(gtfs::Agency { id, name, url: AGENCY_URL });
  }
  for code in used.keys() {
    if let Some(l) = places.get(code) {
      feed.add(gtfs::Stop { id: code, name: l.name, location: l.location });
    }
  }
  for (id, (agency, c)) in &routes {
    feed.add(gtfs::Route { id, agency, short_name: &c.short_name, long_name: &c.long_name });
  }
  for (id, (week, start, end)) in &services {
    feed.add(gtfs::Service { id, week: *week, start, end });
  }
  feed.finish()
}

fn compact(date: &str) -> String {
  date.replace('-', "")
}
