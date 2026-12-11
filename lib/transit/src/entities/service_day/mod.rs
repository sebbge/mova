use super::stop::StopKey;
use crate::sdk::{Ref, geo::Point, provider::Service};

use chrono::NaiveDate;

mod repository;

pub struct ServiceDay {
  pub date: NaiveDate,
  pub stops: Vec<DayStop>,
  pub trips: Vec<DayTrip>,
}

pub struct DayStop {
  pub id: StopKey,
  pub name: String,
  pub location: Point,
  pub cluster: StopKey,
}

pub struct DayTrip {
  pub variant: Ref,
  pub line: String,
  pub company: Option<String>,
  pub service: Service,
  pub headsign: Option<String>,
  pub stop_times: Vec<DayStopTime>,
}

/// s from midnight, may be negative or past 24 h
#[derive(Clone, Copy, Debug)]
pub struct DayStopTime {
  pub stop: u32,
  pub arrival: i32,
  pub departure: i32,
  pub interpolated: bool,
}
