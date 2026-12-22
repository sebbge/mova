mod geojson;
mod page;
mod xml;

use crate::sdk::prelude::*;

use chrono::{DateTime, Duration, FixedOffset, NaiveDateTime, Utc};
use std::borrow::Cow;

#[derive(Clone, Copy)]
pub enum Source {
  Xml,
  GeoJson,
  Page,
}
impl Source {
  pub async fn markers(
    self,
    client: &reqwest::Client,
    base: &str,
    company: &'static str,
    tag: &str,
  ) -> Result<Vec<Marker>> {
    match self {
      Self::Xml => xml::markers(client, base, company, tag).await,
      Self::GeoJson => geojson::markers(client, base, company, tag).await,
      Self::Page => page::markers(client, base, company, tag).await,
    }
  }
}

fn unreadable(tag: &str) -> impl Fn(&Error) + '_ {
  move |e| tracing::warn!(error = ?e, "{tag} unreadable feed")
}

trait Fields {
  fn field(&self, name: &str) -> Option<Cow<'_, str>>;
}

impl Fields for serde_json::Map<String, serde_json::Value> {
  fn field(&self, name: &str) -> Option<Cow<'_, str>> {
    match self.get(name)? {
      serde_json::Value::String(s) => Some(Cow::Borrowed(s.trim())),
      serde_json::Value::Number(n) => Some(Cow::Owned(n.to_string())),
      _ => None,
    }
  }
}

pub struct Marker {
  company: &'static str,
  bus: String,
  line: String,
  subline: String,
  headsign: Option<String>,
  location: Point,
  speed: Option<f64>,
  delay: Option<i64>,
  accessible: bool,
  electric: bool,
  timestamp: Option<DateTime<Utc>>,
  current_stop: Option<StopRef>,
  next_stop: Option<StopRef>,
}

impl Marker {
  const FORMAT: &str = "%d/%m/%Y %H:%M:%S";
  const UTC_OFFSET_S: i32 = -3 * 3600;
  const STALE: Duration = Duration::minutes(30);
  const AHEAD: Duration = Duration::minutes(5);

  fn read(fields: &impl Fields, company: &'static str, now: DateTime<Utc>) -> Option<Self> {
    let field = |name: &str| fields.field(name).filter(|v| !v.is_empty());

    let (lat, lng): (f64, f64) = (field("lat")?.parse().ok()?, field("lon")?.parse().ok()?);
    let (bus, line) = (field("bus").or_else(|| field("id"))?, field("lin")?);
    if lat == 0.0 || lng == 0.0 || line == "0" {
      return None;
    }

    let timestamp = match (field("fec"), field("hor")) {
      (Some(date), Some(time)) => Some(Self::timestamp(&date, &time)?),
      _ => None,
    };
    if timestamp.is_some_and(|t| t < now - Self::STALE || t > now + Self::AHEAD) {
      return None;
    }

    Some(Marker {
      company,
      bus: bus.into_owned(),
      line: line.into_owned(),
      subline: field("tra").unwrap_or_default().into_owned(),
      headsign: field("lnm").map(Cow::into_owned),
      location: Point { lat, lng },
      speed: field("vel").and_then(|v| v.parse().ok()),
      delay: field("reg").and_then(|v| v.parse().ok()),
      accessible: field("bac").as_deref() == Some("1"),
      electric: field("ico").is_some_and(|i| i.ends_with('e')),
      timestamp,
      current_stop: Self::stop(field("p1c"), field("p1n")),
      next_stop: Self::stop(field("p2c"), field("p2n")),
    })
  }

  fn stop(code: Option<Cow<str>>, name: Option<Cow<str>>) -> Option<StopRef> {
    let code = code.filter(|c| c != "0")?;
    Some(StopRef { id: code.into_owned(), name: name.unwrap_or_default().into_owned() })
  }

  fn timestamp(date: &str, time: &str) -> Option<DateTime<Utc>> {
    let local = NaiveDateTime::parse_from_str(&format!("{date} {time}"), Self::FORMAT).ok()?;
    let offset = FixedOffset::east_opt(Self::UTC_OFFSET_S)?;
    Some(local.and_local_timezone(offset).single()?.with_timezone(&Utc))
  }

  pub fn with_line(mut self, line: impl for<'a> FnOnce(&'a str, &str) -> &'a str) -> Self {
    self.line = line(&self.line, &self.subline).to_string();
    self
  }

  pub fn into_bus(self, shape: impl FnOnce(&str, &str) -> Option<String>) -> BusEntry {
    let m = self;
    BusEntry {
      id: BusEntry::identity(m.company, &m.bus),
      shape_id: shape(&m.line, &m.subline),
      unit: m.bus,
      line: format::line_name(&m.line),
      line_hint: None,
      company: m.company.to_string(),
      location: m.location,
      speed: m.speed,
      origin: None,
      destination: m.headsign.as_deref().map(crate::names::destination),
      timestamp: m.timestamp,
      delay_min: m.delay,
      stop: m.current_stop,
      next_stop: m.next_stop,
      features: Features {
        access: m.accessible.then_some(Access::Accessible),
        emissions: m.electric.then_some(Emissions::Zero),
        ..Features::default()
      },
    }
  }
}

impl From<Marker> for BusEntry {
  fn from(m: Marker) -> Self {
    m.into_bus(|line, subline| Some(format!("{line}_{subline}")))
  }
}
