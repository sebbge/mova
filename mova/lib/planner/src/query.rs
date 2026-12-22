use crate::fare::{Fare, Rider};
use mova_core::{Ref, geo::Point};
use mova_sdk::provider::Service;
use mova_transit::entities::stop::StopKey;

use chrono::NaiveDateTime;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug)]
pub struct Query {
  pub from: Point,
  pub to: Point,
  pub at: NaiveDateTime,
  pub rider: Rider,
  pub mode: Mode,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
  #[default]
  Transit,
  Walk,
}

#[derive(Debug, Serialize)]
pub struct Itinerary {
  pub departure: NaiveDateTime,
  pub arrival: NaiveDateTime,
  pub duration_s: i64,
  pub transfers: u32,
  pub walk_m: u32,
  pub fare: Fare,
  pub legs: Vec<Leg>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum Leg {
  Walk {
    from: Place,
    to: Place,
    departure: NaiveDateTime,
    arrival: NaiveDateTime,
    duration_s: i64,
    distance_m: u32,
  },
  Bus {
    provider: String,
    line: String,
    lines: Vec<LineChoice>,
    service: Service,
    headsign: Option<String>,
    variant: Ref,
    from: Place,
    to: Place,
    departure: NaiveDateTime,
    arrival: NaiveDateTime,
    stops: u32,
    interpolated: bool,
    path: Vec<[f64; 2]>,
  },
}

#[derive(Debug, Serialize)]
pub struct LineChoice {
  pub line: String,
  pub company: Option<String>,
  pub headsign: Option<String>,
  pub variant: Ref,
  pub departure: NaiveDateTime,
  pub arrival: NaiveDateTime,
}

impl Leg {
  pub fn departure(&self) -> NaiveDateTime {
    match self {
      Self::Walk { departure, .. } | Self::Bus { departure, .. } => *departure,
    }
  }

  pub fn arrival(&self) -> NaiveDateTime {
    match self {
      Self::Walk { arrival, .. } | Self::Bus { arrival, .. } => *arrival,
    }
  }
}

#[derive(Clone, Debug, Serialize)]
#[serde(untagged)]
pub enum Place {
  Stop { id: StopKey, name: String, lat: f64, lng: f64 },
  Point { lat: f64, lng: f64 },
}

impl From<Point> for Place {
  fn from(p: Point) -> Self {
    Self::Point { lat: p.lat, lng: p.lng }
  }
}
