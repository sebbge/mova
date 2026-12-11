use super::{Coverage, CoverageProperties, ProviderCoverage};
use crate::cache::{Cache, Encoding, Packed};

use sqlx::types::Json;

//- sql
impl Coverage {
  async fn get(db: &crate::Db) -> crate::Result<Self> {
    let q = r#"
    WITH cells AS (
      SELECT source AS provider, floor(ST_X(geom::geometry) / $1)::int AS x, floor(ST_Y(geom::geometry) / $1)::int AS y
      FROM stop_sources
      UNION
      SELECT provider, x, y FROM fleet_cells WHERE days >= $2 AND seen_on > current_date - $3
    ),
    squares AS (
      SELECT provider, ST_MakeEnvelope(x * $1, y * $1, (x + 1) * $1, (y + 1) * $1, 4326) AS geom FROM cells
    )
    SELECT provider, ST_AsGeoJSON(ST_Multi(ST_SimplifyPreserveTopology(ST_Buffer(ST_Union(s.geom), $1, 'join=mitre'), $4)), 4)::json
    FROM squares s
    WHERE EXISTS (SELECT 1 FROM area_parts p WHERE ST_Intersects(p.geom, s.geom))
    GROUP BY provider
    ORDER BY provider
    "#;
    let rows: Vec<(String, Json<serde_json::Value>)> = sqlx::query_as(q)
      .bind(Self::CELL_DEG)
      .bind(Self::MIN_DAYS)
      .bind(Self::WINDOW_DAYS)
      .bind(Self::SIMPLIFY_DEG)
      .fetch_all(db)
      .await?;

    let features = rows
      .into_iter()
      .map(|(provider, geometry)| ProviderCoverage {
        properties: CoverageProperties { provider },
        geometry: geometry.0,
      })
      .collect();
    Ok(Self { features })
  }
}

//- cache
impl Coverage {
  fn key() -> String {
    Cache::key(Cache::SHARED, "coverage")
  }

  fn token_key() -> String {
    Cache::key(Cache::SHARED, "coverage:token")
  }

  pub async fn load(transit: &crate::Transit, enc: Encoding) -> crate::Result<Vec<u8>> {
    transit.cache.get_packed(&Self::key(), enc, Self::warm(&transit.db, &transit.cache)).await
  }

  pub async fn token(transit: &crate::Transit) -> crate::Result<String> {
    if let Some(token) = transit.cache.get(&Self::token_key()).await {
      return Ok(token);
    }
    Ok(Self::warm(&transit.db, &transit.cache).await?.token())
  }

  /// All encodings, stored and returned
  pub(crate) async fn warm(db: &crate::Db, cache: &Cache) -> crate::Result<Packed> {
    let coverage = Self::get(db).await?;
    let packed = Packed::new(&coverage, "coverage").await?;

    let ttl = cache.until_sync();
    cache.set_packed(&Self::key(), &packed, ttl).await;
    cache.set(&Self::token_key(), &packed.token(), ttl).await;

    tracing::info!(
      providers = coverage.features.len(),
      raw = packed.size(Encoding::Identity),
      gzip = packed.size(Encoding::Gzip),
      brotli = packed.size(Encoding::Br),
      "[coverage] precompressed"
    );
    Ok(packed)
  }
}
