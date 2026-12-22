use super::{Bus, Headsigns, Line, Positions};
use crate::sdk::provider::Service;

use sqlx::types::Json;

//- cache
impl Line {
  const TTL: u64 = 10;

  /// Per provider and region
  fn buses_key(region: &str, provider: &str, line_id: &str) -> String {
    crate::cache::Cache::key(region, &format!("rt:{provider}:buses:{line_id}"))
  }

  pub(crate) async fn cache_get(cache: &crate::Cache, region: &str, provider: &str, line_id: &str) -> Option<Self> {
    let buses: Vec<Bus> = cache.get(&Self::buses_key(region, provider, line_id)).await?;
    let destination = buses.first().map(|b| b.seen.destination.clone()).unwrap_or_default();
    let company = buses.first().map(|b| b.seen.company.clone()).unwrap_or_default();
    Some(Self { line_id: line_id.to_string(), buses, company, destination })
  }

  pub(crate) async fn cache_set(cache: &crate::Cache, region: &str, provider: &str, line_id: &str, buses: &[Bus]) {
    cache.set(&Self::buses_key(region, provider, line_id), &buses, Self::TTL).await;
  }

  //
  fn headsign_key(region: &str, provider: &str, route_short_name: &str) -> String {
    crate::cache::Cache::key(region, &format!("headsigns:{provider}:{route_short_name}"))
  }

  pub(crate) async fn get_headsigns_cache(
    cache: &crate::Cache,
    region: &str,
    provider: &str,
    route_short_name: &str,
  ) -> Option<Headsigns> {
    cache.get(&Self::headsign_key(region, provider, route_short_name)).await
  }

  pub(crate) async fn set_headsigns_cache(
    cache: &crate::Cache,
    region: &str,
    provider: &str,
    route_short_name: &str,
    hs: &Headsigns,
  ) {
    cache.set(&Self::headsign_key(region, provider, route_short_name), hs, cache.until_sync()).await;
  }
}

//- db
use crate::scope::Scope;
#[derive(sqlx::FromRow)]
pub struct BearingRow {
  pub bus_id: String,
  pub bearing_deg: Option<f64>,
}

#[derive(sqlx::FromRow)]
pub struct NextStopRow {
  pub bus_id: String,
  pub stop_id: String,
  pub stop_name: String,
}

#[derive(sqlx::FromRow)]
pub struct ShapeRow {
  pub bus_id: String,
  pub shape_id: String,
}

#[derive(sqlx::FromRow)]
pub struct HeadsignRow {
  pub direction_id: i16,
  pub destination: Option<String>,
}

impl Line {
  /// Rewritten only when older than an hour
  pub(crate) async fn remember_companies<'a>(db: &crate::Db, scope: &Scope, buses: impl Iterator<Item = &'a Bus>) {
    let mut pairs: Vec<(&str, &str)> = buses
      .filter(|b| !b.seen.line.is_empty() && !b.seen.company.is_empty())
      .map(|b| (b.seen.line.as_str(), b.seen.company.as_str()))
      .collect();
    pairs.sort_unstable();
    pairs.dedup();
    if pairs.is_empty() {
      return;
    }
    let (lines, companies): (Vec<&str>, Vec<&str>) = pairs.into_iter().unzip();

    let q = r#"
      INSERT INTO learning.line_companies (region, provider, line, company)
      SELECT $1, $2, t.line, t.company FROM UNNEST($3::text[], $4::text[]) AS t(line, company)
      ON CONFLICT (region, provider, line, company) DO UPDATE SET seen_at = now()
      WHERE line_companies.seen_at < now() - INTERVAL '1 hour'
    "#;
    let result =
      sqlx::query(q).bind(scope.region.id()).bind(scope.provider).bind(&lines).bind(&companies).execute(db).await;
    if let Err(e) = result {
      tracing::warn!(provider = scope.provider, error = ?e, "[fleet] line companies not saved");
    }
  }

  pub(super) async fn query_bearings(
    db: &crate::Db,
    scope: &Scope,
    line: &str,
    ids: &[String],
    lats: &[f64],
    lngs: &[f64],
    dests: &[Option<String>],
  ) -> Vec<BearingRow> {
    let q = r#"
      WITH line_shapes AS (
        SELECT DISTINCT ON (v.shape_id)
            v.destination AS headsign,
            sh.geom       AS shape
        FROM routes r
        JOIN variants v  ON v.region = r.region AND v.provider = r.provider AND v.route_id = r.route_id
        JOIN shapes   sh ON sh.region = v.region AND sh.provider = v.provider AND sh.shape_id = v.shape_id
        WHERE r.region = $6 AND r.provider = $7 AND r.route_short_name = $1
        ORDER BY v.shape_id,
          (SELECT count(*) FROM trips t
                  WHERE t.region = v.region AND t.provider = v.provider AND t.variant_id = v.variant_id) DESC, v.variant_id
    ),
    buses AS (
        SELECT * FROM unnest($2::text[], $3::float8[], $4::float8[], $5::text[])
          AS t(bus_id, bus_lat, bus_lng, bus_dest)
    )
    SELECT DISTINCT ON (b.bus_id)
        b.bus_id,
        degrees(ST_Azimuth(
            ST_LineInterpolatePoint(
                ls.shape::geometry,
                GREATEST(0, ST_LineLocatePoint(ls.shape::geometry,
                    ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)) - 0.001)
            ),
            ST_LineInterpolatePoint(
                ls.shape::geometry,
                LEAST(1, ST_LineLocatePoint(ls.shape::geometry,
                    ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)) + 0.001)
            )
        )) AS bearing_deg
    FROM buses b
    JOIN line_shapes ls ON (
        b.bus_dest IS NULL
        OR ls.headsign IS NULL
        OR UPPER(TRIM(ls.headsign)) = UPPER(TRIM(b.bus_dest))
    )
    WHERE ST_Distance(
        ls.shape::geography,
        ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)::geography
    ) < 500
    ORDER BY b.bus_id,
        ST_Distance(
            ls.shape::geography,
            ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)::geography
        )"#;
    sqlx::query_as(q)
      .bind(line)
      .bind(ids)
      .bind(lats)
      .bind(lngs)
      .bind(dests)
      .bind(scope.region.id())
      .bind(scope.provider)
      .fetch_all(db)
      .await
      .unwrap_or_default()
  }

  pub(super) async fn query_next_stops(db: &crate::Db, scope: &Scope, line: &str, p: &Positions) -> Vec<NextStopRow> {
    let q = r#"
      WITH line_shapes AS (
        SELECT DISTINCT ON (v.shape_id)
            v.variant_id, v.shape_id, v.destination AS headsign, sh.geom AS shape
        FROM routes r
        JOIN variants v  ON v.region = r.region AND v.provider = r.provider AND v.route_id = r.route_id
        JOIN shapes   sh ON sh.region = v.region AND sh.provider = v.provider AND sh.shape_id = v.shape_id
        WHERE r.region = $6 AND r.provider = $7 AND r.route_short_name = $1
        ORDER BY v.shape_id,
          (SELECT count(*) FROM trips t
                  WHERE t.region = v.region AND t.provider = v.provider AND t.variant_id = v.variant_id) DESC,
          (SELECT count(*) FROM variant_stops s
           WHERE s.region = v.region AND s.provider = v.provider AND s.variant_id = v.variant_id) DESC, v.variant_id
      ),
      buses AS (
        SELECT bus_id, ST_SetSRID(ST_MakePoint(bus_lng, bus_lat), 4326) AS pt, bus_dest, bus_shape
        FROM unnest($2::text[], $3::float8[], $4::float8[], $5::text[], $8::text[])
          AS t(bus_id, bus_lat, bus_lng, bus_dest, bus_shape)
      ),
      placed AS (
        SELECT DISTINCT ON (b.bus_id)
            b.bus_id, ls.variant_id, ls.shape, ST_LineLocatePoint(ls.shape::geometry, b.pt) AS frac
        FROM buses b
        JOIN line_shapes ls ON (
            b.bus_dest IS NULL
            OR ls.headsign IS NULL
            OR UPPER(TRIM(ls.headsign)) = UPPER(TRIM(b.bus_dest))
        ) AND (b.bus_shape IS NULL OR ls.shape_id = b.bus_shape)
        WHERE ST_DWithin(ls.shape::geography, b.pt::geography, 250)
        ORDER BY b.bus_id, ST_Distance(ls.shape::geography, b.pt::geography)
      )
      SELECT DISTINCT ON (p.bus_id) p.bus_id, s.stop_id, s.stop_name
      FROM placed p
      JOIN variant_stops vs ON vs.region = $6 AND vs.provider = $7 AND vs.variant_id = p.variant_id
      JOIN stops s ON s.region = vs.region AND s.stop_id = vs.stop_id
      WHERE ST_LineLocatePoint(p.shape::geometry, s.geom::geometry) > p.frac
      ORDER BY p.bus_id, vs.stop_sequence"#;
    sqlx::query_as(q)
      .bind(line)
      .bind(&p.ids)
      .bind(&p.lats)
      .bind(&p.lngs)
      .bind(&p.dests)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(&p.shapes)
      .fetch_all(db)
      .await
      .unwrap_or_default()
  }

  /// deg
  pub(super) async fn query_shapes(db: &crate::Db, scope: &Scope, p: &Positions) -> Vec<ShapeRow> {
    let q = r#"
      WITH buses AS (
        SELECT bus_id, line, ST_SetSRID(ST_MakePoint(lng, lat), 4326) AS pt, dest, bearing
        FROM unnest($3::text[], $4::text[], $5::float8[], $6::float8[], $7::text[], $8::float8[])
          AS t(bus_id, line, lat, lng, dest, bearing)
      ),
      line_shapes AS (
        SELECT l.line, l.shape_id, l.destination, sh.geom AS shape
        FROM (
          SELECT DISTINCT r.route_short_name AS line, v.shape_id, v.destination
          FROM routes r
          JOIN variants v ON v.region = r.region AND v.provider = r.provider AND v.route_id = r.route_id
          WHERE r.region = $1 AND r.provider = $2 AND v.shape_id IS NOT NULL
            AND r.route_short_name IN (SELECT line FROM buses)
        ) l
        JOIN shapes sh ON sh.region = $1 AND sh.provider = $2 AND sh.shape_id = l.shape_id
      ),
      near AS (
        SELECT b.bus_id, b.bearing, ls.shape_id, ls.shape, b.pt,
          ST_Distance(ls.shape::geography, b.pt::geography) AS dist,
          ST_LineLocatePoint(ls.shape, b.pt) AS frac
        FROM buses b
        JOIN line_shapes ls ON ls.line = b.line
          AND (b.dest IS NULL OR ls.destination IS NULL OR UPPER(TRIM(ls.destination)) = UPPER(TRIM(b.dest)))
        WHERE ST_DWithin(ls.shape::geography, b.pt::geography, 250)
      ),
      headed AS (
        SELECT n.*, degrees(ST_Azimuth(
            ST_LineInterpolatePoint(n.shape, GREATEST(0, n.frac - 0.001)),
            ST_LineInterpolatePoint(n.shape, LEAST(1, n.frac + 0.001)))) - n.bearing AS turn
        FROM near n
      )
      SELECT DISTINCT ON (bus_id) bus_id, shape_id
      FROM headed
      WHERE bearing IS NULL OR abs(turn - 360 * round(turn / 360)) < 90
      ORDER BY bus_id, dist, shape_id"#;
    sqlx::query_as(q)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(&p.ids)
      .bind(&p.lines)
      .bind(&p.lats)
      .bind(&p.lngs)
      .bind(&p.dests)
      .bind(&p.bearings)
      .fetch_all(db)
      .await
      .unwrap_or_default()
  }

  pub(super) async fn query_routes(
    db: &crate::Db,
    scope: &Scope,
    lines: &[&str],
  ) -> Vec<(String, Json<Service>, Option<String>)> {
    let q = r#"
      SELECT DISTINCT ON (route_short_name) route_short_name, to_jsonb(service), company
      FROM routes
      WHERE region = $1 AND provider = $2 AND route_short_name = ANY($3)
      ORDER BY route_short_name, service
      "#;
    sqlx::query_as(q).bind(scope.region.id()).bind(scope.provider).bind(lines).fetch_all(db).await.unwrap_or_default()
  }

  pub(super) async fn query_headsigns(db: &crate::Db, scope: &Scope, route_short_name: &str) -> Vec<HeadsignRow> {
    let q = r#"
      SELECT DISTINCT v.direction_id, v.destination
      FROM variants v
      JOIN routes r ON r.region = v.region AND r.provider = v.provider AND r.route_id = v.route_id
      WHERE r.region = $2 AND r.provider = $3 AND r.route_short_name = $1
        AND v.destination IS NOT NULL
      ORDER BY v.direction_id, v.destination
      "#;
    sqlx::query_as(q)
      .bind(route_short_name)
      .bind(scope.region.id())
      .bind(scope.provider)
      .fetch_all(db)
      .await
      .unwrap_or_default()
  }
}
