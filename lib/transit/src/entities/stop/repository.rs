use super::super::bus::Bus;
use super::corridor::Polyline;
use super::{
  ApproachingBusRow, PastStopBusRow, ScheduleProfile, ScheduledLine, ServiceKey, Sibling, Stop, StopArrival,
  StopDetail, StopHit, StopItem, StopKey, StopLine, StopLines, StopRoute, StopSchedule,
};
use crate::cache::{Effort, Encoding, Packed};
use crate::scope::Scope;
use crate::sdk::provider::Service;
use crate::sdk::region::Region;

use std::collections::{HashMap, HashSet};

impl Stop {
  pub async fn name(db: &crate::Db, key: &StopKey) -> crate::Result<Option<String>> {
    let q = "SELECT stop_name FROM stops WHERE region = $1 AND stop_id = $2";
    Ok(sqlx::query_scalar(q).bind(key.region.id()).bind(&key.id).fetch_optional(db).await?)
  }
}

impl StopLine {
  pub async fn get(db: &crate::Db, scope: &Scope, stop_id: &str) -> crate::Result<StopLines> {
    use chrono::{Local, Timelike};

    let now = Local::now();
    let today_secs = now.num_seconds_from_midnight() as i64;

    #[derive(sqlx::FromRow)]
    #[allow(dead_code)]
    struct Row {
      line: String,
      destination: Option<String>,
      secs: Option<i64>,
      rn: i64,
      zonal: bool,
      interpolated: bool,
    }

    let q = r#"
    WITH here AS MATERIALIZED (
      SELECT st.*, v.route_id, t.service_id, v.destination FROM stop_times st
      JOIN trips t ON t.region = st.region AND t.provider = st.provider AND t.trip_id = st.trip_id
      JOIN variants v ON v.region = t.region AND v.provider = t.provider AND v.variant_id = t.variant_id
      WHERE st.region = $3 AND st.provider = $4 AND st.stop_id = $2
        AND EXISTS (SELECT 1 FROM stop_times nx WHERE nx.region = st.region AND nx.provider = st.provider
                    AND nx.trip_id = st.trip_id AND nx.stop_sequence > st.stop_sequence)
    ),
    all_departures AS (
        -- today's, past 24:00 too
        SELECT
            r.route_short_name                                             AS line,
            st.destination                                                  AS destination,
            EXTRACT(EPOCH FROM (st.departure_time - $1::interval))::bigint AS secs,
            st.zonal, st.interpolated
        FROM here        st
        JOIN routes      r  ON r.region = st.region AND r.provider = st.provider AND r.route_id = st.route_id
        JOIN calendar    c  ON c.region = st.region AND c.provider = st.provider AND c.service_id = st.service_id
        WHERE st.departure_time > $1::interval
          AND c.start_date <= $5::date
          AND c.end_date   >= $5::date
          AND CASE EXTRACT(DOW FROM $5::date)::int
                WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
                WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
                WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
                WHEN 0 THEN c.sunday
              END = true

        UNION ALL

        -- yesterday's past 24:00
        SELECT
            r.route_short_name                                                             AS line,
            st.destination                                                                  AS destination,
            EXTRACT(EPOCH FROM (st.departure_time - INTERVAL '1 day' - $1::interval))::bigint AS secs,
            st.zonal, st.interpolated
        FROM here        st
        JOIN routes      r  ON r.region = st.region AND r.provider = st.provider AND r.route_id = st.route_id
        JOIN calendar    c  ON c.region = st.region AND c.provider = st.provider AND c.service_id = st.service_id
        WHERE st.departure_time > INTERVAL '1 day'
          AND st.departure_time - INTERVAL '1 day' > $1::interval
          AND c.start_date <= $5::date - 1
          AND c.end_date   >= $5::date - 1
          AND CASE EXTRACT(DOW FROM $5::date - 1)::int
                WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
                WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
                WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
                WHEN 0 THEN c.sunday
              END = true

        UNION ALL

        -- tomorrow's, fills up to 3
        SELECT
            r.route_short_name                                                             AS line,
            st.destination                                                                  AS destination,
            EXTRACT(EPOCH FROM (st.departure_time + INTERVAL '1 day' - $1::interval))::bigint AS secs,
            st.zonal, st.interpolated
        FROM here        st
        JOIN routes      r  ON r.region = st.region AND r.provider = st.provider AND r.route_id = st.route_id
        JOIN calendar    c  ON c.region = st.region AND c.provider = st.provider AND c.service_id = st.service_id
        WHERE c.start_date <= $5::date + 1
          AND c.end_date   >= $5::date + 1
          AND CASE EXTRACT(DOW FROM $5::date + 1)::int
                WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
                WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
                WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
                WHEN 0 THEN c.sunday
              END = true
    ),
    ranked AS (
        SELECT
            line, destination, secs, zonal, interpolated,
            ROW_NUMBER() OVER (
                PARTITION BY line, UPPER(TRIM(destination))
                ORDER BY secs
            ) AS rn
        FROM all_departures
        WHERE secs < 86400
    )
    SELECT line, destination, secs, rn, zonal, interpolated
    FROM ranked
    WHERE rn <= 3
    ORDER BY line, rn
    "#;
    let rows: Vec<Row> = sqlx::query_as(q)
      .bind(format!("{} seconds", today_secs))
      .bind(stop_id)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(now.date_naive())
      .fetch_all(db)
      .await?;

    let mut map = StopLines::new();
    for row in rows {
      let eta = row.secs.map(|s| chrono::Duration::seconds(s).num_minutes());
      let key = ServiceKey::new(&row.line, row.destination.as_deref());
      let entry = map.entry(key).or_insert_with(|| StopLine {
        line: row.line,
        destination: row.destination,
        company: String::new(),
        arrivals: vec![],
      });
      entry.arrivals.push(StopArrival {
        eta,
        live: false,
        bus: None,
        zonal: row.zonal,
        interpolated: row.interpolated,
        stop_position: None,
        source: super::ArrivalSource::Schedule,
        estimates: Default::default(),
      });
    }

    // roster-only lines, no arrivals
    let q = r#"
    SELECT line FROM stop_lines
    WHERE region = $2 AND provider = $3 AND stop_id = $1
    "#;
    let roster: Vec<String> =
      sqlx::query_scalar(q).bind(stop_id).bind(scope.region.id()).bind(scope.provider).fetch_all(db).await?;

    for line in roster {
      if map.values().any(|l| l.line == line) {
        continue;
      }
      map.insert(
        ServiceKey::new(&line, None),
        StopLine { line, destination: None, company: String::new(), arrivals: vec![] },
      );
    }

    let mut ids: Vec<&str> = map.values().map(|l| l.line.as_str()).collect();
    ids.sort_unstable();
    ids.dedup();
    let q = "SELECT line, company FROM line_company WHERE region = $1 AND provider = $2 AND line = ANY($3)";
    let companies: HashMap<String, String> = sqlx::query_as(q)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(&ids)
      .fetch_all(db)
      .await?
      .into_iter()
      .collect();

    for l in map.values_mut() {
      if let Some(company) = companies.get(&l.line) {
        l.company.clone_from(company);
      }
    }
    Ok(map)
  }

  /// Most frequent headsign per shape
  pub async fn shape_headsigns(
    db: &crate::Db,
    scope: &Scope,
    shape_ids: &[String],
  ) -> crate::Result<HashMap<String, String>> {
    if shape_ids.is_empty() {
      return Ok(HashMap::new());
    }
    let q = r#"
    SELECT DISTINCT ON (v.shape_id) v.shape_id, v.destination FROM variants v
    LEFT JOIN trips t ON t.region = v.region AND t.provider = v.provider AND t.variant_id = v.variant_id
    WHERE v.region = $1 AND v.provider = $2 AND v.shape_id = ANY($3) AND v.destination IS NOT NULL
    GROUP BY v.shape_id, v.destination
    ORDER BY v.shape_id, count(t.trip_id) DESC, v.destination
    "#;
    let rows: Vec<(String, String)> =
      sqlx::query_as(q).bind(scope.region.id()).bind(scope.provider).bind(shape_ids).fetch_all(db).await?;
    Ok(rows.into_iter().collect())
  }

  pub async fn ending_shapes(
    db: &crate::Db,
    scope: &Scope,
    stop_id: &str,
    shape_ids: &[String],
  ) -> crate::Result<HashSet<String>> {
    if shape_ids.is_empty() {
      return Ok(HashSet::new());
    }
    let q = r#"
    SELECT v.shape_id FROM variant_stops s
    JOIN variants v ON v.region = s.region AND v.provider = s.provider AND v.variant_id = s.variant_id
    WHERE s.region = $1 AND s.provider = $2 AND s.stop_id = $3 AND v.shape_id = ANY($4)
    GROUP BY v.shape_id
    HAVING NOT bool_or(EXISTS (SELECT 1 FROM variant_stops nx WHERE nx.region = s.region AND nx.provider = s.provider
                               AND nx.variant_id = s.variant_id AND nx.stop_sequence > s.stop_sequence))
    "#;
    let rows: Vec<String> = sqlx::query_scalar(q)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(stop_id)
      .bind(shape_ids)
      .fetch_all(db)
      .await?;
    Ok(rows.into_iter().collect())
  }

  /// Lines without any shape
  pub async fn shapeless(db: &crate::Db, scope: &Scope, lines: &[String]) -> crate::Result<Vec<String>> {
    let q = r#"
    SELECT DISTINCT r.route_short_name FROM routes r
    WHERE r.region = $1 AND r.provider = $2 AND r.route_short_name = ANY($3)
      AND NOT EXISTS (SELECT 1 FROM variants v WHERE v.region = r.region AND v.provider = r.provider
                      AND v.route_id = r.route_id AND v.shape_id IS NOT NULL)
    "#;
    Ok(sqlx::query_scalar(q).bind(scope.region.id()).bind(scope.provider).bind(lines).fetch_all(db).await?)
  }
}

//- sql
impl StopSchedule {
  const TOMORROW: usize = 3;

  pub async fn get(db: &crate::Db, key: &StopKey) -> crate::Result<Self> {
    use chrono::Local;

    #[derive(sqlx::FromRow)]
    struct Row {
      line: String,
      destination: Option<String>,
      company: Option<String>,
      secs: i64,
      tomorrow: bool,
      zonal: bool,
      interpolated: bool,
    }

    let q = r#"
    WITH here AS MATERIALIZED (
      SELECT st.*, v.route_id, t.service_id, v.destination FROM stop_times st
      JOIN trips t ON t.region = st.region AND t.provider = st.provider AND t.trip_id = st.trip_id
      JOIN variants v ON v.region = t.region AND v.provider = t.provider AND v.variant_id = t.variant_id
      WHERE st.region = $2 AND st.stop_id = $1
        AND EXISTS (SELECT 1 FROM stop_times nx WHERE nx.region = st.region AND nx.provider = st.provider
                    AND nx.trip_id = st.trip_id AND nx.stop_sequence > st.stop_sequence)
    ),
    departures AS (
      -- today's, past 24:00 too
      SELECT st.region, st.provider, r.route_short_name AS line, st.destination,
             EXTRACT(EPOCH FROM st.departure_time)::bigint AS secs, false AS tomorrow, st.zonal, st.interpolated
      FROM here st
      JOIN routes   r ON r.region = st.region AND r.provider = st.provider AND r.route_id = st.route_id
      JOIN calendar c ON c.region = st.region AND c.provider = st.provider AND c.service_id = st.service_id
      WHERE true
        AND c.start_date <= $3::date
        AND c.end_date   >= $3::date
        AND CASE EXTRACT(DOW FROM $3::date)::int
              WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
              WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
              WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
              WHEN 0 THEN c.sunday
            END = true

      UNION ALL

      -- yesterday's past 24:00
      SELECT st.region, st.provider, r.route_short_name AS line, st.destination,
             EXTRACT(EPOCH FROM st.departure_time - INTERVAL '1 day')::bigint AS secs, false AS tomorrow,
             st.zonal, st.interpolated
      FROM here st
      JOIN routes   r ON r.region = st.region AND r.provider = st.provider AND r.route_id = st.route_id
      JOIN calendar c ON c.region = st.region AND c.provider = st.provider AND c.service_id = st.service_id
      WHERE st.departure_time > INTERVAL '1 day'
        AND c.start_date <= $3::date - 1
        AND c.end_date   >= $3::date - 1
        AND CASE EXTRACT(DOW FROM $3::date - 1)::int
              WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
              WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
              WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
              WHEN 0 THEN c.sunday
            END = true

      UNION ALL

      SELECT st.region, st.provider, r.route_short_name AS line, st.destination,
             EXTRACT(EPOCH FROM st.departure_time + INTERVAL '1 day')::bigint AS secs, true AS tomorrow,
             st.zonal, st.interpolated
      FROM here st
      JOIN routes   r ON r.region = st.region AND r.provider = st.provider AND r.route_id = st.route_id
      JOIN calendar c ON c.region = st.region AND c.provider = st.provider AND c.service_id = st.service_id
      WHERE st.departure_time <= INTERVAL '1 day'
        AND c.start_date <= $3::date + 1
        AND c.end_date   >= $3::date + 1
        AND CASE EXTRACT(DOW FROM $3::date + 1)::int
              WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
              WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
              WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
              WHEN 0 THEN c.sunday
            END = true
    )
    SELECT d.line, d.destination, lc.company, d.secs, d.tomorrow, d.zonal, d.interpolated
    FROM departures d
    LEFT JOIN line_company lc ON lc.region = d.region AND lc.provider = d.provider AND lc.line = d.line
    "#;
    let now = Local::now();
    let rows: Vec<Row> =
      sqlx::query_as(q).bind(&key.id).bind(key.region.id()).bind(now.date_naive()).fetch_all(db).await?;

    struct Acc {
      line: ScheduledLine,
      tomorrow: Vec<i64>,
      zonal: usize,
      interpolated: usize,
    }

    let mut services: HashMap<ServiceKey, Acc> = HashMap::new();
    for row in rows {
      let acc = services.entry(ServiceKey::new(&row.line, row.destination.as_deref())).or_insert_with(|| Acc {
        line: ScheduledLine {
          line: row.line,
          destination: row.destination,
          company: row.company,
          departures: vec![],
          zonal: false,
          interpolated: false,
        },
        tomorrow: vec![],
        zonal: 0,
        interpolated: 0,
      });
      if row.tomorrow { &mut acc.tomorrow } else { &mut acc.line.departures }.push(row.secs);
      acc.zonal += usize::from(row.zonal);
      acc.interpolated += usize::from(row.interpolated);
    }

    let mut lines: Vec<ScheduledLine> = services
      .into_values()
      .map(|mut acc| {
        let total = acc.line.departures.len() + acc.tomorrow.len();
        acc.tomorrow.sort_unstable();
        acc.tomorrow.truncate(Self::TOMORROW);
        acc.line.departures.extend(acc.tomorrow);
        acc.line.departures.sort_unstable();
        acc.line.zonal = acc.zonal == total;
        acc.line.interpolated = acc.interpolated == total;
        acc.line
      })
      .collect();

    lines.sort_by(|a, b| ScheduledLine::by_line(a, b).then_with(|| a.destination.cmp(&b.destination)));

    Ok(Self { service_date: now.format("%Y-%m-%d").to_string(), lines })
  }
}

//- sql
impl StopRoute {
  async fn of_stop(db: &crate::Db, key: &StopKey) -> crate::Result<Vec<Self>> {
    #[derive(sqlx::FromRow)]
    struct RouteRow {
      provider: String,
      line: String,
      area: Option<String>,
      destination: Option<String>,
    }

    // natural line order, destinations by frequency
    // roster lines, no destination
    let q = r#"
    WITH here AS MATERIALIZED (
      SELECT v.region, v.provider, v.route_id, v.destination FROM stop_times st
      JOIN trips t ON t.region = st.region AND t.provider = st.provider AND t.trip_id = st.trip_id
      JOIN variants v ON v.region = t.region AND v.provider = t.provider AND v.variant_id = t.variant_id
      WHERE st.region = $2 AND st.stop_id = $1
        AND EXISTS (SELECT 1 FROM stop_times nx WHERE nx.region = st.region AND nx.provider = st.provider
                    AND nx.trip_id = st.trip_id AND nx.stop_sequence > st.stop_sequence)
    ),
    scheduled AS (
      SELECT a.provider, r.route_short_name AS line, a.destination, COUNT(*) AS n
      FROM here a
      JOIN routes r ON r.region = a.region AND r.provider = a.provider AND r.route_id = a.route_id
      GROUP BY a.provider, r.route_short_name, a.destination
    ),
    roster_only AS (
      SELECT sl.provider, sl.line, NULL::text AS destination, 0::bigint AS n
      FROM stop_lines sl
      WHERE sl.region = $2 AND sl.stop_id = $1
        AND NOT EXISTS (SELECT 1 FROM scheduled ch WHERE ch.provider = sl.provider AND ch.line = sl.line)
    )
    SELECT provider, line, destination,
           (SELECT r.area FROM routes r WHERE r.region = $2 AND r.provider = u.provider
              AND r.route_short_name = u.line AND r.area IS NOT NULL
            ORDER BY EXISTS (SELECT 1 FROM here h WHERE h.provider = r.provider AND h.route_id = r.route_id) DESC,
              r.area
            LIMIT 1) AS area
    FROM (
      SELECT * FROM scheduled UNION ALL SELECT * FROM roster_only
    ) u
    ORDER BY NULLIF(regexp_replace(line, '\D', '', 'g'), '')::bigint NULLS LAST,
             line,
             provider,
             n DESC
    "#;
    let rows: Vec<RouteRow> = sqlx::query_as(q).bind(&key.id).bind(key.region.id()).fetch_all(db).await?;

    let mut lines: Vec<Self> = Vec::new();
    for r in rows {
      match lines.last_mut() {
        Some(last) if last.line == r.line && last.provider == r.provider => {
          if let Some(d) = r.destination
            && !last.destinations.contains(&d)
          {
            last.destinations.push(d);
          }
        }
        _ => lines.push(Self {
          provider: r.provider,
          line: r.line,
          area: r.area,
          destinations: r.destination.into_iter().collect(),
        }),
      }
    }
    Ok(lines)
  }
}

//- sql
impl Stop {
  /// Same shelter across providers (m)
  pub(crate) const SAME_STOP_M: f64 = 31.0;
  /// Max stop to terminal outline distance (m)
  pub(crate) const TERMINAL_REACH_M: f64 = 50.0;
  /// Search radius for the real stop of a zone schedule (m)
  pub(crate) const ZONAL_REACH_M: f64 = 80.0;

  pub async fn get(db: &crate::Db, key: &StopKey) -> crate::Result<Self> {
    #[derive(sqlx::FromRow)]
    struct StopRow {
      sources: Vec<String>,
      #[sqlx(json)]
      services: Vec<Service>,
      stop_name: String,
      area: Option<String>,
      lat: f64,
      lng: f64,
      bearing_rad: Option<f64>,
    }

    let (region, stop_id) = (key.region.id(), key.id.as_str());
    let q = r#"
    SELECT s.sources, to_jsonb(s.services) AS services, s.stop_name, s.area, s.bearing_rad,
           round(ST_Y(s.geom::geometry)::numeric, 5)::float8 AS lat,
           round(ST_X(s.geom::geometry)::numeric, 5)::float8 AS lng
    FROM stops s WHERE s.region = $2 AND s.stop_id = $1
    "#;
    let row: Option<StopRow> = sqlx::query_as(q).bind(stop_id).bind(region).fetch_optional(db).await?;
    let row = row.ok_or_else(|| crate::Error::NotFound(format!("stop {key} not found")))?;

    // leading stop first
    let q = r#"
    WITH this_stop AS (
      SELECT region, COALESCE(cluster, stop_id) AS grp
      FROM stops WHERE region = $2 AND stop_id = $1
    )
    SELECT s.region, s.stop_id, s.sources, to_jsonb(s.services) AS services, s.stop_name, s.station, s.platform
    FROM stops s JOIN this_stop e ON s.region = e.region
    WHERE COALESCE(s.cluster, s.stop_id) = e.grp
    ORDER BY (s.stop_id = e.grp) DESC, s.sources[1], s.stop_id
    "#;

    #[derive(sqlx::FromRow)]
    struct SiblingRow {
      #[sqlx(flatten)]
      id: StopKey,
      sources: Vec<String>,
      #[sqlx(json)]
      services: Vec<Service>,
      stop_name: String,
      station: Option<String>,
      platform: Option<String>,
    }

    let group: Vec<SiblingRow> = sqlx::query_as(q).bind(stop_id).bind(region).fetch_all(db).await?;

    // shelter named after the leading stop
    let (stop_name, station, platform) = match group.first() {
      Some(s) => (s.stop_name.clone(), s.station.clone(), s.platform.clone()),
      None => (row.stop_name, None, None),
    };
    let mut siblings = Vec::with_capacity(group.len());
    for s in group {
      let lines = StopRoute::of_stop(db, &s.id).await?;
      siblings.push(Sibling { id: s.id, sources: s.sources, services: sorted(s.services), lines });
    }

    Ok(Self {
      stop_id: key.clone(),
      sources: row.sources,
      services: sorted(row.services),
      terminal: Self::is_terminal(&stop_name, station.as_deref()),
      stop_name,
      station,
      platform,
      area: row.area,
      lat: row.lat,
      lng: row.lng,
      bearing_rad: row.bearing_rad,
      siblings,
    })
  }

  pub(crate) const LISTED: &str = "(s.cluster IS NULL OR s.cluster = s.stop_id)
    AND (NOT s.zonal OR EXISTS (SELECT 1 FROM stop_times t WHERE t.region = s.region AND t.stop_id = s.stop_id))";

  const LINELESS: &str = "NOT EXISTS (
      SELECT 1 FROM stops c
      WHERE c.region = s.region AND (c.stop_id = s.stop_id OR c.cluster = s.stop_id)
        AND (EXISTS (SELECT 1 FROM variant_stops vs WHERE vs.region = c.region AND vs.stop_id = c.stop_id)
          OR EXISTS (SELECT 1 FROM stop_lines sl WHERE sl.region = c.region AND sl.stop_id = c.stop_id))
    )";

  const SERVICES: &str = "COALESCE((SELECT array_agg(DISTINCT k) FROM stops c, unnest(c.services) AS k
      WHERE c.region = s.region AND c.cluster = s.cluster), s.services)";

  /// 5 decimals (~1 m), by area not region
  pub async fn list(db: &crate::Db, area: &str) -> crate::Result<Vec<StopItem>> {
    // area is nullable
    let q = format!(
      r#"
    SELECT s.region, s.stop_id, s.stop_name AS name,
           round(ST_Y(s.geom::geometry)::numeric, 5)::float8 AS lat,
           round(ST_X(s.geom::geometry)::numeric, 5)::float8 AS lng,
           COALESCE(g.sources, s.sources) AS sources, to_jsonb({services}) AS services,
           s.station, s.platform, f.footprint, {lineless} AS lineless
    FROM stops s
    LEFT JOIN LATERAL (
      SELECT array_agg(u.source ORDER BY u.rank) AS sources
      FROM (
        SELECT o.source, min((c.stop_id <> s.stop_id)::int * 100 + o.i) AS rank
        FROM stops c, unnest(c.sources) WITH ORDINALITY AS o(source, i)
        WHERE c.region = s.region AND c.cluster = s.cluster
        GROUP BY o.source
      ) u
    ) g ON s.cluster IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT ARRAY(
        SELECT round(c::numeric, 5)::float8
        FROM ST_DumpPoints(ST_ExteriorRing(t.geom)) d,
             unnest(ARRAY[ST_X(d.geom), ST_Y(d.geom)]) WITH ORDINALITY AS u(c, i)
        ORDER BY d.path, u.i
      ) AS footprint
      FROM terminals t
      WHERE t.region = s.region AND t.stop_id = s.stop_id
      ORDER BY ST_Area(t.geom) DESC
      LIMIT 1
    ) f ON true
    WHERE COALESCE(s.area, s.region) = $1 AND {listed}
    ORDER BY s.stop_id
    "#,
      listed = Self::LISTED,
      lineless = Self::LINELESS,
      services = Self::SERVICES
    );
    let mut stops: Vec<StopItem> = sqlx::query_as(sqlx::AssertSqlSafe(q)).bind(area).fetch_all(db).await?;
    for stop in &mut stops {
      stop.services.sort();
      stop.terminal = Self::is_terminal(&stop.name, stop.station.as_deref());
    }
    Ok(stops)
  }

  pub async fn load_search(
    transit: &crate::Transit,
    term: &str,
    near: Option<crate::sdk::geo::Point>,
  ) -> crate::Result<Vec<StopHit>> {
    let q = format!(
      r#"
    WITH term AS (
      SELECT translate(lower(btrim($1)), 'áéíóúüñ', 'aeiouun') AS t
    ), words AS (
      SELECT w FROM term, unnest(string_to_array(term.t, ' ')) AS w WHERE w <> ''
    )
    SELECT s.region, s.stop_id, s.stop_name AS name,
           round(ST_Y(s.geom::geometry)::numeric, 5)::float8 AS lat,
           round(ST_X(s.geom::geometry)::numeric, 5)::float8 AS lng,
           COALESCE(s.area, s.region) AS area, s.station, s.platform, to_jsonb({services}) AS services,
           {lineless} AS lineless
    FROM stops s
    CROSS JOIN term
    CROSS JOIN LATERAL (
      SELECT translate(lower(s.stop_name || ' ' || COALESCE(s.station, '')), 'áéíóúüñ', 'aeiouun') AS name
    ) f
    LEFT JOIN LATERAL (
      SELECT true AS hit FROM stops n
      WHERE n.region = s.region AND n.stop_id = btrim($1) AND COALESCE(n.cluster, n.stop_id) = s.stop_id
      LIMIT 1
    ) number ON true
    WHERE (s.cluster IS NULL OR s.cluster = s.stop_id)
      AND NOT s.zonal
      AND (number.hit OR (
        EXISTS (SELECT 1 FROM words)
        AND NOT EXISTS (SELECT 1 FROM words WHERE f.name NOT LIKE '%' || w || '%')
      ))
    ORDER BY number.hit IS NULL,
             f.name NOT LIKE '%' || term.t || '%',
             CASE WHEN $2::float8 IS NULL THEN 0
                  ELSE ST_Distance(s.geom, ST_SetSRID(ST_MakePoint($3::float8, $2::float8), 4326)::geography) END,
             s.stop_name
    LIMIT 12
    "#,
      lineless = Self::LINELESS,
      services = Self::SERVICES
    );
    let mut hits: Vec<StopHit> = sqlx::query_as(sqlx::AssertSqlSafe(q))
      .bind(term)
      .bind(near.map(|p| p.lat))
      .bind(near.map(|p| p.lng))
      .fetch_all(&transit.db)
      .await?;
    for hit in &mut hits {
      hit.services.sort();
    }
    Ok(hits)
  }

  pub async fn rebuild_terminals(db: &crate::Db) -> crate::Result<u64> {
    sqlx::query("UPDATE terminals SET region = NULL, stop_id = NULL").execute(db).await?;

    let q = r#"
    UPDATE terminals t SET region = d.region, stop_id = d.stop_id
    FROM (
      SELECT DISTINCT ON (t.osm_id) t.osm_id, s.region, s.stop_id
      FROM terminals t
      JOIN stops s ON ST_DWithin(s.geom, t.geom::geography, $1)
      WHERE NOT s.zonal AND (s.cluster IS NULL OR s.cluster = s.stop_id)
      ORDER BY t.osm_id, (s.station IS NOT NULL OR s.stop_name ~* '^(terminal|intercambiador)\M') DESC,
               ST_Distance(s.geom, ST_Centroid(t.geom)::geography)
    ) d
    WHERE d.osm_id = t.osm_id
    "#;
    Ok(sqlx::query(q).bind(Self::TERMINAL_REACH_M).execute(db).await?.rows_affected())
  }

  pub async fn rebuild_clusters(db: &crate::Db, priority: &[String]) -> crate::Result<u64> {
    sqlx::query("UPDATE stops SET cluster = NULL WHERE cluster IS NOT NULL").execute(db).await?;

    // leader: lowest (rank of its first source, stop_id)
    let q = r#"
    WITH neighbor AS (
      SELECT DISTINCT ON (a.region, a.stop_id) a.region, a.stop_id AS aid, b.stop_id AS bid, m.leader
      FROM stops a
      JOIN stops b
        ON b.region = a.region
       AND NOT (b.sources && a.sources)
       AND NOT b.zonal
       AND ST_DWithin(a.geom, b.geom, $2)
      CROSS JOIN LATERAL (
        SELECT (COALESCE(array_position($1::text[], a.sources[1]), cardinality($1::text[]) + 1), a.stop_id)
             < (COALESCE(array_position($1::text[], b.sources[1]), cardinality($1::text[]) + 1), b.stop_id) AS a_leads
      ) r
      -- perpendicular to the leader's heading is the opposite sidewalk
      -- angle ignored under 10 m
      CROSS JOIN LATERAL (
        SELECT CASE WHEN r.a_leads THEN a.stop_id ELSE b.stop_id END AS leader,
               CASE WHEN r.a_leads THEN a.bearing_rad ELSE b.bearing_rad END AS heading,
               CASE WHEN r.a_leads THEN ST_Azimuth(a.geom, b.geom) ELSE ST_Azimuth(b.geom, a.geom) END AS hacia
      ) m
      WHERE ST_Distance(a.geom, b.geom) <= 10 OR m.heading IS NULL
         OR degrees(abs(atan2(sin(m.hacia - m.heading), cos(m.hacia - m.heading)))) NOT BETWEEN 60 AND 120
      ORDER BY a.region, a.stop_id, ST_Distance(a.geom, b.geom), b.stop_id
    ),
    mutual AS (
      SELECT v.* FROM neighbor v
      JOIN neighbor w ON w.region = v.region AND w.aid = v.bid AND w.bid = v.aid
    )
    UPDATE stops s SET cluster = m.leader
    FROM mutual m
    WHERE s.region = m.region AND s.stop_id = m.aid
    "#;

    let done = sqlx::query(q).bind(priority).bind(Self::SAME_STOP_M).execute(db).await?;
    Ok(done.rows_affected())
  }

  pub async fn rebuild_bearings(db: &crate::Db, region: Region, provider: &str) -> crate::Result<u64> {
    let q = r#"
    UPDATE stops s
    SET bearing_rad = sub.rad
    FROM (SELECT DISTINCT ON (pairs.stop_id)
      pairs.stop_id,
      ST_Azimuth(s1.geom, s2.geom) AS rad
      FROM (SELECT stop_id, LEAD(stop_id) OVER (PARTITION BY variant_id ORDER BY stop_sequence) AS next_stop_id
        FROM variant_stops WHERE region = $1 AND provider = $2) pairs
          JOIN stops s1 ON s1.region = $1 AND s1.stop_id = pairs.stop_id
          JOIN stops s2 ON s2.region = $1 AND s2.stop_id = pairs.next_stop_id
        WHERE pairs.next_stop_id IS NOT NULL
          AND ST_Distance(s1.geom, s2.geom) > 0
        ORDER BY pairs.stop_id, pairs.next_stop_id
    ) sub WHERE s.region = $1 AND s.stop_id = sub.stop_id AND s.sources[1] = $2
    "#;
    Ok(sqlx::query(q).bind(region.id()).bind(provider).execute(db).await?.rows_affected())
  }

  pub async fn rebuild_services(db: &crate::Db, defaults: &[(&str, Service)], partial: &[&str]) -> crate::Result<u64> {
    let (providers, services): (Vec<&str>, Vec<&str>) = defaults.iter().map(|&(p, s)| (p, s.id())).unzip();
    let q = r#"
    WITH served AS (
      SELECT vs.region, vs.stop_id, CASE WHEN r.provider = ANY($3) THEN 'neutral' ELSE r.service END AS service
      FROM variant_stops vs
      JOIN variants v ON v.region = vs.region AND v.provider = vs.provider AND v.variant_id = vs.variant_id
      JOIN routes r ON r.region = v.region AND r.provider = v.provider AND r.route_id = v.route_id
      UNION
      SELECT sl.region, sl.stop_id, CASE WHEN r.provider = ANY($3) THEN 'neutral' ELSE r.service END AS service
      FROM stop_lines sl
      JOIN routes r ON r.region = sl.region AND r.provider = sl.provider AND r.route_short_name = sl.line
    ),
    fallback AS (
      SELECT s.region, s.stop_id, d.service
      FROM stops s
      CROSS JOIN LATERAL unnest(s.sources) AS o(source)
      JOIN unnest($1::text[], $2::text[]) AS d(provider, service) ON d.provider = o.source
      WHERE NOT EXISTS (SELECT 1 FROM served x WHERE x.region = s.region AND x.stop_id = s.stop_id)
    ),
    computed AS (
      SELECT s.region, s.stop_id,
             COALESCE(array_agg(DISTINCT k.service) FILTER (WHERE k.service IS NOT NULL), '{}') AS services
      FROM stops s
      LEFT JOIN (SELECT * FROM served UNION ALL SELECT * FROM fallback) k
        ON k.region = s.region AND k.stop_id = s.stop_id
      GROUP BY s.region, s.stop_id
    )
    UPDATE stops s SET services = c.services
    FROM computed c
    WHERE s.region = c.region AND s.stop_id = c.stop_id AND s.services IS DISTINCT FROM c.services
    "#;
    Ok(sqlx::query(q).bind(&providers).bind(&services).bind(partial).execute(db).await?.rows_affected())
  }

  /// Moves zone marker schedules to real stops by side of the road, returns the count
  pub async fn absorb_zonal_schedules(db: &crate::Db) -> crate::Result<u64> {
    let q = r#"
    WITH candidate_pairs AS (
      SELECT DISTINCT z.region, st.provider, z.stop_id AS zid, v.shape_id
      FROM stops z
      JOIN stop_times st ON st.region = z.region AND st.stop_id = z.stop_id
      JOIN trips t ON t.region = st.region AND t.provider = st.provider AND t.trip_id = st.trip_id
      JOIN variants v ON v.region = t.region AND v.provider = t.provider AND v.variant_id = t.variant_id
      WHERE z.zonal AND v.shape_id IS NOT NULL
    ),
    chosen AS (
      SELECT DISTINCT ON (p.region, p.provider, p.zid, p.shape_id)
             p.region, p.provider, p.zid, p.shape_id, c.stop_id AS cid
      FROM candidate_pairs p
      JOIN stops z  ON z.region = p.region AND z.stop_id = p.zid
      JOIN shapes sh ON sh.region = p.region AND sh.provider = p.provider AND sh.shape_id = p.shape_id
      JOIN stops c  ON c.region = p.region AND p.provider = ANY(c.sources)
                   AND NOT c.zonal AND ST_DWithin(c.geom, z.geom, $1)
      CROSS JOIN LATERAL (
        SELECT ST_Azimuth(
          ST_LineInterpolatePoint(sh.geom, greatest(ST_LineLocatePoint(sh.geom, c.geom::geometry)
                                                    - 20.0 / ST_Length(sh.geom::geography), 0)),
          ST_LineInterpolatePoint(sh.geom, least(ST_LineLocatePoint(sh.geom, c.geom::geometry)
                                                 + 20.0 / ST_Length(sh.geom::geography), 1))) AS heading
      ) tg
      WHERE degrees(atan2(
              sin(ST_Azimuth(ST_ClosestPoint(sh.geom, c.geom::geometry), c.geom::geometry) - tg.heading),
              cos(ST_Azimuth(ST_ClosestPoint(sh.geom, c.geom::geometry), c.geom::geometry) - tg.heading)
            )) BETWEEN 0 AND 180
      ORDER BY p.region, p.provider, p.zid, p.shape_id, ST_Distance(c.geom, z.geom), c.stop_id
    ),
    crossed AS (
      DELETE FROM stop_times o
      USING chosen e, trips t, variants v
      WHERE o.region = e.region AND o.provider = e.provider AND o.stop_id = e.cid AND o.interpolated
        AND t.region = o.region AND t.provider = o.provider AND t.trip_id = o.trip_id
        AND v.region = t.region AND v.provider = t.provider AND v.variant_id = t.variant_id AND v.shape_id = e.shape_id
        AND EXISTS (SELECT 1 FROM stop_times m WHERE m.region = o.region AND m.provider = o.provider
                    AND m.trip_id = o.trip_id AND m.stop_id = e.zid)
    )
    UPDATE stop_times st SET stop_id = e.cid, zonal = TRUE
    FROM chosen e, trips t, variants v
    WHERE t.region = st.region AND t.provider = st.provider AND t.trip_id = st.trip_id
      AND v.region = t.region AND v.provider = t.provider AND v.variant_id = t.variant_id AND v.shape_id = e.shape_id
      AND st.region = e.region AND st.provider = e.provider AND st.stop_id = e.zid
    "#;
    let mut moved = sqlx::query(q).bind(Self::ZONAL_REACH_M).execute(db).await?.rows_affected();

    // second pass, one-direction markers
    let q = r#"
    WITH one_direction AS (
      SELECT z.region, st.provider, z.stop_id
      FROM stops z
      JOIN stop_times st ON st.region = z.region AND st.stop_id = z.stop_id
      JOIN trips t ON t.region = st.region AND t.provider = st.provider AND t.trip_id = st.trip_id
      JOIN variants v ON v.region = t.region AND v.provider = t.provider AND v.variant_id = t.variant_id
      WHERE z.zonal
      GROUP BY 1, 2, 3
      HAVING count(DISTINCT v.direction_id) = 1
    ),
    chosen AS (
      SELECT DISTINCT ON (u.region, u.provider, u.stop_id) u.region, u.provider, u.stop_id AS zid, c.stop_id AS cid
      FROM one_direction u
      JOIN stops z ON z.region = u.region AND z.stop_id = u.stop_id
      JOIN stops c ON c.region = u.region AND u.provider = ANY(c.sources)
                  AND NOT c.zonal AND ST_DWithin(c.geom, z.geom, $1)
      ORDER BY u.region, u.provider, u.stop_id, ST_Distance(c.geom, z.geom), c.stop_id
    ),
    crossed AS (
      DELETE FROM stop_times o
      USING chosen e
      WHERE o.region = e.region AND o.provider = e.provider AND o.stop_id = e.cid AND o.interpolated
        AND EXISTS (SELECT 1 FROM stop_times m WHERE m.region = o.region AND m.provider = o.provider
                    AND m.trip_id = o.trip_id AND m.stop_id = e.zid)
    )
    UPDATE stop_times st SET stop_id = e.cid, zonal = TRUE
    FROM chosen e
    WHERE st.region = e.region AND st.provider = e.provider AND st.stop_id = e.zid
    "#;
    moved += sqlx::query(q).bind(Self::ZONAL_REACH_M).execute(db).await?.rows_affected();

    Ok(moved)
  }

  /// Departments with stops
  pub async fn areas(db: &crate::Db) -> crate::Result<Vec<String>> {
    let q = "SELECT DISTINCT COALESCE(area, region) AS area FROM stops ORDER BY 1";
    Ok(sqlx::query_scalar(q).fetch_all(db).await?)
  }
}

fn sorted(mut services: Vec<Service>) -> Vec<Service> {
  services.sort();
  services
}

//- cache
impl Stop {
  fn stop_key(key: &StopKey) -> String {
    crate::cache::Cache::key(key.region.id(), &format!("stop:{}", key.id))
  }

  pub async fn load(state: &crate::Transit, key: &StopKey) -> crate::Result<Self> {
    let cache = &state.cache;
    cache.get_or_load(&Self::stop_key(key), cache.until_sync(), Self::get(&state.db, key)).await
  }

  fn list_key(area: &str) -> String {
    crate::cache::Cache::key(area, "stops:area")
  }

  pub async fn load_list(transit: &crate::Transit, area: &str, enc: Encoding) -> crate::Result<Vec<u8>> {
    let key = Self::list_key(area);
    transit.cache.get_packed(&key, enc, &key, Self::pack_list(&transit.db, &transit.cache, area)).await
  }

  pub(crate) async fn warm_list(db: &crate::Db, cache: &crate::Cache, area: &str) -> crate::Result<Packed> {
    let _flight = cache.flight(&Self::list_key(area)).await;
    Self::pack_list(db, cache, area).await
  }

  /// All encodings, stored and returned
  async fn pack_list(db: &crate::Db, cache: &crate::Cache, area: &str) -> crate::Result<Packed> {
    let stops = Self::list(db, area).await?;
    let count = stops.len();
    let packed = Packed::new(stops, "stop list", Effort::Max).await?;
    cache.set_packed(&Self::list_key(area), &packed, cache.until_sync()).await;

    tracing::info!(
      area,
      stops = count,
      raw = packed.size(Encoding::Identity),
      gzip = packed.size(Encoding::Gzip),
      brotli = packed.size(Encoding::Br),
      "[stops] precompressed list"
    );
    Ok(packed)
  }
}

// cache

impl StopSchedule {
  fn schedule_key(key: &StopKey, date: &str) -> String {
    crate::cache::Cache::key(key.region.id(), &format!("schedule:{}:{date}", key.id))
  }

  /// Expires at midnight
  pub async fn load(state: &crate::Transit, key: &StopKey) -> crate::Result<Self> {
    let cache = &state.cache;
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let ttl = crate::cache::Cache::until_midnight().min(cache.until_sync());
    cache.get_or_load(&Self::schedule_key(key, &today), ttl, Self::get(&state.db, key)).await
  }
}
impl StopDetail {
  const TTL: u64 = 10;

  fn stop_detail_key(key: &StopKey) -> String {
    crate::cache::Cache::key(key.region.id(), &format!("stop_detail:{}", key.id))
  }

  pub async fn load(state: &crate::Transit, key: &StopKey) -> crate::Result<Self> {
    state.cache.get_or_load(&Self::stop_detail_key(key), Self::TTL, Self::assemble(state, key)).await
  }
}

// bus-stop projection

macro_rules! projection_cte {
  () => {
    r#"
      WITH target AS (
          SELECT s.geom,
                 COALESCE(s.bearing_rad,
                          (SELECT h.bearing_rad FROM stops h
                           WHERE h.region = s.region AND h.cluster = s.cluster AND h.bearing_rad IS NOT NULL
                           ORDER BY h.stop_id LIMIT 1)) AS heading
          FROM stops s WHERE s.region = $7 AND s.stop_id = $5
      ),
      calls AS (
          SELECT v.shape_id,
                 EXISTS (SELECT 1 FROM variant_stops nx WHERE nx.region = vs.region AND nx.provider = vs.provider
                         AND nx.variant_id = vs.variant_id AND nx.stop_sequence > vs.stop_sequence) AS boards
          FROM variant_stops vs
          JOIN variants      v ON v.region = vs.region AND v.provider = vs.provider AND v.variant_id = vs.variant_id
          WHERE vs.region = $7 AND vs.provider = $8 AND vs.stop_id = $5
      ),
      served AS (SELECT DISTINCT shape_id FROM calls WHERE boards),
      ending AS (SELECT DISTINCT shape_id FROM calls WHERE NOT boards EXCEPT SELECT shape_id FROM served),
      shape_variants AS (
          SELECT DISTINCT r.route_short_name AS line, v.shape_id, v.destination AS headsign
          FROM routes r
          JOIN variants v ON v.region = r.region AND v.provider = r.provider AND v.route_id = r.route_id
          WHERE r.region = $7 AND r.provider = $8 AND r.route_short_name = ANY($1::text[])
      ),
      -- geometry once per shape
      stop_shapes AS (
          SELECT v.line, v.shape_id, v.headsign,
              sh.geom AS shape,
              ST_LineLocatePoint(sh.geom, p.geom::geometry) AS stop_frac,
              v.shape_id IN (SELECT shape_id FROM served) AS serves
          FROM shape_variants v
          JOIN shapes sh ON sh.region = $7 AND sh.provider = $8 AND sh.shape_id = v.shape_id
          CROSS JOIN target p
          WHERE v.shape_id IN (SELECT shape_id FROM served)
             OR (ST_DWithin(sh.geom::geography, p.geom::geography, 30)
                 AND v.shape_id NOT IN (SELECT shape_id FROM ending))
      ),
      line_shapes AS (
          SELECT rc.*
          FROM stop_shapes rc
          CROSS JOIN target p
          WHERE rc.serves
             OR (NOT EXISTS (SELECT 1 FROM stop_shapes x WHERE x.line = rc.line AND x.serves)
                 -- TODO: without a heading of its own or a sibling, both directions enter
                 AND (p.heading IS NULL
                      OR cos(ST_Azimuth(
                               ST_LineInterpolatePoint(rc.shape,
                                 greatest(rc.stop_frac - 15.0 / ST_Length(rc.shape::geography), 0)),
                               ST_LineInterpolatePoint(rc.shape,
                                 least(rc.stop_frac + 15.0 / ST_Length(rc.shape::geography), 1)))
                             - p.heading) > 0))
      ),
      buses AS (
          SELECT *
          FROM unnest($1::text[], $2::float8[], $3::float8[], $4::text[], $6::text[], $9::text[])
            AS t(bus_line, bus_lat, bus_lng, bus_dest, bus_id, bus_shape)
      )
"#
  };
}

/// Realtime shape, else destination text
macro_rules! projection_match {
  () => {
    r#"
      JOIN line_shapes ls ON ls.line = b.bus_line
        AND CASE
              WHEN EXISTS (SELECT 1 FROM shapes x
                           WHERE x.region = $7 AND x.provider = $8 AND x.shape_id = b.bus_shape)
                THEN ls.shape_id = b.bus_shape
              ELSE b.bus_dest IS NULL
                   OR ls.headsign IS NULL
                   OR UPPER(TRIM(ls.headsign)) = UPPER(TRIM(b.bus_dest))
            END
"#
  };
}

impl StopArrival {
  /// Remaining distance of buses before the stop
  pub async fn query_approaching(
    db: &crate::Db,
    scope: &Scope,
    stop_id: &str,
    buses: &[Bus],
  ) -> crate::Result<Vec<ApproachingBusRow>> {
    if buses.is_empty() {
      return Ok(Vec::new());
    }

    let mut p_lines: Vec<String> = Vec::with_capacity(buses.len());
    let mut p_lats: Vec<f64> = Vec::with_capacity(buses.len());
    let mut p_lngs: Vec<f64> = Vec::with_capacity(buses.len());
    let mut p_dests: Vec<Option<String>> = Vec::with_capacity(buses.len());
    let mut p_ids: Vec<Option<String>> = Vec::with_capacity(buses.len());
    let mut p_shapes: Vec<Option<String>> = Vec::with_capacity(buses.len());

    for bus in buses {
      p_lines.push(bus.seen.line.clone());
      p_lats.push(bus.seen.location.lat);
      p_lngs.push(bus.seen.location.lng);
      p_dests.push(bus.seen.destination.clone());
      p_ids.push(Some(bus.seen.id.clone()));
      p_shapes.push(bus.seen.shape_id.clone());
    }

    #[derive(sqlx::FromRow)]
    struct Row {
      line: String,
      headsign: Option<String>,
      bus_id: Option<String>,
      shape_id: Option<String>,
      remaining_m: Option<f64>,
      bus_frac: f64,
      stop_frac: f64,
      fracs: Option<Vec<f64>>,
      secs: Option<Vec<f64>>,
    }

    // reference trip in progress on the shape, today
    let q = concat!(
      projection_cte!(),
      r#"
      , nearby AS (
          SELECT DISTINCT ON (b.bus_id)
              b.bus_line AS line, ls.headsign, b.bus_id, ls.shape_id, ls.shape, ls.stop_frac,
              ST_LineLocatePoint(ls.shape,
                  ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)) AS bus_frac
          FROM buses b"#,
      projection_match!(),
      r#"
          WHERE ST_LineLocatePoint(ls.shape,
                  ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)) < ls.stop_frac
            AND ST_Distance(ls.shape::geography,
                  ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)::geography) < 500
          ORDER BY b.bus_id,
              ST_Distance(ls.shape::geography,
                  ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)::geography),
              UPPER(TRIM(ls.headsign)) IS NOT DISTINCT FROM UPPER(TRIM(b.bus_dest)) DESC
      )
      SELECT c.line, c.headsign, c.bus_id, c.shape_id, c.bus_frac, c.stop_frac,
             ST_Length(ST_LineSubstring(c.shape, c.bus_frac, c.stop_frac)::geography) AS remaining_m,
             n.fracs, n.secs
      FROM nearby c
      LEFT JOIN LATERAL (
          SELECT tr.trip_id
          FROM trips tr
          JOIN variants v ON v.region = tr.region AND v.provider = tr.provider AND v.variant_id = tr.variant_id
          WHERE tr.region = $7 AND tr.provider = $8 AND v.shape_id = c.shape_id AND tr.starts IS NOT NULL
          ORDER BY
              EXISTS (
                  SELECT 1 FROM calendar k
                  WHERE k.region = tr.region AND k.provider = tr.provider AND k.service_id = tr.service_id
                    AND $11::date BETWEEN k.start_date AND k.end_date
                    AND CASE EXTRACT(DOW FROM $11::date)::int
                          WHEN 1 THEN k.monday    WHEN 2 THEN k.tuesday
                          WHEN 3 THEN k.wednesday WHEN 4 THEN k.thursday
                          WHEN 5 THEN k.friday    WHEN 6 THEN k.saturday
                          WHEN 0 THEN k.sunday
                        END
              ) DESC,
              ($10::interval BETWEEN tr.starts AND tr.ends
               OR $10::interval + INTERVAL '1 day' BETWEEN tr.starts AND tr.ends) DESC,
              abs(EXTRACT(EPOCH FROM tr.starts - $10::interval))
          LIMIT 1
      ) v ON true
      LEFT JOIN LATERAL (
          SELECT array_agg(ST_LineLocatePoint(c.shape, s.geom::geometry) ORDER BY st.stop_sequence) AS fracs,
                 array_agg(EXTRACT(EPOCH FROM st.departure_time)::float8 ORDER BY st.stop_sequence) AS secs
          FROM stop_times st
          JOIN stops s ON s.region = st.region AND s.stop_id = st.stop_id
          WHERE st.region = $7 AND st.provider = $8 AND st.trip_id = v.trip_id
      ) n ON true
      "#
    );
    let now = chrono::Local::now();
    let rows: Vec<Row> = sqlx::query_as(q)
      .bind(&p_lines)
      .bind(&p_lats)
      .bind(&p_lngs)
      .bind(&p_dests)
      .bind(stop_id)
      .bind(&p_ids)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(&p_shapes)
      .bind(format!("{} seconds", chrono::Timelike::num_seconds_from_midnight(&now)))
      .bind(now.date_naive())
      .fetch_all(db)
      .await?;

    Ok(
      rows
        .into_iter()
        .filter_map(|r| {
          let remaining_m = r.remaining_m.filter(|&m| m > 0.0)?;
          let scheduled_s = match (&r.fracs, &r.secs) {
            (Some(fracs), Some(secs)) => ScheduleProfile::new(fracs, secs).between(r.bus_frac, r.stop_frac),
            _ => None,
          };
          Some(ApproachingBusRow {
            line: r.line,
            headsign: r.headsign,
            bus_id: r.bus_id.unwrap_or_default(),
            shape_id: r.shape_id,
            remaining_m,
            scheduled_s,
          })
        })
        .collect(),
    )
  }

  /// Distance (m) of buses past the stop, within a margin
  pub async fn query_past_stop(
    db: &crate::Db,
    scope: &Scope,
    stop_id: &str,
    buses: &[Bus],
  ) -> crate::Result<Vec<PastStopBusRow>> {
    if buses.is_empty() {
      return Ok(Vec::new());
    }

    let mut p_lines: Vec<String> = Vec::with_capacity(buses.len());
    let mut p_lats: Vec<f64> = Vec::with_capacity(buses.len());
    let mut p_lngs: Vec<f64> = Vec::with_capacity(buses.len());
    let mut p_dests: Vec<Option<String>> = Vec::with_capacity(buses.len());
    let mut p_ids: Vec<Option<String>> = Vec::with_capacity(buses.len());
    let mut p_shapes: Vec<Option<String>> = Vec::with_capacity(buses.len());

    for bus in buses {
      p_lines.push(bus.seen.line.clone());
      p_lats.push(bus.seen.location.lat);
      p_lngs.push(bus.seen.location.lng);
      p_dests.push(bus.seen.destination.clone());
      p_ids.push(Some(bus.seen.id.clone()));
      p_shapes.push(bus.seen.shape_id.clone());
    }

    #[derive(sqlx::FromRow)]
    struct Row {
      line: String,
      headsign: Option<String>,
      bus_id: Option<String>,
      past_m: Option<f64>,
    }

    let q = concat!(
      projection_cte!(),
      r#"
      SELECT DISTINCT ON (b.bus_id)
          b.bus_line AS line, ls.headsign, b.bus_id,
          ST_Length(ST_LineSubstring(
              ls.shape,
              ls.stop_frac,
              ST_LineLocatePoint(ls.shape,
                  ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326))
          )::geography) AS past_m
      FROM buses b"#,
      projection_match!(),
      r#"
      WHERE ST_LineLocatePoint(ls.shape,
              ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)) >= ls.stop_frac
        AND ST_LineLocatePoint(ls.shape,
              ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)) <= ls.stop_frac + 0.05
        AND ST_Distance(ls.shape::geography,
              ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)::geography) < 500
      ORDER BY b.bus_id,
          ST_Distance(ls.shape::geography,
              ST_SetSRID(ST_MakePoint(b.bus_lng, b.bus_lat), 4326)::geography),
          UPPER(TRIM(ls.headsign)) IS NOT DISTINCT FROM UPPER(TRIM(b.bus_dest)) DESC
      "#
    );
    let rows: Vec<Row> = sqlx::query_as(q)
      .bind(&p_lines)
      .bind(&p_lats)
      .bind(&p_lngs)
      .bind(&p_dests)
      .bind(stop_id)
      .bind(&p_ids)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(&p_shapes)
      .fetch_all(db)
      .await?;

    Ok(
      rows
        .into_iter()
        .map(|r| PastStopBusRow {
          line: r.line,
          headsign: r.headsign,
          bus_id: r.bus_id.unwrap_or_default(),
          past_m: r.past_m.unwrap_or(0.0),
        })
        .collect(),
    )
  }
}

impl ScheduledLine {
  /// Natural order, must match the `Stop::get` ORDER BY
  fn by_line(a: &Self, b: &Self) -> std::cmp::Ordering {
    let (a, b) = (a.line.as_str(), b.line.as_str());
    fn digits(s: &str) -> Option<u64> {
      let n: String = s.chars().filter(char::is_ascii_digit).collect();
      n.parse().ok()
    }
    match (digits(a), digits(b)) {
      (Some(x), Some(y)) => x.cmp(&y).then_with(|| a.cmp(b)),
      (Some(_), None) => std::cmp::Ordering::Less,
      (None, Some(_)) => std::cmp::Ordering::Greater,
      (None, None) => a.cmp(b),
    }
  }
}

impl Polyline {
  pub(super) async fn query_geojson(db: &crate::Db, scope: &Scope, shape_id: &str) -> Option<String> {
    let q = "SELECT ST_AsGeoJSON(geom) FROM shapes WHERE region = $1 AND provider = $2 AND shape_id = $3";
    sqlx::query_scalar(q)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(shape_id)
      .fetch_optional(db)
      .await
      .ok()
      .flatten()
  }
}

#[cfg(test)]
mod tests {
  use super::{ScheduledLine, Stop};

  #[test]
  fn sorts_lines_naturally() {
    let line = |l: &str| ScheduledLine {
      line: l.into(),
      destination: None,
      company: None,
      departures: Vec::new(),
      zonal: false,
      interpolated: false,
    };
    let mut lines: Vec<ScheduledLine> = ["100", "2", "L1", "17", "124 SD", "BT1", "G"].map(line).into();
    lines.sort_by(ScheduledLine::by_line);
    let names: Vec<&str> = lines.iter().map(|l| l.line.as_str()).collect();
    assert_eq!(names, ["BT1", "L1", "2", "17", "100", "124 SD", "G"]);
  }

  #[test]
  fn terminals_by_station_or_leading_word() {
    assert!(Stop::is_terminal("Andén 4", Some("Tres Cruces")));
    assert!(Stop::is_terminal("Terminal Colón", None));
    assert!(Stop::is_terminal("INTERCAMBIADOR BELLONI", None));
    assert!(!Stop::is_terminal("Terminales del Puerto", None));
    assert!(!Stop::is_terminal("Avenida Terminal", None));
  }
}
