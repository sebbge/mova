use super::Catalog;
use crate::entities::stop::Stop;
use crate::sdk::provider::Service;
use crate::sdk::region::Region;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::types::Json;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Default, Serialize, Deserialize)]
pub(super) struct Census {
  lines: HashMap<String, (u32, Vec<Service>)>,
  stops: HashMap<String, (u32, Vec<Service>)>,
  issued: HashMap<String, u32>,
  with_lines: HashSet<String>,
  synced: HashMap<String, DateTime<Utc>>,
}

impl Census {
  pub fn lines(&self, region: Region) -> u32 {
    self.lines.get(region.id()).map_or(0, |(n, _)| *n)
  }

  pub fn line_services(&self, region: Region) -> &[Service] {
    self.lines.get(region.id()).map_or(&[], |(_, s)| s)
  }

  pub fn issued_lines(&self, authority: Region) -> u32 {
    self.issued.get(authority.id()).copied().unwrap_or(0)
  }

  pub fn stops(&self, region: Region) -> u32 {
    self.stops.get(region.id()).map_or(0, |(n, _)| *n)
  }

  pub fn stop_services(&self, region: Region) -> &[Service] {
    self.stops.get(region.id()).map_or(&[], |(_, s)| s)
  }

  pub fn has_lines(&self, provider: &str) -> bool {
    self.with_lines.contains(provider)
  }

  pub fn synced(&self, provider: &str) -> Option<DateTime<Utc>> {
    self.synced.get(provider).copied()
  }
}

//- sql
impl Census {
  const SERVED: &str = "EXISTS (SELECT 1 FROM variants v WHERE v.region = r.region AND v.provider = r.provider AND v.route_id = r.route_id)";

  async fn get(db: &crate::Db) -> crate::Result<Self> {
    type Row = (String, i64, Json<Vec<Service>>);
    let tally = |rows: Vec<Row>| rows.into_iter().map(|(area, n, services)| (area, (n as u32, services.0))).collect();

    let q = format!(
      r#"
    SELECT COALESCE(r.area, r.region), count(DISTINCT r.route_short_name), to_jsonb(array_agg(DISTINCT r.service))
    FROM routes r
    WHERE {served}
    GROUP BY 1
    "#,
      served = Self::SERVED
    );
    let lines = tally(sqlx::query_as(sqlx::AssertSqlSafe(q)).fetch_all(db).await?);

    let q = format!(
      r#"
    SELECT r.region, count(DISTINCT r.route_short_name)
    FROM routes r
    WHERE {served}
    GROUP BY 1
    "#,
      served = Self::SERVED
    );
    let rows: Vec<(String, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(q)).fetch_all(db).await?;
    let issued = rows.into_iter().map(|(region, n)| (region, n as u32)).collect();

    let q = format!(
      r#"
    WITH placed AS (SELECT s.*, COALESCE(s.area, s.region) AS place FROM stops s),
    counted AS (SELECT place, count(*) FILTER (WHERE {listed}) AS stops FROM placed s GROUP BY place),
    kinds AS (SELECT place, array_agg(DISTINCT k) AS services FROM placed, unnest(services) AS k GROUP BY place)
    SELECT c.place, c.stops, to_jsonb(COALESCE(k.services, '{{}}'))
    FROM counted c LEFT JOIN kinds k ON k.place = c.place
    "#,
      listed = Stop::LISTED
    );
    let stops = tally(sqlx::query_as(sqlx::AssertSqlSafe(q)).fetch_all(db).await?);

    let q = "SELECT DISTINCT provider FROM variants";
    let with_lines = sqlx::query_scalar(q).fetch_all(db).await?.into_iter().collect();

    let q = "SELECT provider, synced_at FROM gtfs_metadata";
    let synced = sqlx::query_as(q).fetch_all(db).await?.into_iter().collect();

    Ok(Self { lines, stops, issued, with_lines, synced })
  }
}

//- cache
impl Census {
  fn key() -> String {
    crate::cache::Cache::key(crate::cache::Cache::SHARED, "catalog")
  }

  pub async fn load(state: &crate::Transit) -> crate::Result<Self> {
    let cache = &state.cache;
    cache.get_or_load(&Self::key(), cache.until_sync(), Self::get(&state.db)).await
  }
}

impl Catalog {
  pub(crate) async fn warm(db: &crate::Db, cache: &crate::Cache) -> crate::Result<()> {
    let census = Census::get(db).await?;
    cache.set(&Census::key(), &census, cache.until_sync()).await;
    Ok(())
  }
}
