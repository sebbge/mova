use super::super::stop::StopKey;
use super::{DayStop, DayStopTime, DayTrip, ServiceDay};
use crate::sdk::{Ref, geo::Point, provider::Service};

use chrono::{Days, NaiveDate};
use futures_util::TryStreamExt;
use std::collections::HashMap;

macro_rules! with_index {
  ($select:literal) => {
    concat!(
      r#"WITH
  trip AS (
    SELECT (row_number() OVER (ORDER BY region, provider, trip_id) - 1)::int AS idx, *
    FROM trips
  ),
  node AS (
    SELECT (row_number() OVER (ORDER BY region, stop_id) - 1)::int AS idx, region, stop_id
    FROM stops
    WHERE NOT zonal
  )"#,
      $select
    )
  };
}

type Runs = [Option<usize>; ServiceDay::SHIFTS.len()];

impl ServiceDay {
  /// days
  const SHIFTS: [i32; 3] = [-1, 0, 1];
  const EARLY: i32 = 6 * 3600;
  const DAY: i32 = 24 * 3600;

  pub async fn load(transit: &crate::Transit, date: NaiveDate) -> crate::Result<Self> {
    let mut tx = transit.tasks_db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY").execute(&mut *tx).await?;

    let stops = Self::stops(&mut tx).await?;
    let (mut trips, runs) = Self::trips(&mut tx, date).await?;
    Self::stop_times(&mut tx, &runs, &mut trips).await?;
    tx.commit().await?;

    trips.retain(|t| t.stop_times.len() >= 2);
    Ok(Self { date, stops, trips })
  }

  async fn stops(tx: &mut sqlx::PgConnection) -> crate::Result<Vec<DayStop>> {
    #[derive(sqlx::FromRow)]
    struct Row {
      #[sqlx(flatten)]
      id: StopKey,
      stop_name: String,
      lat: f64,
      lng: f64,
      cluster: String,
    }

    let q = with_index!(
      r#"
      SELECT s.region, s.stop_id, s.stop_name, ST_Y(s.geom::geometry) AS lat, ST_X(s.geom::geometry) AS lng,
             COALESCE(s.cluster, s.stop_id) AS cluster
      FROM node n
      JOIN stops s ON s.region = n.region AND s.stop_id = n.stop_id
      ORDER BY n.idx"#
    );
    let rows: Vec<Row> = sqlx::query_as(q).fetch_all(&mut *tx).await?;
    Ok(
      rows
        .into_iter()
        .map(|r| DayStop {
          cluster: StopKey::new(r.id.region, r.cluster),
          id: r.id,
          name: r.stop_name,
          location: Point { lat: r.lat, lng: r.lng },
        })
        .collect(),
    )
  }

  async fn trips(tx: &mut sqlx::PgConnection, date: NaiveDate) -> crate::Result<(Vec<DayTrip>, Vec<Runs>)> {
    let dates = [date - Days::new(1), date, date + Days::new(1)];
    let q = r#"
    SELECT c.region, c.provider, c.service_id, bit_or(1 << (d.i - 1)::int)
    FROM calendar c
    JOIN unnest($1::date[]) WITH ORDINALITY AS d(date, i) ON c.start_date <= d.date AND c.end_date >= d.date
      AND CASE EXTRACT(DOW FROM d.date)::int
            WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
            WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
            WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
            WHEN 0 THEN c.sunday
          END
    GROUP BY 1, 2, 3
    "#;
    let services: Vec<(String, String, String, i32)> =
      sqlx::query_as(q).bind(dates.as_slice()).fetch_all(&mut *tx).await?;
    let services: HashMap<_, _> = services.into_iter().map(|(r, p, s, shifts)| ((r, p, s), shifts)).collect();

    #[derive(sqlx::FromRow)]
    struct Row {
      region: String,
      provider: String,
      service_id: String,
      variant_id: Option<String>,
      starts: Option<i32>,
      ends: Option<i32>,
      line: String,
      company: Option<String>,
      #[sqlx(json)]
      service: Service,
      destination: Option<String>,
    }

    let q = with_index!(
      r#"
      SELECT t.region, t.provider, t.service_id, v.variant_id,
             EXTRACT(EPOCH FROM t.starts)::int AS starts, EXTRACT(EPOCH FROM t.ends)::int AS ends,
             COALESCE(r.route_short_name, '') AS line, COALESCE(r.company, lc.company) AS company,
             to_jsonb(COALESCE(r.service, 'neutral')) AS service, v.destination
      FROM trip t
      LEFT JOIN variants v ON v.region = t.region AND v.provider = t.provider AND v.variant_id = t.variant_id
      LEFT JOIN routes r ON r.region = v.region AND r.provider = v.provider AND r.route_id = v.route_id
      LEFT JOIN line_company lc ON lc.region = r.region AND lc.provider = r.provider AND lc.line = r.route_short_name
      ORDER BY t.idx"#
    );
    let (mut trips, mut runs) = (Vec::new(), Vec::new());
    let mut rows = sqlx::query_as::<_, Row>(q).fetch(&mut *tx);
    while let Some(row) = rows.try_next().await? {
      let shifts = services.get(&(row.region, row.provider.clone(), row.service_id)).copied().unwrap_or_default();
      let mut run = Runs::default();
      if let Some(variant_id) = row.variant_id {
        for (i, &shift) in Self::SHIFTS.iter().enumerate() {
          let reaches = match shift {
            -1 => row.ends.is_some_and(|ends| ends > Self::DAY),
            1 => row.starts.is_some_and(|starts| starts < Self::EARLY),
            _ => true,
          };
          if shifts & (1 << i) == 0 || !reaches {
            continue;
          }
          run[i] = Some(trips.len());
          trips.push(DayTrip {
            variant: Ref::new(row.provider.clone(), variant_id.clone()),
            line: row.line.clone(),
            company: row.company.clone(),
            service: row.service,
            headsign: row.destination.clone(),
            stop_times: Vec::new(),
          });
        }
      }
      runs.push(run);
    }
    Ok((trips, runs))
  }

  async fn stop_times(tx: &mut sqlx::PgConnection, runs: &[Runs], trips: &mut [DayTrip]) -> crate::Result<()> {
    let q = with_index!(
      r#"
      SELECT t.idx, n.idx, st.stop_sequence,
             EXTRACT(EPOCH FROM st.arrival_time)::int, EXTRACT(EPOCH FROM st.departure_time)::int, st.interpolated
      FROM stop_times st
      JOIN trip t ON t.region = st.region AND t.provider = st.provider AND t.trip_id = st.trip_id
      JOIN node n ON n.region = st.region AND n.stop_id = st.stop_id
      WHERE ($1::bool[])[t.idx + 1]"#
    );
    let running: Vec<bool> = runs.iter().map(|run| run.iter().any(Option::is_some)).collect();

    let mut sequenced: Vec<Vec<(i32, DayStopTime)>> = vec![Vec::new(); trips.len()];
    let mut rows = sqlx::query_as::<_, (i32, i32, i32, i32, i32, bool)>(q).bind(&running).fetch(&mut *tx);
    while let Some((trip, stop, sequence, arrival, departure, interpolated)) = rows.try_next().await? {
      let (Some(run), Ok(stop)) = (usize::try_from(trip).ok().and_then(|i| runs.get(i)), u32::try_from(stop)) else {
        continue;
      };
      for (shift, at) in Self::SHIFTS.iter().zip(run) {
        let Some(times) = at.and_then(|i| sequenced.get_mut(i)) else {
          continue;
        };
        let (arrival, departure) = (arrival + shift * Self::DAY, departure + shift * Self::DAY);
        times.push((sequence, DayStopTime { stop, arrival, departure, interpolated }));
      }
    }

    for (trip, mut times) in trips.iter_mut().zip(sequenced) {
      times.sort_unstable_by_key(|(sequence, _)| *sequence);
      trip.stop_times = times.into_iter().map(|(_, time)| time).collect();
    }
    Ok(())
  }
}
