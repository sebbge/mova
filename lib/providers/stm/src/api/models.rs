// https://api.montevideo.gub.uy/apidocs/publictransport
use crate::sdk::format;
use crate::sdk::geo::Point;
use crate::sdk::{arrivals::UpcomingArrival, vehicles::BusEntry};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Deserializer};

//# GET <MVD>/buses/linevariants
// `lineVariantId` is the GTFS `shape_id`
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StmLineVariant {
  pub line_variant_id: u32,
  pub origin: Option<String>,
  pub destination: Option<String>,
}

// `bus:50:680` in /buses, `50:680` in upcomingbuses
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize)]
#[serde(try_from = "String")]
pub struct StmBusId {
  pub company: u32,
  pub unit: u32,
}

impl TryFrom<String> for StmBusId {
  type Error = String;

  fn try_from(raw: String) -> Result<Self, Self::Error> {
    let mut parts = raw.rsplit(':').map(str::parse);
    match (parts.next(), parts.next()) {
      (Some(Ok(unit)), Some(Ok(company))) => Ok(Self { company, unit }),
      _ => Err(format!("invalid busId {raw:?}")),
    }
  }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(try_from = "u8")]
pub enum Subsystem {
  Montevideo,
  Canelones,
  SanJose,
  Metropolitan,
}

impl TryFrom<u8> for Subsystem {
  type Error = String;

  fn try_from(code: u8) -> Result<Self, Self::Error> {
    match code {
      1 => Ok(Self::Montevideo),
      2 => Ok(Self::Canelones),
      3 => Ok(Self::SanJose),
      4 => Ok(Self::Metropolitan),
      _ => Err(format!("unknown subsystem {code}")),
    }
  }
}

// common bus fields
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StmBus {
  #[serde(rename = "busId")]
  pub id: StmBusId,

  #[serde(default, deserialize_with = "deser_line")]
  pub line: String,

  #[serde(deserialize_with = "deser_point")]
  pub location: Point,

  pub line_variant_id: Option<u32>,
  #[serde(default, deserialize_with = "deser_place")]
  pub origin: Option<String>,
  #[serde(default, deserialize_with = "deser_place")]
  pub destination: Option<String>,

  #[serde(default, deserialize_with = "deser_label")]
  pub emissions: Option<String>, // CO2 emissions

  #[serde(default, deserialize_with = "deser_label")]
  #[serde(rename = "thermalConfort")]
  pub thermal_comfort: Option<String>, // AC unit
  #[serde(default, deserialize_with = "deser_label")]
  pub access: Option<String>, // accessibility
}

impl From<StmBus> for BusEntry {
  fn from(bus: StmBus) -> Self {
    let company = crate::names::company_name(bus.id.company);
    let unit = bus.id.unit.to_string();
    BusEntry {
      id: BusEntry::identity(&company, &unit),
      unit,
      line: bus.line,
      line_hint: None,
      company,
      location: bus.location,
      speed: None,
      shape_id: bus.line_variant_id.map(|v| v.to_string()),
      origin: bus.origin,
      destination: bus.destination,
      timestamp: None,
      access: bus.access,
      emissions: bus.emissions,
      thermal_comfort: bus.thermal_comfort,
      delay_min: None,
      stop: None,
      next_stop: None,
    }
  }
}

///# GET <MVD>/buses/busstops/{stop_id}/upcomingbuses
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StmUpcomingBus {
  #[serde(flatten)]
  pub bus: StmBus,

  pub eta: Option<i64>, // s
  pub distance: Option<i64>,
  pub position: Option<i64>,
}

impl From<StmUpcomingBus> for UpcomingArrival {
  fn from(im: StmUpcomingBus) -> Self {
    UpcomingArrival { eta_s: im.eta, distance_m: im.distance, position: im.position, bus: im.bus.into() }
  }
}

///# GET <MVD>/buses
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StmLineBus {
  #[serde(flatten)]
  pub bus: StmBus,

  #[serde(rename = "subsystemId")]
  pub subsystem: Subsystem,
  #[serde(deserialize_with = "deser_timestamp")]
  pub timestamp: Option<DateTime<Utc>>,
  pub speed: Option<f64>,
}

impl From<StmLineBus> for BusEntry {
  fn from(im: StmLineBus) -> Self {
    BusEntry { speed: im.speed, timestamp: im.timestamp, ..im.bus.into() }
  }
}

#[derive(Debug, Deserialize)]
struct StmGeo {
  coordinates: Vec<f64>,

  #[serde(rename = "type")]
  geo_type: Option<String>,
}

// desers
fn deser_timestamp<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<DateTime<Utc>>, D::Error> {
  let opt = Option::<String>::deserialize(deserializer)?;

  Ok(opt.and_then(|s| {
    if let Ok(dt) = DateTime::parse_from_rfc3339(&s) {
      return Some(dt.with_timezone(&Utc));
    }
    DateTime::parse_from_rfc3339(&format!("{s}:00")).ok().map(|dt| dt.with_timezone(&Utc))
  }))
}

fn deser_line<'de, D: Deserializer<'de>>(d: D) -> Result<String, D::Error> {
  Ok(Option::<String>::deserialize(d)?.map(|raw| format::line_name(&raw)).unwrap_or_default())
}

fn deser_label<'de, D: Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
  let raw = Option::<String>::deserialize(d)?;
  Ok(
    raw
      .filter(|s| !matches!(s.trim().to_lowercase().as_str(), "" | "sin datos" | "común" | "comun"))
      .map(|s| format::sentence_case(&s)),
  )
}

fn deser_place<'de, D: Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
  let raw = Option::<String>::deserialize(d)?;
  Ok(raw.filter(|s| !matches!(s.trim().to_lowercase().as_str(), "" | "sin datos")).map(|s| format::place_name(&s)))
}

fn deser_point<'de, D: Deserializer<'de>>(d: D) -> Result<Point, D::Error> {
  use serde::de::Error;

  let geo = StmGeo::deserialize(d)?;
  match (geo.geo_type.as_deref(), geo.coordinates.as_slice()) {
    (Some("Point"), &[lng, lat]) if lat.abs() <= 90.0 && lng.abs() <= 180.0 => Ok(Point { lat, lng }),
    (Some("Point"), &[_, _]) => Err(D::Error::custom("coordinates out of range")),
    (Some("Point"), _) => Err(D::Error::custom("invalid coordinates, expected [lng, lat]")),
    _ => Err(D::Error::custom("unsupported geometry type")),
  }
}

#[cfg(test)]
mod tests {
  use super::{StmLineBus, StmUpcomingBus, Subsystem};
  use crate::sdk::vehicles::BusEntry;

  fn fleet_bus(id: &str, origin: &str, coordinates: [f64; 2]) -> serde_json::Value {
    serde_json::json!({
      "busId": id, "line": "137", "lineVariantId": 819, "subsystem": "Montevideo", "subsystemId": 1, "speed": 30,
      "timestamp": "2026-12-03T12:37:07-03", "origin": origin, "destination": "PLAZA ESPAÑA",
      "location": { "type": "Point", "coordinates": coordinates },
    })
  }

  #[test]
  fn both_id_formats_name_the_same_bus() {
    let fleet: StmLineBus =
      serde_json::from_value(fleet_bus("bus:50:569", "PASO DE LA ARENA", [-56.18, -34.89])).unwrap();
    let mut upcoming = fleet_bus("50:569", "PASO DE LA ARENA", [-56.18, -34.89]);
    upcoming["eta"] = 26.into();
    let upcoming: StmUpcomingBus = serde_json::from_value(upcoming).unwrap();

    assert_eq!(fleet.subsystem, Subsystem::Montevideo);
    assert_eq!(BusEntry::from(fleet).id, BusEntry::from(upcoming.bus).id);
  }

  #[test]
  fn drops_placeholders() {
    let bus: StmLineBus = serde_json::from_value(fleet_bus("bus:18:156", "Sin datos", [-56.18, -34.89])).unwrap();
    assert!(bus.bus.origin.is_none());
    assert!(serde_json::from_value::<StmLineBus>(fleet_bus("bus:50:1", "", [-258.02588, -258.02588])).is_err());
  }
}
