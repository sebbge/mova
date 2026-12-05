use super::StopKey;
use crate::entities::bus::Bus;
use crate::scope::Scope;
use crate::sdk::vehicles::BusEntry;

pub struct StopPass {
  stop_id: String,
  stop_name: String,
  line: String,
  lat: f64,
  lng: f64,
  speed: Option<f64>,
  seen_at: chrono::DateTime<chrono::Utc>,
}

impl StopPass {
  pub fn detect(scope: &Scope, before: Option<&Bus>, now: &BusEntry) -> Option<Self> {
    let before = before?;
    let (stop, seen_at) = (now.stop.as_ref()?, now.timestamp?);
    if before.seen.timestamp.is_none_or(|t| t >= seen_at) || now.line.is_empty() {
      return None;
    }
    if before.seen.stop.as_ref().is_some_and(|b| b.id == stop.id) {
      return None;
    }
    let key: StopKey = stop.id.parse().ok()?;
    Some(Self {
      stop_id: key.id_within(scope.region)?.to_string(),
      stop_name: stop.name.clone(),
      line: now.line.clone(),
      lat: now.location.lat,
      lng: now.location.lng,
      speed: now.speed,
      seen_at,
    })
  }

  pub async fn save(db: &crate::Db, scope: &Scope, passes: &[Self]) {
    if passes.is_empty() {
      return;
    }
    let q = r#"
      INSERT INTO stop_passes (region, provider, stop_id, stop_name, line, geom, speed, seen_at)
      SELECT $1, $2, t.stop_id, t.stop_name, t.line, ST_SetSRID(ST_MakePoint(t.lng, t.lat), 4326)::geography,
             t.speed, t.seen_at
      FROM UNNEST($3::text[], $4::text[], $5::text[], $6::float8[], $7::float8[], $8::float4[], $9::timestamptz[])
        AS t(stop_id, stop_name, line, lat, lng, speed, seen_at)
      "#;
    let result = sqlx::query(q)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(passes.iter().map(|p| p.stop_id.as_str()).collect::<Vec<_>>())
      .bind(passes.iter().map(|p| p.stop_name.as_str()).collect::<Vec<_>>())
      .bind(passes.iter().map(|p| p.line.as_str()).collect::<Vec<_>>())
      .bind(passes.iter().map(|p| p.lat).collect::<Vec<_>>())
      .bind(passes.iter().map(|p| p.lng).collect::<Vec<_>>())
      .bind(passes.iter().map(|p| p.speed.map(|s| s as f32)).collect::<Vec<_>>())
      .bind(passes.iter().map(|p| p.seen_at).collect::<Vec<_>>())
      .execute(db)
      .await;
    if let Err(e) = result {
      tracing::warn!(provider = scope.provider, error = ?e, "[stops] passes not saved");
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::entities::bus::BusFreshness;
  use crate::sdk::geo::Point;
  use crate::sdk::provider::Provider;
  use crate::sdk::region::Region;
  use crate::sdk::vehicles::StopRef;

  fn reading(minute: u32, stop: &str) -> BusEntry {
    use chrono::TimeZone;
    BusEntry {
      timestamp: Some(chrono::Utc.with_ymd_and_hms(2026, 12, 4, 12, minute, 0).unwrap()),
      id: "7".into(),
      unit: "7".into(),
      line: "8".into(),
      company: "GUSCAPAR".into(),
      location: Point { lat: -34.9, lng: -55.0 },
      speed: Some(0.0),
      shape_id: None,
      origin: None,
      destination: None,
      delay_min: None,
      stop: Some(StopRef { id: format!("ma-{stop}"), name: "RINCON".into() }),
      next_stop: None,
      access: None,
      emissions: None,
      thermal_comfort: None,
    }
  }

  fn bus(seen: BusEntry) -> Bus {
    Bus { seen, headsign: None, bearing_deg: None, freshness: BusFreshness::Live, still: false, past_stop: false }
  }

  #[test]
  fn counts_only_a_fresh_change() {
    let scope = Scope::new(std::sync::Arc::new(Provider::new("guscapar", Region::UyMa, &[Region::UyMa])));
    let before = bus(reading(0, "34"));

    let pass = StopPass::detect(&scope, Some(&before), &reading(1, "35")).expect("changed stop");
    assert_eq!(pass.stop_id, "35");
    assert!(StopPass::detect(&scope, None, &reading(1, "35")).is_none());
    assert!(StopPass::detect(&scope, Some(&before), &reading(1, "34")).is_none());
    assert!(StopPass::detect(&scope, Some(&before), &reading(0, "35")).is_none());
  }
}
