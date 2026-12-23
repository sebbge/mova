// https://api.montevideo.gub.uy/apidocs/publictransport#/gtfs
// https://gtfs.org/
use crate::Db;
use crate::entities::line::{Pattern, Variants};
use crate::entities::stop::SourceStops;
use crate::sdk::feed::{Feed, StopName};
use crate::sdk::geo::Point;
use crate::sdk::provider::Provider;

use super::times::Timing;

use gtfs_structures::{Gtfs, StopTime};
use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};

type Tx<'a> = sqlx::Transaction<'a, sqlx::Postgres>;

/// No FK on variants, trips, stop_times
#[derive(Default)]
struct Loaded<'g> {
  stops: HashSet<&'g str>,
  routes: HashSet<&'g str>,
  shapes: HashSet<&'g str>,
  services: HashSet<&'g str>,
  trips: HashMap<String, Option<i64>>,
}

pub(super) struct LocalGtfs;
impl LocalGtfs {
  pub async fn version(db: &Db, provider: &str) -> crate::Result<Option<String>> {
    let v = sqlx::query_scalar("SELECT version FROM gtfs_metadata WHERE provider = $1")
      .bind(provider)
      .fetch_optional(db)
      .await?;
    Ok(v)
  }

  pub fn first_day(gtfs: &Gtfs) -> crate::Result<Option<chrono::NaiveDate>> {
    let first = gtfs.calendar.values().map(|c| c.start_date).min();
    first.map(|d| naive_date(d.year(), d.month(), d.day())).transpose()
  }

  pub async fn replace_transaction(
    db: &Db,
    gtfs: &Gtfs,
    new_version: &str,
    handle: &Provider,
    priority: &[String],
    names: &dyn Feed,
    extras: &crate::sdk::feed::Static,
  ) -> crate::Result<()> {
    let (provider, authority) = (handle.id, handle.authority);
    let region = authority.id();
    let mut tx = db.begin().await?;
    let mut loaded = Loaded { trips: Self::fingerprints(&mut tx, provider).await?, ..Loaded::default() };
    Self::clear_provider(&mut tx, provider).await?;

    Self::insert_stops(&mut tx, gtfs, handle, priority, names, &mut loaded).await?;
    Self::insert_routes(&mut tx, gtfs, handle, names, &mut loaded).await?;
    Self::insert_shapes(&mut tx, gtfs, provider, region, &mut loaded).await?;
    Self::insert_calendar(&mut tx, gtfs, provider, region, &mut loaded).await?;

    let mut variants = Variants::default();
    Self::declare_variants(&extras.variants, names, &loaded, &mut variants);
    Self::insert_trips(&mut tx, gtfs, handle, names, extras.ends.as_ref(), &mut loaded, &mut variants).await?;
    variants.insert(tx.as_mut(), region, provider).await?;
    tracing::info!(variants = variants.count(), "[gtfs] variants");

    Self::analyze(&mut tx).await?;
    if !authority.is_national() {
      Self::resolve_route_areas(&mut tx, provider).await?;
    }

    if let Some(lines_by_stop) = &extras.lines_by_stop {
      Self::insert_stop_lines(&mut tx, lines_by_stop, provider, region).await?;
      Self::mark_zonal(&mut tx, provider, region).await?;
    }

    Self::end(tx, gtfs, new_version, provider).await?;
    crate::entities::stop::forget_shapes(region, provider);

    Ok(())
  }

  /// Stats for the rows of this transaction
  async fn analyze(tx: &mut Tx<'_>) -> crate::Result<()> {
    for table in
      ["stop_sources", "stops", "routes", "shapes", "calendar", "variants", "variant_stops", "trips", "stop_times"]
    {
      let analyze = format!("ANALYZE {table}");
      sqlx::query(sqlx::AssertSqlSafe(analyze)).execute(tx.as_mut()).await?;
    }
    Ok(())
  }

  /// This provider only
  async fn clear_provider(tx: &mut Tx<'_>, provider: &str) -> crate::Result<()> {
    for q in [
      "DELETE FROM stop_lines WHERE provider = $1",
      "DELETE FROM trips WHERE provider = $1",
      "DELETE FROM variant_stops WHERE provider = $1",
      "DELETE FROM variants WHERE provider = $1",
      "DELETE FROM shapes WHERE provider = $1",
      "DELETE FROM calendar WHERE provider = $1",
      "DELETE FROM routes WHERE provider = $1",
    ] {
      sqlx::query(q).bind(provider).execute(tx.as_mut()).await?;
    }
    Ok(())
  }

  async fn fingerprints(tx: &mut Tx<'_>, provider: &str) -> crate::Result<HashMap<String, Option<i64>>> {
    let q = r#"
    SELECT t.trip_id, CASE WHEN z.trip_id IS NULL THEN t.fingerprint END
    FROM trips t
    LEFT JOIN (SELECT DISTINCT region, trip_id FROM stop_times WHERE provider = $1 AND zonal) z
      ON z.region = t.region AND z.trip_id = t.trip_id
    WHERE t.provider = $1
    "#;
    Ok(sqlx::query_as(q).bind(provider).fetch_all(tx.as_mut()).await?.into_iter().collect())
  }

  fn fingerprint(timed: &[(&StopTime, Timing)]) -> i64 {
    let mut hasher = DefaultHasher::new();
    for (st, timing) in timed {
      (&st.stop.id, st.stop_sequence, timing).hash(&mut hasher);
    }
    hasher.finish().cast_signed()
  }

  /// Department with most of its stops
  async fn resolve_route_areas(tx: &mut Tx<'_>, provider: &str) -> crate::Result<()> {
    let q = r#"
      WITH passes AS MATERIALIZED (
        SELECT DISTINCT v.region, v.route_id, vs.stop_id
        FROM variants v
        JOIN variant_stops vs ON vs.region = v.region AND vs.provider = v.provider AND vs.variant_id = v.variant_id
        WHERE v.provider = $1
      )
      UPDATE routes r SET area = d.area
      FROM (
        SELECT DISTINCT ON (p.region, p.route_id) p.region, p.route_id, s.area
        FROM passes p
        JOIN stops s ON s.region = p.region AND s.stop_id = p.stop_id
        WHERE s.area IS NOT NULL
        GROUP BY p.region, p.route_id, s.area
        ORDER BY p.region, p.route_id, count(*) DESC, s.area
      ) d
      WHERE r.provider = $1 AND r.region = d.region AND r.route_id = d.route_id
      "#;
    let done = sqlx::query(q).bind(provider).execute(tx.as_mut()).await?;
    tracing::info!(rows = done.rows_affected(), "[gtfs] route areas resolved");
    Ok(())
  }

  async fn mark_zonal(tx: &mut Tx<'_>, provider: &str, region: &str) -> crate::Result<()> {
    let q = r#"
    UPDATE stops s SET zonal = TRUE
    WHERE s.region = $2 AND s.sources = ARRAY[$1::text]
      AND EXISTS (SELECT 1 FROM stop_times t
                  WHERE t.region = s.region AND t.provider = $1 AND t.stop_id = s.stop_id
                    AND NOT t.interpolated)
      AND NOT EXISTS (SELECT 1 FROM stop_lines l
                      WHERE l.region = s.region AND l.provider = $1 AND l.stop_id = s.stop_id)
    "#;
    let done = sqlx::query(q).bind(provider).bind(region).execute(tx.as_mut()).await?;
    tracing::info!(markers = done.rows_affected(), "[gtfs] zonal markers found");
    Ok(())
  }

  async fn insert_stop_lines(
    tx: &mut Tx<'_>,
    roster: &crate::sdk::feed::LinesByStop,
    provider: &str,
    region: &str,
  ) -> crate::Result<()> {
    let mut stop_ids: Vec<String> = Vec::new();
    let mut lines: Vec<String> = Vec::new();

    for (stop_id, stop_lines) in roster {
      for line in stop_lines {
        stop_ids.push(stop_id.clone());
        lines.push(line.clone());
      }
    }

    let q = r#"
      INSERT INTO stop_lines (region, provider, stop_id, line)
      SELECT $3, $4, t.stop_id, t.line
      FROM UNNEST($1::text[], $2::text[]) AS t(stop_id, line)
      WHERE EXISTS (SELECT 1 FROM stop_sources s
                    WHERE s.region = $3 AND s.stop_id = t.stop_id AND s.source = $4)
        AND EXISTS (SELECT 1 FROM routes r
                    WHERE r.region = $3 AND r.provider = $4 AND r.route_short_name = t.line)
      ON CONFLICT DO NOTHING
      "#;
    let done = sqlx::query(q).bind(&stop_ids).bind(&lines).bind(region).bind(provider).execute(tx.as_mut()).await?;

    tracing::info!(pairs = done.rows_affected(), received = stop_ids.len(), "[gtfs] stop-line roster");
    Ok(())
  }

  async fn insert_stops<'g>(
    tx: &mut Tx<'_>,
    gtfs: &'g Gtfs,
    handle: &Provider,
    priority: &[String],
    names: &dyn Feed,
    loaded: &mut Loaded<'g>,
  ) -> crate::Result<()> {
    tracing::info!("[gtfs] syncing {} stops", gtfs.stops.len());

    let mut stops = SourceStops::default();
    for (id, stop) in &gtfs.stops {
      let at = match (stop.longitude, stop.latitude) {
        (Some(lng), Some(lat)) if lng != 0.0 && lat != 0.0 => Point { lat, lng },
        _ => {
          tracing::warn!(stop_id = %id, "[gtfs] stop has missing or zero coordinates, skipping");
          continue;
        }
      };

      loaded.stops.insert(id);
      let (name, platform) = match stop.name.as_deref().map(|n| names.stop(n)) {
        Some(StopName { name, platform }) => (name, platform),
        None => ("Parada de bus".to_string(), None),
      };
      stops.push(id.clone(), name, at, platform);
    }

    stops.replace(tx.as_mut(), handle.authority, handle.id, priority).await
  }

  async fn insert_routes<'g>(
    tx: &mut Tx<'_>,
    gtfs: &'g Gtfs,
    handle: &Provider,
    names: &dyn Feed,
    loaded: &mut Loaded<'g>,
  ) -> crate::Result<()> {
    let len = gtfs.routes.len();
    tracing::info!("[gtfs] syncing {} routes", len);

    let mut route_ids: Vec<String> = Vec::with_capacity(len);
    let mut short_names: Vec<String> = Vec::with_capacity(len);
    let mut long_names: Vec<Option<String>> = Vec::with_capacity(len);
    let mut agency_ids: Vec<Option<String>> = Vec::with_capacity(len);
    let mut companies: Vec<Option<String>> = Vec::with_capacity(len);

    for (id, route) in &gtfs.routes {
      let short_name = match &route.short_name {
        Some(s) if !s.is_empty() => names.line(s),
        _ => {
          tracing::warn!(route_id = %id, "[gtfs] route is missing short_name, skipping");
          continue;
        }
      };

      loaded.routes.insert(id);
      route_ids.push(id.clone());
      companies.push(Self::agency(gtfs, route).and_then(|agency| names.company(&agency.name)));
      short_names.push(short_name);
      long_names.push(route.long_name.as_deref().filter(|s| !s.is_empty()).map(|n| names.route(n)));
      agency_ids.push(route.agency_id.clone());
    }

    let q = r#"
      INSERT INTO routes (region, provider, route_id, route_short_name, route_long_name, agency_id, company, service)
      SELECT $6, $7, t.route_id, t.short_name, t.long_name, t.agency_id, t.company, $8
      FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[])
        AS t(route_id, short_name, long_name, agency_id, company)
      "#;
    sqlx::query(q)
      .bind(&route_ids)
      .bind(&short_names)
      .bind(&long_names)
      .bind(&agency_ids)
      .bind(&companies)
      .bind(handle.authority.id())
      .bind(handle.id)
      .bind(handle.profile.service.id())
      .execute(tx.as_mut())
      .await?;
    Ok(())
  }

  fn agency<'g>(gtfs: &'g Gtfs, route: &gtfs_structures::Route) -> Option<&'g gtfs_structures::Agency> {
    match &route.agency_id {
      Some(id) => gtfs.agencies.iter().find(|a| a.id.as_ref() == Some(id)),
      None => gtfs.agencies.first().filter(|_| gtfs.agencies.len() == 1),
    }
  }

  async fn insert_shapes<'g>(
    tx: &mut Tx<'_>,
    gtfs: &'g Gtfs,
    provider: &str,
    region: &str,
    loaded: &mut Loaded<'g>,
  ) -> crate::Result<()> {
    let len = gtfs.shapes.len();
    tracing::info!("[gtfs] syncing {} shapes", len);

    let mut shape_ids: Vec<String> = Vec::with_capacity(len);
    let mut wkts: Vec<String> = Vec::with_capacity(len);

    for (shape_id, points) in &gtfs.shapes {
      if points.is_empty() {
        tracing::warn!(shape_id = %shape_id, "[gtfs] shape has no points, skipping");
        continue;
      }

      let mut sorted = points.clone();
      sorted.sort_unstable_by_key(|p| p.sequence);

      let valid: Vec<_> = sorted.iter().filter(|p| p.longitude != 0.0 && p.latitude != 0.0).collect();

      if valid.len() < 2 {
        tracing::warn!(shape_id = %shape_id, total = points.len(), "[gtfs] shape has fewer than 2 valid points, skipping");
        continue;
      }

      let coords = valid.iter().map(|p| format!("{} {}", p.longitude, p.latitude)).collect::<Vec<_>>().join(",");
      loaded.shapes.insert(shape_id);
      shape_ids.push(shape_id.clone());
      wkts.push(format!("LINESTRING({coords})"));
    }

    let q = r#"
      INSERT INTO shapes (region, provider, shape_id, geom)
      SELECT $3, $4, t.shape_id, ST_GeomFromText(t.wkt, 4326)
      FROM UNNEST($1::text[], $2::text[]) AS t(shape_id, wkt)
      "#;
    sqlx::query(q).bind(&shape_ids).bind(&wkts).bind(region).bind(provider).execute(tx.as_mut()).await?;
    Ok(())
  }

  async fn insert_calendar<'g>(
    tx: &mut Tx<'_>,
    gtfs: &'g Gtfs,
    provider: &str,
    region: &str,
    loaded: &mut Loaded<'g>,
  ) -> crate::Result<()> {
    use chrono::NaiveDate;

    let len = gtfs.calendar.len();
    tracing::info!("[gtfs] syncing {} calendars", len);

    let mut service_ids: Vec<String> = Vec::with_capacity(len);
    let mut mondays: Vec<bool> = Vec::with_capacity(len);
    let mut tuesdays: Vec<bool> = Vec::with_capacity(len);
    let mut wednesdays: Vec<bool> = Vec::with_capacity(len);
    let mut thursdays: Vec<bool> = Vec::with_capacity(len);
    let mut fridays: Vec<bool> = Vec::with_capacity(len);
    let mut saturdays: Vec<bool> = Vec::with_capacity(len);
    let mut sundays: Vec<bool> = Vec::with_capacity(len);
    let mut start_dates: Vec<NaiveDate> = Vec::with_capacity(len);
    let mut end_dates: Vec<NaiveDate> = Vec::with_capacity(len);

    for (id, cal) in &gtfs.calendar {
      if cal.end_date < cal.start_date {
        tracing::warn!(service_id = %id, start = %cal.start_date, end = %cal.end_date, "[gtfs] calendar entry has end_date before start_date, skipping");
        continue;
      }

      loaded.services.insert(id);
      service_ids.push(id.clone());
      mondays.push(cal.monday);
      tuesdays.push(cal.tuesday);
      wednesdays.push(cal.wednesday);
      thursdays.push(cal.thursday);
      fridays.push(cal.friday);
      saturdays.push(cal.saturday);
      sundays.push(cal.sunday);
      let (start, end) = (cal.start_date, cal.end_date);
      start_dates.push(naive_date(start.year(), start.month(), start.day())?);
      end_dates.push(naive_date(end.year(), end.month(), end.day())?);
    }

    let q = r#"
      INSERT INTO calendar (region, provider, service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date)
      SELECT $11, $12, t.service_id, t.mon, t.tue, t.wed, t.thu, t.fri, t.sat, t.sun, t.start_date,
             CASE WHEN t.end_date > max(t.end_date) OVER () - 7 THEN 'infinity' ELSE t.end_date END
      FROM UNNEST($1::text[], $2::bool[], $3::bool[], $4::bool[], $5::bool[], $6::bool[], $7::bool[], $8::bool[], $9::date[], $10::date[])
      AS t(service_id, mon, tue, wed, thu, fri, sat, sun, start_date, end_date)
      "#;
    sqlx::query(q)
      .bind(&service_ids)
      .bind(&mondays)
      .bind(&tuesdays)
      .bind(&wednesdays)
      .bind(&thursdays)
      .bind(&fridays)
      .bind(&saturdays)
      .bind(&sundays)
      .bind(&start_dates)
      .bind(&end_dates)
      .bind(region)
      .bind(provider)
      .execute(tx.as_mut())
      .await?;
    Ok(())
  }

  fn declare_variants(
    declared: &[crate::sdk::feed::Variant],
    names: &dyn Feed,
    loaded: &Loaded<'_>,
    variants: &mut Variants,
  ) {
    let (mut dropped, mut missing) = (0usize, 0usize);
    for v in declared {
      let stops: Vec<(&str, i32)> =
        v.stops.iter().filter(|s| loaded.stops.contains(s.as_str())).zip(1..).map(|(s, i)| (s.as_str(), i)).collect();
      missing += v.stops.len() - stops.len();
      if !loaded.routes.contains(v.route.as_str()) || stops.len() < 2 {
        dropped += 1;
        continue;
      }
      let destination = names.place(&v.destination);
      let origin = v.origin.as_deref().map(|o| names.place(o));
      let pattern = Pattern {
        route: &v.route,
        direction: i16::from(v.direction),
        shape: v.shape.as_deref().filter(|s| loaded.shapes.contains(s)),
        destination: Some(&destination),
        origin: origin.as_deref(),
        stops: &stops,
      };
      variants.declare(&v.id, &pattern);
    }
    if dropped > 0 || missing > 0 {
      tracing::warn!(dropped, missing, "[gtfs] declared variants with unloaded routes or stops");
    }
  }

  async fn insert_trips<'g>(
    tx: &mut Tx<'_>,
    gtfs: &'g Gtfs,
    handle: &Provider,
    names: &dyn Feed,
    shape_ends: Option<&crate::sdk::feed::EndsByShape>,
    loaded: &mut Loaded<'g>,
    variants: &mut Variants,
  ) -> crate::Result<()> {
    tracing::info!("[gtfs] syncing trips");

    const CHUNK: usize = 500;
    let (provider, region) = (handle.id, handle.authority.id());
    let mut trips_vec: Vec<(&String, &gtfs_structures::Trip)> = gtfs.trips.iter().collect();
    trips_vec.sort_unstable_by_key(|&(id, _)| id);
    let (mut orphans, mut unshaped, mut unusable) = (0usize, 0usize, 0usize);
    let (mut stop_orphans, mut interpolated) = (0usize, 0usize);
    let (mut kept, mut written) = (0usize, 0usize);

    for chunk in trips_vec.chunks(CHUNK) {
      let mut trip_ids: Vec<String> = Vec::with_capacity(chunk.len());
      let mut variant_ids: Vec<String> = Vec::with_capacity(chunk.len());
      let mut service_ids: Vec<String> = Vec::with_capacity(chunk.len());
      let mut starts: Vec<Option<i32>> = Vec::with_capacity(chunk.len());
      let mut ends: Vec<Option<i32>> = Vec::with_capacity(chunk.len());
      let mut fingerprints: Vec<i64> = Vec::with_capacity(chunk.len());

      let mut stale: Vec<&str> = Vec::new();
      let mut st_trips: Vec<String> = Vec::new();
      let mut st_stops: Vec<String> = Vec::new();
      let mut sequences: Vec<i32> = Vec::new();
      let mut arrivals: Vec<Option<i32>> = Vec::new();
      let mut departures: Vec<Option<i32>> = Vec::new();
      let mut estimated: Vec<bool> = Vec::new();

      for (trip_id, trip) in chunk {
        if trip.route_id.is_empty() {
          tracing::warn!(trip_id = %trip_id, "[gtfs] trip has empty route_id, skipping");
          continue;
        }
        if trip.service_id.is_empty() {
          tracing::warn!(trip_id = %trip_id, "[gtfs] trip has empty service_id, skipping");
          continue;
        }

        if !loaded.routes.contains(trip.route_id.as_str()) || !loaded.services.contains(trip.service_id.as_str()) {
          orphans += 1;
          continue;
        }

        let timings = super::times::fill(&trip.stop_times);
        let mut timed = Vec::with_capacity(trip.stop_times.len());
        for (st, timing) in trip.stop_times.iter().zip(timings) {
          if !loaded.stops.contains(st.stop.id.as_str()) {
            stop_orphans += 1;
            continue;
          }
          if let Some(timing) = timing {
            timed.push((st, timing));
          }
        }
        // never a representative with under two stops
        if timed.len() < 2 {
          unusable += 1;
          continue;
        }

        let shape_id = trip.shape_id.as_deref().filter(|id| !id.is_empty());
        let shape_id = match shape_id {
          Some(id) if !loaded.shapes.contains(id) => {
            unshaped += 1;
            None
          }
          id => id,
        };
        let named = shape_id.and_then(|s| shape_ends?.get(s));
        let destination = named.map(|e| &e.destination).or(trip.trip_headsign.as_ref()).map(|n| names.place(n));
        let origin = named.and_then(|e| e.origin.as_deref()).map(|n| names.place(n));
        let stops: Vec<(&str, i32)> =
          timed.iter().map(|(st, _)| (st.stop.id.as_str(), st.stop_sequence as i32)).collect();
        let pattern = Pattern {
          route: &trip.route_id,
          direction: match trip.direction_id {
            Some(gtfs_structures::DirectionType::Inbound) => 1,
            _ => 0,
          },
          shape: shape_id,
          destination: destination.as_deref(),
          origin: origin.as_deref(),
          stops: &stops,
        };

        trip_ids.push(trip_id.to_string());
        variant_ids.push(variants.of_trip(&pattern).to_owned());
        service_ids.push(trip.service_id.clone());
        let times = trip.stop_times.iter();
        starts.push(times.clone().filter_map(|st| st.departure_time.or(st.arrival_time)).min().map(|t| t as i32));
        ends.push(times.filter_map(|st| st.arrival_time.or(st.departure_time)).max().map(|t| t as i32));

        let fingerprint = Self::fingerprint(&timed);
        fingerprints.push(fingerprint);
        interpolated += timed.iter().filter(|(_, timing)| timing.interpolated).count();
        match loaded.trips.remove(trip_id.as_str()) {
          Some(Some(known)) if known == fingerprint => {
            kept += 1;
            continue;
          }
          Some(_) => stale.push(trip_id),
          None => {}
        }

        written += 1;
        for (st, timing) in timed {
          st_trips.push(trip_id.to_string());
          st_stops.push(st.stop.id.clone());
          sequences.push(st.stop_sequence as i32);
          arrivals.push(timing.arrival.map(|t| t as i32));
          departures.push(timing.departure.map(|t| t as i32));
          estimated.push(timing.interpolated);
        }
      }

      let q = r#"
        INSERT INTO trips(region, provider, trip_id, variant_id, service_id, starts, ends, fingerprint)
        SELECT $6, $7, t.trip_id, t.variant_id, t.service_id,
          CASE WHEN t.starts IS NOT NULL THEN make_interval(secs => t.starts::float8) END,
          CASE WHEN t.ends IS NOT NULL THEN make_interval(secs => t.ends::float8) END,
          t.fingerprint
        FROM UNNEST($1::text[], $2::text[], $3::text[], $4::int4[], $5::int4[], $8::int8[])
          AS t(trip_id, variant_id, service_id, starts, ends, fingerprint)
        ON CONFLICT (region, provider, trip_id) DO NOTHING
        "#;
      sqlx::query(q)
        .bind(&trip_ids)
        .bind(&variant_ids)
        .bind(&service_ids)
        .bind(&starts)
        .bind(&ends)
        .bind(region)
        .bind(provider)
        .bind(&fingerprints)
        .execute(tx.as_mut())
        .await?;

      if st_trips.is_empty() {
        continue;
      }
      Self::clear_times(tx, region, provider, &stale).await?;

      let q = r#"
        INSERT INTO stop_times(region, provider, trip_id, stop_id, stop_sequence, arrival_time, departure_time, interpolated)
        SELECT $6, $7, t.trip_id, t.stop_id, t.stop_sequence,
          CASE WHEN t.arr IS NOT NULL THEN make_interval(secs => t.arr::float8) END,
          CASE WHEN t.dep IS NOT NULL THEN make_interval(secs => t.dep::float8) END,
          t.interpolated
        FROM UNNEST($1::text[], $2::text[], $3::int4[], $4::int4[], $5::int4[], $8::bool[])
          AS t(trip_id, stop_id, stop_sequence, arr, dep, interpolated)
        ON CONFLICT (region, provider, trip_id, stop_sequence) DO NOTHING
        "#;
      sqlx::query(q)
        .bind(&st_trips)
        .bind(&st_stops)
        .bind(&sequences)
        .bind(&arrivals)
        .bind(&departures)
        .bind(region)
        .bind(provider)
        .bind(&estimated)
        .execute(tx.as_mut())
        .await?;
    }

    let gone: Vec<&str> = loaded.trips.keys().map(String::as_str).collect();
    Self::clear_times(tx, region, provider, &gone).await?;
    tracing::info!(kept, written, gone = gone.len(), "[gtfs] trips");

    if orphans > 0 || unshaped > 0 {
      tracing::warn!(orphans, unshaped, "[gtfs] trips referencing unloaded routes, services or shapes");
    }
    if unusable > 0 {
      tracing::warn!(unusable, "[gtfs] trips with fewer than two stop times left out");
    }
    if stop_orphans > 0 {
      tracing::warn!(orphans = stop_orphans, "[gtfs] stop times referencing unloaded stops");
    }
    if interpolated > 0 {
      tracing::info!(interpolated, "[gtfs] stop times without a time interpolated between timepoints");
    }
    Ok(())
  }

  async fn clear_times(tx: &mut Tx<'_>, region: &str, provider: &str, trips: &[&str]) -> crate::Result<()> {
    if trips.is_empty() {
      return Ok(());
    }
    let q = "DELETE FROM stop_times WHERE region = $1 AND provider = $2 AND trip_id = ANY($3)";
    sqlx::query(q).bind(region).bind(provider).bind(trips).execute(tx.as_mut()).await?;
    Ok(())
  }

  async fn end(mut tx: Tx<'_>, gtfs: &Gtfs, version: &str, provider: &str) -> crate::Result<()> {
    let q = r#"
    INSERT INTO gtfs_metadata (provider, version, synced_at) VALUES ($2, $1, NOW())
    ON CONFLICT (provider) DO UPDATE SET version = EXCLUDED.version, synced_at = EXCLUDED.synced_at
    "#;
    sqlx::query(q).bind(version).bind(provider).execute(tx.as_mut()).await?;

    tx.commit().await?;

    let n_stops = gtfs.stops.len();
    let n_routes = gtfs.routes.len();
    let n_shapes = gtfs.shapes.len();
    let n_trips = gtfs.trips.len();
    let n_stop_times: usize = gtfs.trips.values().map(|t| t.stop_times.len()).sum();
    tracing::info!(v = version, n_stops, n_routes, n_shapes, n_trips, n_stop_times, "[gtfs] sync complete");

    Ok(())
  }
}

fn naive_date(year: i16, month: i8, day: i8) -> crate::Result<chrono::NaiveDate> {
  chrono::NaiveDate::from_ymd_opt(year as i32, month as u32, day as u32)
    .ok_or_else(|| crate::Error::External(format!("invalid date in calendar.txt: {year}-{month}-{day}")))
}
