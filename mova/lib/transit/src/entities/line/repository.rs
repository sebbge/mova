use super::super::stop::StopKey;
use super::course::VariantRow;
use super::{
  DayTimetable, DayType, DirectionInfo, LineCourse, Route, RouteSchedule, RouteStop, RouteTimes, ScheduleDeparture,
  ScheduleHour, Variant, Week,
};
use crate::scope::Scope;
use crate::sdk::Ref;

use chrono::{Datelike, NaiveDate, Timelike, Weekday};
use std::collections::{HashMap, VecDeque};

//- sql
impl Route {
  pub async fn search(db: &crate::Db, q: &str) -> crate::Result<Vec<Self>> {
    let pattern = format!("%{}%", q);

    let routes = sqlx::query_as::<_, Route>(
      r#"
    SELECT provider || '-' || route_id AS route_id, route_short_name, route_long_name, agency_id, region, area,
           to_jsonb(service) AS service
    FROM routes r
    WHERE (route_short_name ILIKE $1 OR route_long_name ILIKE $1)
      AND EXISTS (SELECT 1 FROM variants v WHERE v.region = r.region AND v.provider = r.provider AND v.route_id = r.route_id)
    ORDER BY
      CASE WHEN UPPER(route_short_name) = UPPER($2) THEN 0 ELSE 1 END,
      route_short_name
    LIMIT 20
    "#,
    )
    .bind(&pattern)
    .bind(q)
    .fetch_all(db)
    .await?;

    Ok(routes)
  }
}

impl Route {
  pub async fn list(db: &crate::Db) -> crate::Result<Vec<Self>> {
    let q = r#"
    SELECT provider || '-' || route_id AS route_id, route_short_name, route_long_name, agency_id, region, area,
           to_jsonb(service) AS service
    FROM routes r
    WHERE EXISTS (SELECT 1 FROM variants v WHERE v.region = r.region AND v.provider = r.provider AND v.route_id = r.route_id)
    ORDER BY NULLIF(regexp_replace(route_short_name, '\D', '', 'g'), '')::bigint NULLS LAST,
             route_short_name, route_id
    "#;
    Ok(sqlx::query_as::<_, Route>(q).fetch_all(db).await?)
  }

  pub async fn load_list(state: &crate::Transit) -> crate::Result<Vec<Self>> {
    let cache = &state.cache;
    cache
      .get_or_load(
        &crate::cache::Cache::key(crate::cache::Cache::SHARED, "routes:all"),
        cache.until_sync(),
        Self::list(&state.db),
      )
      .await
  }
}

#[derive(sqlx::FromRow)]
struct VariantHead {
  variant_id: String,
  route_id: String,
  direction_id: i16,
  shape_id: Option<String>,
  destination: Option<String>,
  origin: Option<String>,
}

impl Variant {
  pub async fn get(db: &crate::Db, scope: &Scope, variant_id: &str) -> crate::Result<Self> {
    let q = r#"
      SELECT variant_id, route_id, direction_id, shape_id, destination, origin FROM variants
      WHERE region = $1 AND provider = $2 AND variant_id = $3
    "#;
    let head: VariantHead = sqlx::query_as(q)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(variant_id)
      .fetch_optional(db)
      .await?
      .ok_or_else(|| crate::Error::NotFound(format!("no variant {variant_id}")))?;
    Self::build(db, scope, head).await
  }

  pub async fn get_by_shape(db: &crate::Db, scope: &Scope, shape_id: &str) -> crate::Result<Self> {
    let q = r#"
      SELECT v.variant_id, v.route_id, v.direction_id, v.shape_id, v.destination, v.origin FROM variants v
      WHERE v.region = $1 AND v.provider = $2 AND v.shape_id = $3
      ORDER BY (SELECT count(*) FROM trips t
                WHERE t.region = v.region AND t.provider = v.provider AND t.variant_id = v.variant_id) DESC,
               (SELECT count(*) FROM variant_stops s
                WHERE s.region = v.region AND s.provider = v.provider AND s.variant_id = v.variant_id) DESC,
               v.variant_id
      LIMIT 1
    "#;
    let head: VariantHead = sqlx::query_as(q)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(shape_id)
      .fetch_optional(db)
      .await?
      .ok_or_else(|| crate::Error::NotFound(format!("no variants for shape {shape_id}")))?;
    Self::build(db, scope, head).await
  }

  async fn directions(db: &crate::Db, scope: &Scope, route_id: &str) -> crate::Result<Vec<DirectionInfo>> {
    let q = r#"
      SELECT DISTINCT ON (direction_id) direction_id, destination
      FROM (
        SELECT v.direction_id, v.destination, count(t.trip_id) AS trips
        FROM variants v
        LEFT JOIN trips t ON t.region = v.region AND t.provider = v.provider AND t.variant_id = v.variant_id
        WHERE v.region = $2 AND v.provider = $3 AND v.route_id = $1
        GROUP BY v.direction_id, v.destination
      ) d
      ORDER BY direction_id, trips DESC, destination
    "#;
    let rows: Vec<(i16, Option<String>)> =
      sqlx::query_as(q).bind(route_id).bind(scope.region.id()).bind(scope.provider).fetch_all(db).await?;
    Ok(rows.into_iter().map(|(direction_id, headsign)| DirectionInfo { direction_id, headsign }).collect())
  }

  async fn build(db: &crate::Db, scope: &Scope, head: VariantHead) -> crate::Result<Self> {
    let shape = match &head.shape_id {
      Some(shape_id) => {
        let q = r#"
          SELECT ST_AsGeoJSON(geom, 5) FROM shapes
          WHERE region = $2 AND provider = $3 AND shape_id = $1
        "#;
        let geojson_str: Option<String> =
          sqlx::query_scalar(q).bind(shape_id).bind(scope.region.id()).bind(scope.provider).fetch_optional(db).await?;
        let shape_geojson = geojson_str.ok_or_else(|| crate::Error::NotFound(format!("no shape {shape_id}")))?;
        serde_json::from_str(&shape_geojson).unwrap_or(serde_json::Value::Null)
      }
      None => serde_json::Value::Null,
    };

    #[derive(sqlx::FromRow)]
    struct StopRow {
      stop_id: String,
      cluster: String,
      stop_name: String,
      area: Option<String>,
      stop_sequence: i32,
      lat: f64,
      lng: f64,
      bearing_rad: Option<f64>,
      station: Option<String>,
      platform: Option<String>,
    }

    let q = r#"
      SELECT s.stop_id, COALESCE(s.cluster, s.stop_id) AS cluster,
             s.stop_name, s.area, vs.stop_sequence, round(ST_Y(s.geom::geometry)::numeric, 5)::float8 AS lat, round(ST_X(s.geom::geometry)::numeric, 5)::float8 AS lng, s.bearing_rad,
             s.station, s.platform
      FROM variant_stops vs JOIN stops s ON s.region = vs.region AND s.stop_id = vs.stop_id
      WHERE vs.region = $2 AND vs.provider = $3 AND vs.variant_id = $1
      ORDER BY vs.stop_sequence
    "#;
    let rows: Vec<StopRow> =
      sqlx::query_as(q).bind(&head.variant_id).bind(scope.region.id()).bind(scope.provider).fetch_all(db).await?;
    let stops = rows
      .into_iter()
      .map(|s| RouteStop {
        stop_id: StopKey::new(scope.region, s.stop_id),
        cluster: StopKey::new(scope.region, s.cluster),
        stop_name: s.stop_name,
        area: s.area,
        stop_sequence: s.stop_sequence,
        lat: s.lat,
        lng: s.lng,
        bearing_rad: s.bearing_rad,
        station: s.station,
        platform: s.platform,
      })
      .collect();

    Ok(Variant {
      variant_id: Ref::new(scope.provider, &head.variant_id).to_string(),
      route_id: Ref::new(scope.provider, &head.route_id).to_string(),
      available_directions: Self::directions(db, scope, &head.route_id).await?,
      direction_id: head.direction_id,
      origin: head.origin,
      headsign: head.destination,
      shape_id: head.shape_id,
      shape,
      stops,
    })
  }
}

impl RouteTimes {
  /// Aligned with `stops`
  async fn get(db: &crate::Db, scope: &Scope, variant: &Variant, stop: Option<&str>) -> crate::Result<Self> {
    let variant_id = variant.variant_id.parse::<Ref>().map(|r| r.id).unwrap_or_default();

    // yesterday past 24 h, 1 min grace, local time from here
    let now = chrono::Local::now();
    let q = r#"
      WITH shown AS (
        SELECT route_id, direction_id, shape_id, destination FROM variants
        WHERE region = $1 AND provider = $2 AND variant_id = $3
      ),
      day_trips AS (
        SELECT t.trip_id, t.starts, d.shift
        FROM shown w
        JOIN variants v ON v.region = $1 AND v.provider = $2 AND v.route_id = w.route_id
         AND v.direction_id = w.direction_id AND v.shape_id IS NOT DISTINCT FROM w.shape_id
         AND (w.shape_id IS NOT NULL OR v.destination IS NOT DISTINCT FROM w.destination)
        JOIN trips t ON t.region = v.region AND t.provider = v.provider AND t.variant_id = v.variant_id
        JOIN calendar c ON c.region = t.region AND c.provider = t.provider AND c.service_id = t.service_id
        JOIN (VALUES ($5::date, 0), ($5::date - 1, 86400)) AS d(day, shift)
          ON c.start_date <= d.day AND c.end_date >= d.day
         AND CASE EXTRACT(DOW FROM d.day)::int
               WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
               WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
               WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
               WHEN 0 THEN c.sunday
             END = true
      ),
      anchor_stop AS (
        SELECT v.trip_id, v.shift, EXTRACT(EPOCH FROM v.starts)::int - v.shift AS secs
        FROM day_trips v WHERE $4::text IS NULL AND v.starts IS NOT NULL
        UNION ALL
        SELECT v.trip_id, v.shift, EXTRACT(EPOCH FROM st.departure_time)::int - v.shift
        FROM day_trips v
        JOIN stop_times st ON st.region = $1 AND st.provider = $2 AND st.trip_id = v.trip_id AND st.stop_id = $4
      ),
      next_trip AS (
        SELECT trip_id, shift FROM anchor_stop
        WHERE secs >= $6 - 60
        ORDER BY secs LIMIT 1
      )
      SELECT st.stop_id, EXTRACT(EPOCH FROM st.arrival_time)::int - p.shift AS secs
      FROM next_trip p
      JOIN stop_times st ON st.region = $1 AND st.provider = $2 AND st.trip_id = p.trip_id
      ORDER BY st.stop_sequence
    "#;
    let rows: Vec<(String, i32)> = sqlx::query_as(q)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(&variant_id)
      .bind(stop)
      .bind(now.date_naive())
      .bind(now.num_seconds_from_midnight() as i32)
      .fetch_all(db)
      .await?;
    // by appearance, loops repeat stops
    let mut by_stop: HashMap<String, VecDeque<i32>> = HashMap::new();
    for (stop_id, secs) in rows {
      by_stop.entry(stop_id).or_default().push_back(secs);
    }
    let times = if by_stop.is_empty() {
      vec![]
    } else {
      variant.stops.iter().map(|s| by_stop.get_mut(&s.stop_id.id)?.pop_front()).collect()
    };
    Ok(Self { times })
  }
}

impl DayType {
  pub const ALL: [Self; 3] = [Self::Workday, Self::Saturday, Self::Sunday];

  pub fn of(date: NaiveDate) -> Self {
    match date.weekday() {
      Weekday::Sat => Self::Saturday,
      Weekday::Sun => Self::Sunday,
      _ => Self::Workday,
    }
  }

  /// Today if it matches, else the next one
  pub fn next_date(self, today: NaiveDate) -> NaiveDate {
    today.iter_days().find(|d| Self::of(*d) == self).unwrap_or(today)
  }

  async fn busiest_dates(db: &crate::Db) -> crate::Result<Vec<NaiveDate>> {
    let today = chrono::Local::now().date_naive();
    let q = r#"
    SELECT d.date::date, count(*)
    FROM generate_series($1::date, $1::date + 13, interval '1 day') AS d(date)
    JOIN calendar c ON c.start_date <= d.date AND c.end_date >= d.date
      AND CASE EXTRACT(DOW FROM d.date)::int
            WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
            WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
            WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
            WHEN 0 THEN c.sunday
          END
    JOIN trips t ON t.region = c.region AND t.provider = c.provider AND t.service_id = c.service_id
    GROUP BY 1
    "#;
    let counts: Vec<(NaiveDate, i64)> = sqlx::query_as(q).bind(today).fetch_all(db).await?;
    Ok(
      Self::ALL
        .iter()
        .map(|&day| {
          let busiest =
            counts.iter().filter(|(date, _)| Self::of(*date) == day).max_by(|(a, x), (b, y)| x.cmp(y).then(b.cmp(a)));
          busiest.map_or_else(|| day.next_date(today), |(date, _)| *date)
        })
        .collect(),
    )
  }
}

impl RouteSchedule {
  /// Departures at the stop from any shape, last stops excluded
  async fn get(
    db: &crate::Db,
    scope: &Scope,
    route_id: &str,
    direction: i16,
    stop: &str,
    day: DayType,
    date: NaiveDate,
  ) -> crate::Result<Self> {
    let q = r#"
      SELECT DISTINCT ON (secs) secs, (secs / 60 % 60) AS minute, zonal, interpolated
      FROM (
        SELECT EXTRACT(EPOCH FROM st.departure_time)::int AS secs, st.zonal, st.interpolated
        FROM variants v
        JOIN trips t ON t.region = v.region AND t.provider = v.provider AND t.variant_id = v.variant_id
        JOIN calendar c ON c.region = t.region AND c.provider = t.provider AND c.service_id = t.service_id
        JOIN stop_times st ON st.region = t.region AND st.provider = t.provider AND st.trip_id = t.trip_id
        WHERE v.region = $1 AND v.provider = $2 AND v.route_id = $3
          AND v.direction_id = $4
          AND st.stop_id = $5
          AND c.start_date <= $6 AND c.end_date >= $6
          AND CASE EXTRACT(DOW FROM $6::date)::int
                WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
                WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
                WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
                WHEN 0 THEN c.sunday
              END = true
          AND EXISTS (SELECT 1 FROM stop_times nx WHERE nx.region = st.region AND nx.provider = st.provider
                      AND nx.trip_id = st.trip_id AND nx.stop_sequence > st.stop_sequence)
      ) d
      ORDER BY secs
    "#;
    let departures: Vec<ScheduleDeparture> = sqlx::query_as(q)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(route_id)
      .bind(direction)
      .bind(stop)
      .bind(date)
      .fetch_all(db)
      .await?;

    let mut hours: Vec<ScheduleHour> = Vec::new();
    for departure in departures {
      let (hour, late) = ((departure.secs / 3600 % 24) as u32, departure.secs >= 86_400);
      match hours.last_mut() {
        Some(h) if h.hour == hour && h.late == late => h.departures.push(departure),
        _ => hours.push(ScheduleHour { hour, late, departures: vec![departure] }),
      }
    }
    Ok(Self { day, date: date.format("%Y-%m-%d").to_string(), hours })
  }
}

impl LineCourse {
  pub async fn get(
    db: &crate::Db,
    scope: &Scope,
    line: &str,
    stop: Option<&str>,
    dates: &[NaiveDate],
  ) -> crate::Result<Vec<Self>> {
    let q = r#"
      WITH counted AS (
        SELECT v.*, r.route_long_name, COALESCE(r.company, lc.company) AS company,
               (SELECT count(*) FROM trips t
                WHERE t.region = v.region AND t.provider = v.provider AND t.variant_id = v.variant_id) AS trips,
               (SELECT GREATEST(count(*) FILTER (WHERE c.monday), count(*) FILTER (WHERE c.tuesday),
                                count(*) FILTER (WHERE c.wednesday), count(*) FILTER (WHERE c.thursday),
                                count(*) FILTER (WHERE c.friday))
                FROM trips t
                JOIN calendar c ON c.region = t.region AND c.provider = t.provider AND c.service_id = t.service_id
                WHERE t.region = v.region AND t.provider = v.provider AND t.variant_id = v.variant_id) AS workdays,
               (SELECT count(*) FROM variant_stops s
                WHERE s.region = v.region AND s.provider = v.provider AND s.variant_id = v.variant_id) AS stops,
               EXISTS (SELECT 1 FROM variant_stops s WHERE s.region = v.region AND s.provider = v.provider
                       AND s.variant_id = v.variant_id AND s.stop_id = $4) AS serves
        FROM routes r
        JOIN variants v ON v.region = r.region AND v.provider = r.provider AND v.route_id = r.route_id
        LEFT JOIN line_company lc ON lc.region = r.region AND lc.provider = r.provider AND lc.line = r.route_short_name
        WHERE r.region = $1 AND r.provider = $2 AND r.route_short_name = $3
      )
      SELECT provider || '-' || route_id AS route_id, route_long_name, company, direction_id, shape_id, destination,
             origin,
             sum(workdays)::int8 AS trips, max(stops)::int8 AS stops, bool_or(serves) AS serves,
             array_agg(provider || '-' || variant_id ORDER BY workdays DESC, trips DESC, stops DESC, variant_id) AS variants
      FROM counted
      GROUP BY provider, route_id, route_long_name, company, direction_id, shape_id, destination, origin
      ORDER BY sum(workdays) DESC, sum(trips) DESC, route_id, direction_id, shape_id, destination, origin
    "#;
    let rows = sqlx::query_as::<_, VariantRow>(q)
      .bind(scope.region.id())
      .bind(scope.provider)
      .bind(line)
      .bind(stop)
      .fetch_all(db);
    let (rows, departures) = tokio::join!(rows, Self::departures(db, scope, line, dates));
    let rows = rows?;
    if rows.is_empty() {
      return Err(crate::Error::NotFound(format!("no variants found for line {line}")));
    }
    let departures = departures?;
    let mut courses = Self::assemble(rows);
    for side in courses.iter_mut().flat_map(|c| c.outbound.iter_mut().chain(&mut c.inbound)) {
      side.days = side.timetable(&departures);
    }
    Ok(courses)
  }

  async fn departures(
    db: &crate::Db,
    scope: &Scope,
    line: &str,
    dates: &[NaiveDate],
  ) -> crate::Result<HashMap<String, Week>> {
    let q = r#"
      SELECT t.provider || '-' || t.variant_id AS variant, EXTRACT(EPOCH FROM t.starts)::int AS starts,
             bit_or(1 << (d.day - 1)::int) AS days
      FROM routes r
      JOIN variants v ON v.region = r.region AND v.provider = r.provider AND v.route_id = r.route_id
      JOIN trips t ON t.region = v.region AND t.provider = v.provider AND t.variant_id = v.variant_id
      JOIN calendar c ON c.region = t.region AND c.provider = t.provider AND c.service_id = t.service_id
      JOIN unnest($4::date[]) WITH ORDINALITY AS d(date, day) ON c.start_date <= d.date AND c.end_date >= d.date
        AND CASE EXTRACT(DOW FROM d.date)::int
              WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
              WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
              WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
              WHEN 0 THEN c.sunday
            END
      WHERE r.region = $1 AND r.provider = $2 AND r.route_short_name = $3 AND t.starts IS NOT NULL
      GROUP BY t.region, t.provider, t.trip_id
    "#;
    let rows: Vec<(String, i32, i32)> =
      sqlx::query_as(q).bind(scope.region.id()).bind(scope.provider).bind(line).bind(dates).fetch_all(db).await?;

    let mut variants: HashMap<String, Week> = HashMap::new();
    for (variant, starts, days) in rows {
      let week = variants.entry(variant).or_default();
      for (day, departures) in week.iter_mut().enumerate() {
        if days & (1 << day) != 0 {
          departures.push((DayTimetable::normalize(starts), true));
        }
      }
    }
    Ok(variants)
  }
}

//- cache
impl Route {
  fn search_key(q: &str) -> String {
    crate::cache::Cache::key(crate::cache::Cache::SHARED, &format!("routes:search:{}", q.to_lowercase()))
  }

  pub async fn load_search(state: &crate::Transit, q: &str) -> crate::Result<Vec<Self>> {
    let cache = &state.cache;
    cache.get_or_load(&Self::search_key(q), cache.until_sync(), Self::search(&state.db, q)).await
  }
}

impl DayType {
  pub(crate) async fn load_busiest_dates(cache: &crate::cache::Cache, db: &crate::Db) -> crate::Result<Vec<NaiveDate>> {
    let key = crate::cache::Cache::key(crate::cache::Cache::SHARED, "timetables:dates");
    cache.get_or_load(&key, cache.until_sync(), Self::busiest_dates(db)).await
  }
}

impl LineCourse {
  pub async fn load(state: &crate::Transit, scope: &Scope, line: &str, stop: Option<&str>) -> crate::Result<Vec<Self>> {
    let cache = &state.cache;
    let rest = format!("routes:courses:{}:{line}:{}", scope.provider, stop.unwrap_or(""));
    let key = crate::cache::Cache::key(scope.region.id(), &rest);
    let load = async {
      let dates = DayType::load_busiest_dates(cache, &state.db).await?;
      Self::get(&state.db, scope, line, stop, &dates).await
    };
    cache.get_or_load(&key, cache.until_sync(), load).await
  }
}

impl Variant {
  pub async fn load(state: &crate::Transit, scope: &Scope, variant_id: &str) -> crate::Result<Self> {
    let cache = &state.cache;
    let key = crate::cache::Cache::key(scope.region.id(), &format!("variants:{}:{variant_id}", scope.provider));
    cache.get_or_load(&key, cache.until_sync(), Self::get(&state.db, scope, variant_id)).await
  }

  pub async fn load_by_shape(state: &crate::Transit, scope: &Scope, shape_id: &str) -> crate::Result<Self> {
    let cache = &state.cache;
    let key = crate::cache::Cache::key(scope.region.id(), &format!("routes:shape_id:{}:{shape_id}", scope.provider));
    cache.get_or_load(&key, cache.until_sync(), Self::get_by_shape(&state.db, scope, shape_id)).await
  }
}

impl RouteTimes {
  /// Short TTL
  const TTL: u64 = 30;

  pub async fn load(
    state: &crate::Transit,
    scope: &Scope,
    variant_id: &str,
    stop: Option<&str>,
  ) -> crate::Result<Self> {
    let variant = Variant::load(state, scope, variant_id).await?;
    let rest = format!("variants:times:{}:{variant_id}:{}", scope.provider, stop.unwrap_or(""));
    let key = crate::cache::Cache::key(scope.region.id(), &rest);
    state.cache.get_or_load(&key, Self::TTL, Self::get(&state.db, scope, &variant, stop)).await
  }
}

impl RouteSchedule {
  /// Defaults to today, expires at midnight
  pub async fn load(
    state: &crate::Transit,
    scope: &Scope,
    route_id: &str,
    direction: i16,
    stop: &str,
    day: Option<DayType>,
  ) -> crate::Result<Self> {
    let now = chrono::Local::now();
    let today = now.date_naive();
    let day = day.unwrap_or(DayType::of(today));
    let date = day.next_date(today);

    let cache = &state.cache;
    let rest = format!("routes:schedule:{}:{route_id}:{direction}:{stop}:{date}", scope.provider);
    let key = crate::cache::Cache::key(scope.region.id(), &rest);
    let ttl = crate::cache::Cache::until_midnight().min(cache.until_sync());
    let mut schedule =
      cache.get_or_load(&key, ttl, Self::get(&state.db, scope, route_id, direction, stop, day, date)).await?;

    if date == today {
      let elapsed = now.num_seconds_from_midnight() as i32 - 60;
      let next = schedule.hours.iter_mut().flat_map(|h| h.departures.iter_mut()).find(|d| d.secs >= elapsed);
      if let Some(d) = next {
        d.next = true;
      }
    }
    Ok(schedule)
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn day_type_picks_today_or_the_next_one() {
    let tuesday = NaiveDate::from_ymd_opt(2026, 11, 3).unwrap();
    assert_eq!(DayType::Workday.next_date(tuesday), tuesday);
    assert_eq!(DayType::Saturday.next_date(tuesday), NaiveDate::from_ymd_opt(2026, 11, 7).unwrap());
    assert_eq!(DayType::Sunday.next_date(tuesday), NaiveDate::from_ymd_opt(2026, 11, 8).unwrap());
    let saturday = NaiveDate::from_ymd_opt(2026, 11, 7).unwrap();
    assert_eq!(DayType::Workday.next_date(saturday), NaiveDate::from_ymd_opt(2026, 11, 9).unwrap());
  }
}
