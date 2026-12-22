use super::{Line, LineTimetable, StopTimetable};
use crate::cache::{Cache, Effort, Encoding, Packed};
use crate::entities::line::{DayTimetable, DayType, Week};
use crate::entities::stop::StopKey;

use chrono::NaiveDate;
use futures_util::TryStreamExt;
use futures_util::future::join_all;
use std::collections::HashMap;
use std::sync::{PoisonError, RwLock};

macro_rules! with_index {
  ($select:literal) => {
    concat!(
      r#"WITH
  trip AS (
    SELECT (row_number() OVER (ORDER BY region, provider, trip_id) - 1)::int AS idx, *
    FROM trips
  ),
  node AS (
    SELECT (row_number() OVER (ORDER BY region, stop_id) - 1)::int AS idx, region, stop_id,
           COALESCE(area, region) AS area
    FROM stops
  )"#,
      $select
    )
  };
}

/// days: bits of DayType::ALL
struct Trip {
  line: usize,
  days: u8,
  starts: Option<i32>,
}

struct Calls {
  line: usize,
  days: Week,
}

//- sql
impl StopTimetable {
  async fn get(db: &crate::Db, dates: &[NaiveDate]) -> crate::Result<HashMap<String, Vec<Self>>> {
    let mut tx = db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY").execute(&mut *tx).await?;
    let (lines, trips) = Self::trips(&mut tx, dates).await?;
    let stops = Self::stops(&mut tx).await?;
    let calls = Self::calls(&mut tx, &trips, stops.len()).await?;
    tx.commit().await?;

    tokio::task::spawn_blocking(move || Self::assemble(&lines, stops, calls))
      .await
      .map_err(|e| crate::Error::External(format!("timetables panicked: {e}")))
  }

  async fn trips(tx: &mut sqlx::PgConnection, dates: &[NaiveDate]) -> crate::Result<(Vec<Line>, Vec<Option<Trip>>)> {
    let q = r#"
    SELECT c.region, c.provider, c.service_id, bit_or(1 << (d.day - 1)::int)
    FROM calendar c
    JOIN unnest($1::date[]) WITH ORDINALITY AS d(date, day) ON c.start_date <= d.date AND c.end_date >= d.date
      AND CASE EXTRACT(DOW FROM d.date)::int
            WHEN 1 THEN c.monday    WHEN 2 THEN c.tuesday
            WHEN 3 THEN c.wednesday WHEN 4 THEN c.thursday
            WHEN 5 THEN c.friday    WHEN 6 THEN c.saturday
            WHEN 0 THEN c.sunday
          END
    GROUP BY 1, 2, 3
    "#;
    let services: Vec<(String, String, String, i32)> = sqlx::query_as(q).bind(dates).fetch_all(&mut *tx).await?;
    let services: HashMap<_, _> = services.into_iter().map(|(r, p, s, days)| ((r, p, s), days as u8)).collect();

    #[derive(sqlx::FromRow)]
    struct Row {
      region: String,
      provider: String,
      service_id: String,
      line: Option<String>,
      destination: Option<String>,
      starts: Option<i32>,
    }

    let q = with_index!(
      r#"
      SELECT t.region, t.provider, t.service_id, r.route_short_name AS line, v.destination,
             EXTRACT(EPOCH FROM t.starts)::int AS starts
      FROM trip t
      LEFT JOIN variants v ON v.region = t.region AND v.provider = t.provider AND v.variant_id = t.variant_id
      LEFT JOIN routes r ON r.region = v.region AND r.provider = v.provider AND r.route_id = v.route_id
      ORDER BY t.idx"#
    );
    let (mut lines, mut known, mut trips) = (Vec::new(), HashMap::new(), Vec::new());
    let mut rows = sqlx::query_as::<_, Row>(q).fetch(&mut *tx);
    while let Some(row) = rows.try_next().await? {
      let days = services.get(&(row.region, row.provider.clone(), row.service_id)).copied().unwrap_or_default();
      let (Some(line), true) = (row.line, days != 0) else {
        trips.push(None);
        continue;
      };
      let line = Line { provider: row.provider, line, destination: row.destination };
      let line = *known.entry(line.clone()).or_insert_with(|| {
        lines.push(line);
        lines.len() - 1
      });
      trips.push(Some(Trip { line, days, starts: row.starts }));
    }
    Ok((lines, trips))
  }

  async fn stops(tx: &mut sqlx::PgConnection) -> crate::Result<Vec<(StopKey, String)>> {
    #[derive(sqlx::FromRow)]
    struct Row {
      #[sqlx(flatten)]
      id: StopKey,
      area: String,
    }

    let q = with_index!(
      r#"
      SELECT region, stop_id, area
      FROM node
      ORDER BY idx"#
    );
    let rows: Vec<Row> = sqlx::query_as(q).fetch_all(&mut *tx).await?;
    Ok(rows.into_iter().map(|r| (r.id, r.area)).collect())
  }

  async fn calls(tx: &mut sqlx::PgConnection, trips: &[Option<Trip>], stops: usize) -> crate::Result<Vec<Vec<Calls>>> {
    let q = with_index!(
      r#"
      SELECT t.idx AS trip, n.idx AS stop, EXTRACT(EPOCH FROM st.departure_time)::int AS departure
      FROM stop_times st
      JOIN trip t ON t.region = st.region AND t.provider = st.provider AND t.trip_id = st.trip_id
      JOIN node n ON n.region = st.region AND n.stop_id = st.stop_id
      WHERE st.departure_time < t.ends"#
    );

    let mut calls: Vec<Vec<Calls>> = std::iter::repeat_with(Vec::new).take(stops).collect();
    let mut rows = sqlx::query_as::<_, (i32, i32, i32)>(q).fetch(&mut *tx);
    while let Some((trip, stop, departure)) = rows.try_next().await? {
      let trip = usize::try_from(trip).ok().and_then(|i| trips.get(i)).and_then(Option::as_ref);
      let stop = usize::try_from(stop).ok().and_then(|i| calls.get_mut(i));
      let (Some(trip), Some(stop)) = (trip, stop) else {
        continue;
      };

      let at = match stop.iter().position(|c| c.line == trip.line) {
        Some(at) => at,
        None => {
          stop.push(Calls { line: trip.line, days: Default::default() });
          stop.len() - 1
        }
      };
      let departure = (DayTimetable::normalize(departure), trip.starts.is_some_and(|s| departure <= s));
      for (day, departures) in stop[at].days.iter_mut().enumerate() {
        if trip.days & (1 << day) != 0 {
          departures.push(departure);
        }
      }
    }
    Ok(calls)
  }

  fn assemble(lines: &[Line], stops: Vec<(StopKey, String)>, calls: Vec<Vec<Calls>>) -> HashMap<String, Vec<Self>> {
    let mut areas: HashMap<String, Vec<Self>> = HashMap::new();
    for ((id, area), mut calls) in stops.into_iter().zip(calls) {
      if calls.is_empty() {
        continue;
      }
      calls.sort_unstable_by(|a, b| lines[a.line].cmp(&lines[b.line]));
      let timetables = calls.into_iter().map(|c| LineTimetable::new(lines[c.line].clone(), c.days)).collect();
      areas.entry(area).or_default().push(Self { id, lines: timetables });
    }
    areas
  }
}

//- cache
#[derive(Default)]
pub struct Timetables(RwLock<Option<HashMap<String, Packed>>>);

impl Timetables {
  fn ready(&self) -> bool {
    self.0.read().unwrap_or_else(PoisonError::into_inner).is_some()
  }

  fn body(&self, area: &str, enc: Encoding) -> Option<Vec<u8>> {
    let areas = self.0.read().unwrap_or_else(PoisonError::into_inner);
    areas.as_ref()?.get(area).map(|packed| packed.body(enc).to_vec())
  }

  fn replace(&self, areas: HashMap<String, Packed>) {
    *self.0.write().unwrap_or_else(PoisonError::into_inner) = Some(areas);
  }
}

impl StopTimetable {
  const FLIGHT: &str = "timetables";

  pub async fn load(transit: &crate::Transit, area: &str, enc: Encoding) -> crate::Result<Vec<u8>> {
    let timetables = &transit.timetables;
    if !timetables.ready() {
      let _flight = transit.cache.flight(Self::FLIGHT).await;
      if !timetables.ready() {
        Self::pack(&transit.db, &transit.cache, timetables).await?;
      }
    }
    match timetables.body(area, enc) {
      Some(body) => Ok(body),
      None => Packed::new(Vec::<Self>::new(), "timetables", Effort::Fast).await?.take(enc),
    }
  }

  pub(crate) async fn warm(db: &crate::Db, cache: &Cache, timetables: &Timetables) -> crate::Result<()> {
    let _flight = cache.flight(Self::FLIGHT).await;
    Self::pack(db, cache, timetables).await
  }

  async fn pack(db: &crate::Db, cache: &Cache, timetables: &Timetables) -> crate::Result<()> {
    let started = std::time::Instant::now();
    let dates = DayType::load_busiest_dates(cache, db).await?;
    let areas = Self::get(db, &dates).await?;
    let built = started.elapsed();

    let packing = areas.into_iter().map(|(area, stops)| async move {
      Packed::new(stops, "timetables", Effort::Fast).await.map(|packed| (area, packed))
    });
    let packed: HashMap<_, _> = join_all(packing).await.into_iter().collect::<crate::Result<_>>()?;

    let gzip: usize = packed.values().map(|p| p.size(Encoding::Gzip)).sum();
    tracing::info!(areas = packed.len(), gzip, built = ?built, elapsed = ?started.elapsed(), "[timetables] precompressed");
    timetables.replace(packed);
    Ok(())
  }
}
