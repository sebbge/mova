use super::Variant;
use crate::sdk::prelude::*;

use std::collections::{BTreeSet, HashMap, HashSet};

pub struct Post {
  pub id: String,
  pub name: String,
  pub at: Point,
  pub lines: BTreeSet<String>,
  /// (variant, position)
  pub calls: Vec<(u32, usize)>,
}

struct Call<'a> {
  at: Point,
  heading: f64, // deg
  name: &'a str,
  line: String,
  variant: u32,
  position: usize,
}

impl Post {
  const REACH_M: f64 = 15.0;
  const SAME_WAY_DEG: f64 = 60.0;

  pub fn group(variants: &[Variant]) -> Vec<Self> {
    let mut calls: Vec<Call> = variants.iter().flat_map(Call::along).collect();
    calls.sort_by(|a, b| a.at.lat.total_cmp(&b.at.lat).then(a.at.lng.total_cmp(&b.at.lng)));

    let mut groups: Vec<Vec<&Call>> = Vec::new();
    for call in &calls {
      let joins = groups.iter_mut().find(|g| {
        let seed = g[0];
        seed.at.distance_to(&call.at) <= Self::REACH_M
          && turn(seed.heading, call.heading) <= Self::SAME_WAY_DEG
          && g.iter().all(|c| c.variant != call.variant)
      });
      match joins {
        Some(group) => group.push(call),
        None => groups.push(vec![call]),
      }
    }

    let mut taken = HashSet::new();
    groups.iter().map(|g| Self::of(g, &mut taken)).collect()
  }

  fn of(group: &[&Call], taken: &mut HashSet<String>) -> Self {
    let n = group.len() as f64;
    let at = Point {
      lat: group.iter().map(|c| c.at.lat).sum::<f64>() / n,
      lng: group.iter().map(|c| c.at.lng).sum::<f64>() / n,
    };
    let mut names: HashMap<&str, usize> = HashMap::new();
    for c in group {
      *names.entry(c.name).or_default() += 1;
    }
    let name = names.into_iter().max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(a.0))).map_or("", |(n, _)| n);
    Self {
      id: Self::id(&group[0].at, taken),
      name: name.to_string(),
      at,
      lines: group.iter().map(|c| c.line.clone()).collect(),
      calls: group.iter().map(|c| (c.variant, c.position)).collect(),
    }
  }

  /// ~11 m grid
  fn id(seed: &Point, taken: &mut HashSet<String>) -> String {
    let within_degree = |deg: f64| (deg.abs() * 1e4).round() as u64 % 10_000;
    let base = (within_degree(seed.lat) * 10_000 + within_degree(seed.lng)).to_string();
    let mut id = base.clone();
    for suffix in 'b'..='z' {
      if taken.insert(id.clone()) {
        break;
      }
      id = format!("{base}{suffix}");
    }
    id
  }
}

impl<'a> Call<'a> {
  fn along(variant: &'a Variant) -> Vec<Self> {
    let line = variant.line();
    let stops: Vec<(Point, &str)> =
      variant.stops.iter().filter_map(|s| Some((s.location()?, s.name.as_str()))).collect();
    let last = stops.len().saturating_sub(1);
    (0..stops.len())
      .map(|i| {
        let (from, to) = (stops[i.saturating_sub(1)].0, stops[(i + 1).min(last)].0);
        let (at, name) = stops[i];
        Call { at, heading: from.bearing_to(&to), name, line: line.clone(), variant: variant.route.id, position: i }
      })
      .collect()
  }
}

fn turn(a: f64, b: f64) -> f64 {
  let d = (a - b).rem_euclid(360.0);
  d.min(360.0 - d)
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::api::{Route, RouteStop};

  // (lat offset in m, name)
  fn variant(id: u32, line: &str, stops: &[(f64, &str)], northbound: bool) -> Variant {
    let mut stops: Vec<RouteStop> = stops
      .iter()
      .enumerate()
      .map(|(i, &(m, name))| {
        serde_json::from_value(serde_json::json!({
          "name": name, "lat": format!("{}", -31.4 + m / 111_320.0), "lng": "-57.96", "stop_sequence": i + 1,
        }))
        .unwrap()
      })
      .collect();
    if !northbound {
      stops.reverse();
    }
    let route = serde_json::from_value::<Route>(
      serde_json::json!({"id": id, "short_name": format!("L{line}"), "long_name": "A - B"}),
    )
    .unwrap();
    let shape = serde_json::from_value(serde_json::json!({"geojson": {"coordinates": []}})).unwrap();
    Variant { route, stops, shape }
  }

  #[test]
  fn joins_same_way_and_splits_sidewalks() {
    let a = variant(1, "1", &[(0.0, "Uruguay y Artigas"), (300.0, "Uruguay y Brasil")], true);
    let b = variant(2, "2", &[(4.0, "Uruguay y Artigas"), (300.0, "Uruguay y Brasil")], true);
    let back = variant(3, "1", &[(2.0, "Uruguay y Artigas"), (302.0, "Uruguay y Brasil")], false);

    let posts = Post::group(&[a, b, back]);
    assert_eq!(posts.len(), 4);
    let shared = posts.iter().filter(|p| p.lines.len() == 2).count();
    assert_eq!(shared, 2);
  }

  #[test]
  fn ids_ignore_publishing_order() {
    let ids = |vs: Vec<Variant>| {
      let mut ids: Vec<String> = Post::group(&vs).into_iter().map(|p| p.id).collect();
      ids.sort();
      ids
    };
    let make = || {
      vec![
        variant(1, "1", &[(0.0, "A"), (300.0, "B")], true),
        variant(2, "2", &[(4.0, "A"), (300.0, "B")], true),
        variant(3, "3", &[(1.0, "A"), (301.0, "B")], false),
      ]
    };
    let mut reversed = make();
    reversed.reverse();
    let forward = ids(make());
    assert_eq!(forward, ids(reversed));
    assert_eq!(forward.iter().collect::<HashSet<_>>().len(), forward.len());
  }
}
