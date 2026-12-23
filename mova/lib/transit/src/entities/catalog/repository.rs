use super::Catalog;
use crate::entities::line::Route;
use crate::entities::stop::Stop;
use crate::sdk::provider::Service;
use crate::sdk::region::Region;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::types::Json;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Default, Serialize, Deserialize)]
pub(super) struct Census {
  listed: u32,
  lines: HashMap<String, (u32, Vec<Service>)>,
  stops: HashMap<String, (u32, Vec<Service>)>,
  issued: HashMap<String, u32>,
  with_lines: HashSet<String>,
  synced: HashMap<String, DateTime<Utc>>,
}

impl Census {
  pub fn listed_lines(&self) -> u32 {
    self.listed
  }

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
  async fn get(db: &crate::Db, routes: &[Route]) -> crate::Result<Self> {
    let mut lines: HashMap<&str, (HashSet<&str>, HashSet<Service>)> = HashMap::new();
    let mut issued: HashMap<&str, HashSet<&str>> = HashMap::new();
    let mut listed = HashSet::new();
    for route in routes {
      let line = route.route_short_name.as_str();
      listed.insert((route.area.as_ref().unwrap_or(&route.region), line));
      if !route.live_only {
        issued.entry(&route.region).or_default().insert(line);
      }
      if route.area.is_none() {
        continue;
      }
      for area in &route.areas {
        let (names, services) = lines.entry(area).or_default();
        names.insert(line);
        if !route.live_only {
          services.insert(route.service);
        }
      }
    }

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
    let rows: Vec<(String, i64, Json<Vec<Service>>)> = sqlx::query_as(sqlx::AssertSqlSafe(q)).fetch_all(db).await?;
    let stops = rows.into_iter().map(|(area, n, services)| (area, (n as u32, services.0))).collect();

    let q = "SELECT DISTINCT provider FROM variants";
    let with_lines = sqlx::query_scalar(q).fetch_all(db).await?.into_iter().collect();

    let q = "SELECT provider, synced_at FROM gtfs_metadata";
    let synced = sqlx::query_as(q).fetch_all(db).await?.into_iter().collect();

    Ok(Self {
      listed: listed.len() as u32,
      lines: lines
        .into_iter()
        .map(|(area, (names, services))| (area.to_owned(), (names.len() as u32, services.into_iter().collect())))
        .collect(),
      issued: issued.into_iter().map(|(region, names)| (region.to_owned(), names.len() as u32)).collect(),
      stops,
      with_lines,
      synced,
    })
  }
}

//- cache
impl Census {
  fn key() -> String {
    crate::cache::Cache::key(crate::cache::Cache::SHARED, "catalog")
  }

  pub async fn load(state: &crate::Transit) -> crate::Result<Self> {
    let cache = &state.cache;
    let count = async { Self::get(&state.db, &Route::load_list(state).await?).await };
    cache.get_or_load(&Self::key(), cache.until_sync(), count).await
  }
}

impl Catalog {
  pub(crate) async fn warm(db: &crate::Db, cache: &crate::Cache) -> crate::Result<()> {
    let routes = Route::warm_list(db, cache).await?;
    let census = Census::get(db, &routes).await?;
    cache.set(&Census::key(), &census, cache.until_sync()).await;
    Ok(())
  }
}
