use super::{Fields, Marker, unreadable};
use crate::sdk::prelude::*;

use chrono::{DateTime, Utc};
use serde_json::{Map, Value};
use std::borrow::Cow;
use std::time::Duration;

const REREADS: usize = 3;
const REREAD_PAUSE: Duration = Duration::from_secs(1);

//# GET <base>/json/avl.geojson (rocha)
pub async fn markers(client: &reqwest::Client, base: &str, company: &'static str, tag: &str) -> Result<Vec<Marker>> {
  let url = format!("{base}/json/avl.geojson");
  let mut body = http::bytes(http::fetch(client.get(&url), tag).await?, tag).await?;
  for _ in 0..REREADS {
    if !body.is_empty() {
      break;
    }
    tokio::time::sleep(REREAD_PAUSE).await;
    body = http::bytes(http::fetch(client.get(&url), tag).await?, tag).await?;
  }
  parse(&body, company, Utc::now()).inspect_err(unreadable(tag))
}

// empty body between polls, not "no buses"
fn parse(bytes: &[u8], company: &'static str, now: DateTime<Utc>) -> Result<Vec<Marker>> {
  if bytes.is_empty() {
    return Err(Error::External("avl.geojson empty body".into()));
  }
  let collection: Value = serde_json::from_slice(bytes).map_err(|e| Error::External(format!("avl.geojson: {e}")))?;
  let Some(features) = collection.get("features").and_then(Value::as_array) else {
    return Err(Error::External("avl.geojson has no features".into()));
  };
  Ok(features.iter().filter_map(Feature::new).filter_map(|f| Marker::read(&f, company, now)).collect())
}

struct Feature<'a> {
  lng: f64,
  lat: f64,
  properties: &'a Map<String, Value>,
}

impl<'a> Feature<'a> {
  fn new(feature: &'a Value) -> Option<Self> {
    let point = feature.pointer("/geometry/coordinates")?.as_array()?;
    let properties = feature.get("properties")?.as_object()?;
    Some(Self { lng: point.first()?.as_f64()?, lat: point.get(1)?.as_f64()?, properties })
  }
}

impl Fields for Feature<'_> {
  fn field(&self, name: &str) -> Option<Cow<'_, str>> {
    match name {
      "lat" => Some(Cow::Owned(self.lat.to_string())),
      "lon" => Some(Cow::Owned(self.lng.to_string())),
      _ => self.properties.field(name),
    }
  }
}

#[cfg(test)]
mod tests {
  use super::parse;
  use chrono::{TimeZone, Utc};

  #[test]
  fn reads_marker_from_properties() {
    let collection = serde_json::json!({ "type": "FeatureCollection", "features": [{
      "type": "Feature", "geometry": { "type": "Point", "coordinates": [-54.3177163, -34.4760625] },
      "properties": { "id": 8, "bus": 2029, "bmt": "CTI-1241", "bac": 0, "fec": "04/12/2026", "hor": "15:40:01",
        "lin": 131, "tra": 1, "lnm": "INTERBARRIAL", "ico": "d4o" },
    }]});
    let now = Utc.with_ymd_and_hms(2026, 12, 4, 18, 41, 0).unwrap();

    let bus = parse(collection.to_string().as_bytes(), "ROCHA", now).unwrap().pop().unwrap().into_bus(|_, _| None);
    assert_eq!((bus.id.as_str(), bus.line.as_str()), ("ROCHA:2029", "131"));
    assert_eq!((bus.location.lat, bus.location.lng), (-34.4760625, -54.3177163));
    assert!(bus.features.access.is_none());
    assert!(parse(b"", "ROCHA", now).is_err());
  }
}
