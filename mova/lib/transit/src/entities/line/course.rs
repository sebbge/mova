use super::{CourseSide, DayTimetable, LineCourse, Week};

use std::cmp::Reverse;
use std::collections::HashMap;

#[derive(sqlx::FromRow)]
pub(super) struct VariantRow {
  pub route_id: String,
  pub route_long_name: Option<String>,
  pub company: Option<String>,
  pub direction_id: i16,
  pub shape_id: Option<String>,
  pub destination: Option<String>,
  pub origin: Option<String>,
  pub trips: i64,
  pub stops: i64,
  pub serves: bool,
  /// Most trips first
  pub variants: Vec<String>,
}

struct Path {
  route_id: String,
  long_name: Option<String>,
  company: Option<String>,
  direction_id: i16,
  shape_id: Option<String>,
  destination: Option<String>,
  origin: Option<String>,
  trips: i64,
  stops: i64,
  serves: bool,
  variants: Vec<String>,
}

impl Path {
  fn merge(mut rows: Vec<VariantRow>) -> Option<Self> {
    rows.sort_by_key(|r| Reverse(r.trips));
    let trips = rows.iter().map(|r| r.trips).sum();
    let stops = rows.iter().map(|r| r.stops).max().unwrap_or_default();
    let serves = rows.iter().any(|r| r.serves);
    let origin = rows.iter().find(|r| r.origin.is_some()).and_then(|r| r.origin.clone());
    let variants = rows.iter().flat_map(|r| r.variants.iter().cloned()).collect();
    let main = rows.into_iter().next()?;
    Some(Self {
      route_id: main.route_id,
      long_name: main.route_long_name,
      company: main.company,
      direction_id: main.direction_id,
      shape_id: main.shape_id,
      destination: main.destination,
      origin,
      trips,
      stops,
      serves,
      variants,
    })
  }

  fn infer_origin(&self, line: &[Path]) -> Option<String> {
    if let (Some((a, b)), Some(destination)) = (self.long_name.as_deref().and_then(ends), self.destination.as_deref()) {
      if key(b) == key(destination) {
        return Some(a.to_owned());
      }
      if key(a) == key(destination) {
        return Some(b.to_owned());
      }
    }
    let main = |same_route: bool| {
      line
        .iter()
        .filter(|v| v.direction_id != self.direction_id && (!same_route || v.route_id == self.route_id))
        .max_by_key(|v| v.trips)
        .and_then(|v| v.destination.clone())
    };
    main(true).or_else(|| main(false))
  }
}

struct Side {
  long_name: Option<String>,
  stops: i64,
  side: CourseSide,
}

impl Side {
  fn new(v: Path) -> Option<Self> {
    let side = CourseSide {
      route_id: v.route_id,
      company: v.company,
      direction_id: v.direction_id,
      variant: v.variants.first()?.clone(),
      variants: v.variants,
      origin: v.origin,
      destination: v.destination,
      trips: v.trips,
      serves: v.serves,
      days: Vec::new(),
    };
    Some(Self { long_name: v.long_name, stops: v.stops, side })
  }

  fn ends(&self, key: fn(&str) -> String) -> (String, String) {
    let side = &self.side;
    (side.origin.as_deref().map(key).unwrap_or_default(), side.destination.as_deref().map(key).unwrap_or_default())
  }

  fn absorbs(&self, v: &Path) -> bool {
    let named = |name: &Option<String>| name.as_deref().map(key).unwrap_or_default();
    self.side.direction_id == v.direction_id && self.ends(key) == (named(&v.origin), named(&v.destination))
  }

  // "(por …)" names the way, not the end
  fn swapped(&self, other: &Side) -> bool {
    let place = |name: &str| key(name.split_once('(').map_or(name, |(place, _)| place));
    let (origin, destination) = self.ends(place);
    !origin.is_empty() && !destination.is_empty() && other.ends(place) == (destination, origin)
  }

  // "A - B" and "B - A", a route per direction
  fn reversed(&self, other: &Side) -> bool {
    match (self.long_name.as_deref().and_then(ends), other.long_name.as_deref().and_then(ends)) {
      (Some((a, b)), Some((c, d))) => key(a) != key(b) && key(a) == key(d) && key(b) == key(c),
      _ => false,
    }
  }
}

impl CourseSide {
  pub(super) fn timetable(&self, departures: &HashMap<String, Week>) -> Vec<DayTimetable> {
    let mut week = Week::default();
    for variant in self.variants.iter().filter_map(|v| departures.get(v)) {
      for (day, more) in week.iter_mut().zip(variant) {
        day.extend_from_slice(more);
      }
    }
    DayTimetable::week(&mut week)
  }
}

impl LineCourse {
  pub(super) fn assemble(rows: Vec<VariantRow>) -> Vec<Self> {
    let mut groups: HashMap<(String, i16, Option<String>), Vec<VariantRow>> = HashMap::new();
    for row in rows {
      groups.entry((row.route_id.clone(), row.direction_id, row.shape_id.clone())).or_default().push(row);
    }
    let mut paths: Vec<Path> = groups.into_values().filter_map(Path::merge).collect();
    let inferred: Vec<Option<String>> = paths.iter().map(|v| v.infer_origin(&paths)).collect();
    for (v, inferred) in paths.iter_mut().zip(inferred) {
      v.origin = v.origin.take().or(inferred);
    }

    // one-way streets
    paths.sort_by(|a, b| {
      (Reverse(a.trips), &a.route_id, a.direction_id, &a.shape_id).cmp(&(
        Reverse(b.trips),
        &b.route_id,
        b.direction_id,
        &b.shape_id,
      ))
    });
    let mut sides: Vec<Side> = Vec::new();
    for v in paths {
      match sides.iter_mut().find(|s| s.absorbs(&v)) {
        Some(s) => {
          s.side.variants.extend(v.variants);
          s.side.trips += v.trips;
          s.stops = s.stops.max(v.stops);
          s.side.serves |= v.serves;
        }
        None => sides.extend(Side::new(v)),
      }
    }
    sides.sort_by_key(|s| Reverse(s.side.trips));

    let mut pool: Vec<Option<Side>> = sides.into_iter().map(Some).collect();
    let mut courses: Vec<(i64, Self)> = Vec::new();
    for i in 0..pool.len() {
      let Some(side) = pool[i].take() else { continue };
      let open = || {
        pool
          .iter()
          .enumerate()
          .filter_map(|(j, s)| Some((j, s.as_ref()?)))
          .filter(|(_, s)| s.side.direction_id != side.side.direction_id)
      };
      let partner = open().find(|(_, s)| side.swapped(s)).or_else(|| open().find(|(_, s)| side.reversed(s)));
      let partner = partner.map(|(j, _)| j).and_then(|j| pool[j].take());
      let stops = partner.as_ref().map_or(side.stops, |p| p.stops.max(side.stops));
      courses.push((stops, Self::of(side.side, partner.map(|s| s.side))));
    }
    courses.sort_by_key(|(stops, c)| (Reverse(c.trips()), Reverse(*stops)));
    courses.into_iter().map(|(_, c)| c).collect()
  }

  fn of(a: CourseSide, b: Option<CourseSide>) -> Self {
    let (mut outbound, mut inbound) = (None, None);
    for side in std::iter::once(a).chain(b) {
      match side.direction_id {
        1 => inbound = Some(side),
        _ => outbound = Some(side),
      }
    }
    Self { outbound, inbound }
  }

  fn trips(&self) -> i64 {
    self.outbound.iter().chain(&self.inbound).map(|s| s.trips).sum()
  }
}

fn ends(long_name: &str) -> Option<(&str, &str)> {
  let (a, b) = long_name.split_once(" - ")?;
  Some((a.trim(), b.trim()))
}

fn key(name: &str) -> String {
  name.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_uppercase).collect()
}

#[cfg(test)]
mod tests {
  use super::{LineCourse, VariantRow};

  fn row(route: &str, long_name: &str, dir: i16, shape: &str, to: &str, from: Option<&str>, trips: i64) -> VariantRow {
    VariantRow {
      route_id: route.into(),
      route_long_name: Some(long_name.into()),
      company: None,
      direction_id: dir,
      shape_id: Some(shape.into()),
      destination: Some(to.into()),
      origin: from.map(Into::into),
      trips,
      stops: 0,
      serves: false,
      variants: vec![shape.into()],
    }
  }

  fn shape(side: &Option<super::CourseSide>) -> Option<&str> {
    side.as_ref().map(|s| s.variant.as_str())
  }

  fn ends(courses: &[LineCourse]) -> Vec<(Option<&str>, Option<&str>)> {
    courses.iter().map(|c| (shape(&c.outbound), shape(&c.inbound))).collect()
  }

  #[test]
  fn pairs_swapped_ends() {
    let vp = "Verdisol - Portones";
    let courses = LineCourse::assemble(vec![
      row("a", vp, 0, "9007", "Verdisol", Some("Portones"), 163),
      row("a", vp, 1, "9006", "Portones", Some("Verdisol"), 150),
      row("a", vp, 1, "9006b", "Portones", Some("Verdisol"), 5),
      row("a", vp, 1, "9010", "Malvín Alto", Some("Verdisol"), 6),
      row("a", vp, 0, "9018", "Verdisol", Some("Malvín Alto"), 4),
      row("a", vp, 1, "9014", "Hospital de Clínicas", Some("Verdisol"), 7),
      row("b", "Complejo America - Portones", 0, "9009", "Complejo América", Some("Portones"), 39),
      row("b", "Complejo America - Portones", 1, "9008", "Portones", Some("Complejo América"), 38),
      row("c", "Iguá - Playa del Cerro", 0, "9252", "Playa del Cerro", Some("Iguá"), 3),
      row("c", "Iguá - Playa del Cerro", 1, "4858", "Iguá (por Utu Cerro)", Some("Playa del Cerro"), 2),
    ]);
    let expected = [
      (Some("9007"), Some("9006")),
      (Some("9009"), Some("9008")),
      (Some("9018"), Some("9010")),
      (None, Some("9014")),
      (Some("9252"), Some("4858")),
    ];
    assert_eq!(ends(&courses), expected);
    assert_eq!(courses[0].inbound.as_ref().map(|s| s.variants.len()), Some(2));
  }

  #[test]
  fn infers_missing_origins() {
    let courses = LineCourse::assemble(vec![
      row("5091", "P.del Plata - Mdeo.", 0, "5091", "Mdeo.", None, 134),
      row("5092", "Mdeo. - P.del Plata", 1, "5092", "Pque.plata", None, 129),
      row("5095", "Est.atlantida - Mdeo.", 0, "5095", "Mdeo.", None, 20),
      row("5096", "Mdeo. - Est.atlantida", 1, "5096", "Est.atlantida", None, 16),
    ]);
    assert_eq!(ends(&courses), [(Some("5091"), Some("5092")), (Some("5095"), Some("5096"))]);
    let origin = courses[1].outbound.as_ref().and_then(|s| s.origin.as_deref());
    assert_eq!(origin, Some("Est.atlantida"));
  }

  #[test]
  fn ties_go_to_longer_course() {
    let (short, long) = ("Paso Molino - Paso de la Arena", "Ciudadela - Delta del Tigre");
    let courses = LineCourse::assemble(vec![
      row("a", short, 0, "a0", "Paso de la Arena", Some("Paso Molino"), 15),
      row("a", short, 1, "a1", "Paso Molino", Some("Paso de la Arena"), 18),
      VariantRow { stops: 90, ..row("b", long, 0, "b0", "Delta del Tigre", Some("Ciudadela"), 16) },
      row("b", long, 1, "b1", "Ciudadela", Some("Delta del Tigre"), 17),
    ]);
    assert_eq!(ends(&courses), [(Some("b0"), Some("b1")), (Some("a0"), Some("a1"))]);
  }
}
