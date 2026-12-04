use super::kmz::Stop;
use super::points;
use super::sheet::{Days, Trip};
use crate::names::match_key;
use crate::sdk::gtfs;
use crate::sdk::prelude::*;

use std::collections::{BTreeMap, BTreeSet, HashMap};

const VALIDITY: (&str, &str) = ("20260101", "20991231");

pub struct Variant {
  pub stops: Vec<Stop>,
  pub shape: Option<Vec<(f64, f64)>>,
}

pub type Variants = HashMap<(String, String), Variant>;

pub fn gtfs(trips: &[Trip], variants: &Variants, agency: gtfs::Agency) -> Result<Vec<u8>> {
  let table = points::table();
  let mut feed = gtfs::Writer::default();
  let mut stops: BTreeMap<&str, &Stop> = BTreeMap::new();
  let mut shapes: BTreeSet<(&str, &str)> = BTreeSet::new();
  let mut services: BTreeSet<Days> = BTreeSet::new();
  let mut routes: BTreeMap<&str, HashMap<(&str, bool), usize>> = BTreeMap::new();
  let (mut without_variant, mut unanchored) = (0usize, 0usize);

  for v in trips {
    let Some(variant) = variants.get(&(v.line.clone(), v.subline.clone())) else {
      without_variant += 1;
      continue;
    };
    let anchors = anchor(v, &variant.stops, &table);
    if anchors.len() < 2 {
      unanchored += 1;
      continue;
    }

    let shape = variant.shape.as_ref().map(|_| {
      shapes.insert((&v.line, &v.subline));
      format!("{}_{}", v.line, v.subline)
    });
    feed.add(gtfs::Trip {
      id: &v.service,
      route: &v.line,
      service: v.days.service_id(),
      direction: u8::from(v.inbound),
      shape: shape.as_deref(),
      headsign: anchors.last().map_or("", |&(i, _)| variant.stops[i].name.as_str()),
    });

    for (i, time) in times(&variant.stops, &anchors) {
      let stop = &variant.stops[i];
      feed.add(gtfs::StopTime { trip: &v.service, stop: &stop.code, time, sequence: i });
      stops.entry(&stop.code).or_insert(stop);
    }
    services.insert(v.days);
    *routes.entry(&v.line).or_default().entry((&v.subline, v.inbound)).or_default() += 1;
  }

  if without_variant + unanchored > 0 {
    tracing::warn!(without_stops = without_variant, unanchored = unanchored, "[codesa/feed] trips left out");
  }
  if routes.is_empty() {
    return Err(Error::External("CODESA feed came out empty".into()));
  }

  let agency_id = agency.id;
  feed.add(agency);
  for (code, p) in &stops {
    feed.add(gtfs::Stop { id: code, name: &p.name, location: p.location });
  }
  for (line, usage) in &routes {
    let main = usage.iter().max_by_key(|((sub, inbound), n)| (!inbound, **n, std::cmp::Reverse(*sub))).map(|(k, _)| k);
    let long_name = main
      .and_then(|(sub, _)| variants.get(&(line.to_string(), sub.to_string())))
      .and_then(|v| Some(format!("{} - {}", v.stops.first()?.name, v.stops.last()?.name)))
      .unwrap_or_default();
    feed.add(gtfs::Route { id: line, agency: agency_id, short_name: line, long_name: &long_name });
  }
  for days in &services {
    feed.add(gtfs::Service { id: days.service_id(), week: days.week(), start: VALIDITY.0, end: VALIDITY.1 });
  }
  for (line, sub) in &shapes {
    let Some(coords) = variants.get(&(line.to_string(), sub.to_string())).and_then(|v| v.shape.as_ref()) else {
      continue;
    };
    let id = format!("{line}_{sub}");
    for (sequence, &(lng, lat)) in coords.iter().enumerate() {
      feed.add(gtfs::ShapePoint { shape: &id, location: Point { lat, lng }, sequence });
    }
  }
  feed.finish()
}

pub fn anchor(trip: &Trip, stops: &[Stop], table: &HashMap<String, Vec<&str>>) -> Vec<(usize, u32)> {
  let mut out: Vec<(usize, u32)> = Vec::new();
  let mut day_offset = 0;

  for passing in &trip.passings {
    let Some(codes) = table.get(&match_key(&passing.stop)) else {
      continue;
    };
    let from = out.last().map_or(0, |&(i, _)| i + 1);
    let Some(i) = stops.iter().enumerate().skip(from).find(|(_, p)| codes.contains(&p.code.as_str())).map(|(i, _)| i)
    else {
      continue;
    };

    let mut minute = passing.minute + day_offset;
    if let Some(&(_, previous)) = out.last() {
      if minute + 720 < previous {
        day_offset += 24 * 60;
        minute += 24 * 60;
      } else if minute < previous {
        continue;
      }
    }
    out.push((i, minute));
  }
  out
}

fn times(stops: &[Stop], anchors: &[(usize, u32)]) -> Vec<(usize, u32)> {
  let mut distance = vec![0.0; stops.len()];
  for i in 1..stops.len() {
    distance[i] = distance[i - 1] + stops[i - 1].location.distance_to(&stops[i].location);
  }

  let mut out = Vec::new();
  for pair in anchors.windows(2) {
    let [(a, ta), (b, tb)] = [pair[0], pair[1]];
    let (ta, tb) = (f64::from(ta * 60), f64::from(tb * 60));
    let span = distance[b] - distance[a];
    for i in a..b {
      let f = if span > 0.0 { (distance[i] - distance[a]) / span } else { (i - a) as f64 / (b - a) as f64 };
      out.push((i, (ta + f * (tb - ta)).round() as u32));
    }
  }
  if let Some(&(b, tb)) = anchors.last() {
    out.push((b, tb * 60));
  }
  out
}
