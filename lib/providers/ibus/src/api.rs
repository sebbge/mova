// https://ibus.salto.gub.uy/api
use crate::sdk::prelude::*;

use chrono::{DateTime, FixedOffset, NaiveDateTime, Utc};
use serde::Deserialize;

#[derive(Deserialize)]
struct Envelope<T> {
  success: bool,
  data: Option<T>,
}

#[derive(Deserialize)]
pub struct LiveBus {
  id: String,
  vehicle: Option<String>,
  lat: f64,
  lng: f64,
  line: Option<u32>,
  display_line: Option<u32>, // shown by the viewer
  in_service: Option<bool>,
  autoline_visual_state: Option<String>, // confirmed | probable | unknown
  received_at: String,                   // UTC-3
  age_seconds: Option<i64>,
}

//# GET <base>/live_buses.php?max_age=
pub async fn live_buses(client: &reqwest::Client, base: &str, tag: &str) -> Result<Vec<LiveBus>> {
  let url = format!("{base}/live_buses.php?max_age={}", LiveBus::STALE_S);
  let envelope: Envelope<Vec<serde_json::Value>> = http::json(http::fetch(client.get(url), tag).await?, tag).await?;
  match envelope {
    Envelope { success: true, data: Some(buses) } => {
      Ok(buses.into_iter().filter_map(|bus| serde_json::from_value(bus).ok()).collect())
    }
    _ => Err(Error::External("live_buses.php answered without success".into())),
  }
}

impl LiveBus {
  const STALE_S: i64 = 30 * 60;
  const UTC_OFFSET_S: i32 = -3 * 3600;
  const FORMAT: &str = "%Y-%m-%d %H:%M:%S";

  pub fn into_bus(self, company: &str) -> Option<BusEntry> {
    let trusted = matches!(self.autoline_visual_state.as_deref(), Some("confirmed" | "probable"));
    let line = self.display_line.or(self.line).filter(|_| trusted && self.in_service != Some(false))?;
    if self.age_seconds.is_some_and(|age| age > Self::STALE_S) || self.lat == 0.0 || self.lng == 0.0 {
      return None;
    }

    let unit = self.vehicle.filter(|v| !v.is_empty()).unwrap_or(self.id);
    Some(BusEntry {
      id: BusEntry::identity(company, &unit),
      timestamp: Self::timestamp(&self.received_at),
      unit,
      line: format::line_name(&line.to_string()),
      company: company.to_string(),
      location: Point { lat: self.lat, lng: self.lng },
      speed: None,
      shape_id: None,
      origin: None,
      destination: None,
      delay_min: None,
      stop: None,
      next_stop: None,
      access: None,
      emissions: None,
      thermal_comfort: None,
    })
  }

  fn timestamp(local: &str) -> Option<DateTime<Utc>> {
    let local = NaiveDateTime::parse_from_str(local, Self::FORMAT).ok()?;
    let offset = FixedOffset::east_opt(Self::UTC_OFFSET_S)?;
    Some(local.and_local_timezone(offset).single()?.with_timezone(&Utc))
  }
}

#[cfg(test)]
mod tests {
  use super::LiveBus;

  fn bus(line: Option<u32>, display_line: Option<u32>, state: &str, in_service: bool) -> LiveBus {
    serde_json::from_value(serde_json::json!({
      "id": "1066", "gps_code": "7000000025066452", "vehicle": "1066", "line": line, "display_line": display_line,
      "lat": -31.386082, "lng": -57.93491, "heading": null, "received_at": "2026-12-04 16:30:49", "age_seconds": 6,
      "in_service": in_service, "autoline_visual_state": state,
    }))
    .unwrap()
  }

  #[test]
  fn takes_the_line_the_viewer_shows() {
    let entry = bus(Some(7), Some(1), "confirmed", true).into_bus("SALTO").unwrap();
    assert_eq!((entry.id.as_str(), entry.line.as_str()), ("SALTO:1066", "1"));
    assert_eq!(entry.timestamp.unwrap().to_rfc3339(), "2026-12-04T19:30:49+00:00");
    assert!(bus(None, Some(7), "probable", true).into_bus("SALTO").is_some());
  }

  #[test]
  fn drops_unsure_or_idle_buses() {
    assert!(bus(Some(7), Some(7), "unknown", true).into_bus("SALTO").is_none());
    assert!(bus(Some(7), Some(7), "confirmed", false).into_bus("SALTO").is_none());
    assert!(bus(None, None, "confirmed", true).into_bus("SALTO").is_none());
  }
}
