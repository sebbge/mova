use super::stop::StopKey;
use crate::sdk::provider::Service;
use serde::{Deserialize, Serialize};

mod course;
mod repository;
mod timetable;
mod variants;
pub(crate) use timetable::{DayTimetable, Week};
pub(crate) use variants::{Pattern, Variants};

///# GET <MOVA>/line/courses/{provider}/{line}?stop=
#[derive(Debug, Serialize, Deserialize)]
pub struct LineCourse {
  #[serde(skip_serializing_if = "Option::is_none")]
  pub outbound: Option<CourseSide>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub inbound: Option<CourseSide>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CourseSide {
  pub route_id: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub company: Option<String>,
  pub direction_id: i16,
  pub variant: String,
  pub variants: Vec<String>,
  pub origin: Option<String>,
  pub destination: Option<String>,
  pub trips: i64,
  pub serves: bool,
  #[serde(default, skip_serializing_if = "Vec::is_empty")]
  pub days: Vec<DayTimetable>,
}

///# GET <MOVA>/routes/search?q={term}
#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Route {
  pub route_id: String,
  pub route_short_name: String,
  pub route_long_name: Option<String>,
  pub agency_id: Option<String>,
  pub region: String,
  /// Department with most of its stops
  pub area: Option<String>,
  pub areas: Vec<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub company: Option<String>,
  #[sqlx(json)]
  pub service: Service,
  pub live_only: bool,
}

impl Route {
  const MAX_FOUND: usize = 20;

  pub async fn search(state: &crate::Transit, q: &str) -> crate::Result<Vec<Self>> {
    let q = q.to_lowercase();
    let mut found: Vec<Self> = Self::load_list(state).await?.into_iter().filter(|r| r.is_named(&q)).collect();
    found.sort_by_key(|r| r.route_short_name.to_lowercase() != q);
    found.truncate(Self::MAX_FOUND);
    Ok(found)
  }

  fn is_named(&self, q: &str) -> bool {
    let named = |name: &str| name.to_lowercase().contains(q);
    named(&self.route_short_name) || self.route_long_name.as_deref().is_some_and(named)
  }
}

///# GET <MOVA>/variant/{provider}/{id}
///# GET <MOVA>/shape/{provider}/{shape_id}
#[derive(Debug, Serialize, Deserialize)]
pub struct Variant {
  pub variant_id: String,
  pub route_id: String,
  pub direction_id: i16,
  pub origin: Option<String>,
  pub headsign: Option<String>,
  pub shape_id: Option<String>,
  pub shape: serde_json::Value,
  pub stops: Vec<RouteStop>,
  pub available_directions: Vec<DirectionInfo>,
}

///# GET <MOVA>/variant/times/{provider}/{id}?stop=
#[derive(Debug, Serialize, Deserialize)]
pub struct RouteTimes {
  /// Next trip time per stop (s from midnight), `null` where it skips
  pub times: Vec<Option<i32>>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct DirectionInfo {
  pub direction_id: i16,
  pub headsign: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct RouteStop {
  pub stop_id: StopKey,
  /// Shelter ref
  pub cluster: StopKey,
  pub stop_name: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub area: Option<String>,
  pub stop_sequence: i32,
  pub lat: f64,
  pub lng: f64,
  pub bearing_rad: Option<f64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub station: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub platform: Option<String>,
}

/// Day type of a printed timetable
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DayType {
  #[serde(rename = "habil")]
  Workday,
  #[serde(rename = "sabado")]
  Saturday,
  #[serde(rename = "domingo")]
  Sunday,
}

///# GET <MOVA>/route/schedule/{provider}/{route_id}?direction_id=0&stop=<id>&day=habil|sabado|domingo
#[derive(Debug, Serialize, Deserialize)]
pub struct RouteSchedule {
  pub day: DayType,
  /// Today if it matches, else the next one
  pub date: String,
  /// By service hour
  pub hours: Vec<ScheduleHour>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ScheduleHour {
  /// 0-23
  pub hour: u32,
  /// Past 24 h in GTFS
  pub late: bool,
  pub departures: Vec<ScheduleDeparture>,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct ScheduleDeparture {
  /// s from service day midnight
  pub secs: i32,
  pub minute: i32,
  #[serde(default, skip_serializing_if = "std::ops::Not::not")]
  pub zonal: bool,
  #[serde(default, skip_serializing_if = "std::ops::Not::not")]
  pub interpolated: bool,
  /// Next departure, today only
  #[serde(default, skip_serializing_if = "std::ops::Not::not")]
  #[sqlx(skip)]
  pub next: bool,
}
