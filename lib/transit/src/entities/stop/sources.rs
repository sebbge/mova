use crate::sdk::feed::Platform;
use crate::sdk::geo::Point;
use crate::sdk::region::Region;

/// One source's stops, columns for `unnest`
#[derive(Default)]
pub struct SourceStops {
  ids: Vec<String>,
  names: Vec<String>,
  lats: Vec<f64>,
  lngs: Vec<f64>,
  stations: Vec<Option<String>>,
  platforms: Vec<Option<String>>,
}

impl SourceStops {
  pub fn push(&mut self, id: String, name: String, at: Point, platform: Option<Platform>) {
    let (station, code) = platform.map(|p| (p.station, p.code)).unzip();
    self.ids.push(id);
    self.names.push(name);
    self.lats.push(at.lat);
    self.lngs.push(at.lng);
    self.stations.push(station);
    self.platforms.push(code);
  }

  /// Only writer of `stop_sources` and `stops`
  pub async fn replace(
    &self,
    tx: &mut sqlx::PgConnection,
    region: Region,
    source: &str,
    priority: &[String],
  ) -> crate::Result<()> {
    let region = region.id();

    let q = "DELETE FROM stop_sources WHERE region = $1 AND source = $2 RETURNING stop_id";
    let mut touched: Vec<String> = sqlx::query_scalar(q).bind(region).bind(source).fetch_all(&mut *tx).await?;
    touched.extend_from_slice(&self.ids);

    let q = r#"
      INSERT INTO stop_sources (region, stop_id, source, stop_name, geom, area, station, platform)
      SELECT $1, t.stop_id, $2, t.stop_name, p.g::geography, a.code, t.station, t.platform
      FROM UNNEST($3::text[], $4::text[], $5::float8[], $6::float8[], $7::text[], $8::text[])
        AS t(stop_id, stop_name, lng, lat, station, platform)
      CROSS JOIN LATERAL (SELECT ST_SetSRID(ST_MakePoint(t.lng, t.lat), 4326) AS g) p
      LEFT JOIN LATERAL (SELECT code FROM area_parts WHERE ST_Intersects(geom, p.g) LIMIT 1) a ON true
      "#;
    sqlx::query(q)
      .bind(region)
      .bind(source)
      .bind(&self.ids)
      .bind(&self.names)
      .bind(&self.lngs)
      .bind(&self.lats)
      .bind(&self.stations)
      .bind(&self.platforms)
      .execute(&mut *tx)
      .await?;

    let q = r#"
      DELETE FROM stops s
      WHERE s.region = $1 AND s.stop_id = ANY($2)
        AND NOT EXISTS (SELECT 1 FROM stop_sources o WHERE o.region = s.region AND o.stop_id = s.stop_id)
      "#;
    sqlx::query(q).bind(region).bind(&touched).execute(&mut *tx).await?;

    let q = r#"
      WITH resolved AS (
        SELECT region, stop_id,
               array_agg(source ORDER BY array_position($3::text[], source) NULLS LAST, source) AS sources
        FROM stop_sources
        WHERE region = $1 AND stop_id = ANY($2)
        GROUP BY region, stop_id
      )
      INSERT INTO stops (region, stop_id, sources, stop_name, geom, area, station, platform)
      SELECT r.region, r.stop_id, r.sources, o.stop_name, o.geom, o.area, o.station, o.platform
      FROM resolved r
      JOIN stop_sources o ON o.region = r.region AND o.stop_id = r.stop_id AND o.source = r.sources[1]
      ON CONFLICT (region, stop_id) DO UPDATE SET
        sources = EXCLUDED.sources, stop_name = EXCLUDED.stop_name, geom = EXCLUDED.geom, area = EXCLUDED.area,
        station = EXCLUDED.station, platform = EXCLUDED.platform,
        zonal = stops.zonal AND cardinality(EXCLUDED.sources) = 1 AND EXCLUDED.sources[1] <> $4
      "#;
    sqlx::query(q).bind(region).bind(&touched).bind(priority).bind(source).execute(&mut *tx).await?;
    Ok(())
  }
}
