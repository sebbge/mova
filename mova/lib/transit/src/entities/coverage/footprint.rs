use super::Coverage;
use crate::sdk::geo::Point;

use chrono::NaiveDate;
use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

/// once a day per cell
#[derive(Default)]
pub struct Footprint {
  written: Mutex<HashMap<(&'static str, i32, i32), NaiveDate>>,
}

impl Footprint {
  pub async fn record(&self, db: &crate::Db, provider: &'static str, points: impl IntoIterator<Item = Point>) {
    let today = chrono::Local::now().date_naive();
    let cells = self.unwritten(provider, points, today);
    if cells.is_empty() {
      return;
    }
    let (xs, ys): (Vec<i32>, Vec<i32>) = cells.iter().copied().unzip();

    let q = r#"
      INSERT INTO learning.fleet_cells AS f (provider, x, y, seen_on)
      SELECT $1, t.x, t.y, $4 FROM UNNEST($2::int[], $3::int[]) AS t(x, y)
      ON CONFLICT (provider, x, y) DO UPDATE
      SET days = CASE WHEN f.seen_on > EXCLUDED.seen_on - $5 THEN f.days + 1 ELSE 1 END, seen_on = EXCLUDED.seen_on
      WHERE f.seen_on < EXCLUDED.seen_on
      "#;
    let query = sqlx::query(q).bind(provider).bind(&xs).bind(&ys).bind(today).bind(Coverage::WINDOW_DAYS);
    match query.execute(db).await {
      Ok(_) => {
        self.mark(provider, &cells, today);
        tracing::debug!(provider, cells = cells.len(), "[coverage] fleet cells seen")
      }
      Err(e) => tracing::warn!(provider, error = ?e, "[coverage] couldn't save fleet cells"),
    }
  }

  fn unwritten(
    &self,
    provider: &'static str,
    points: impl IntoIterator<Item = Point>,
    today: NaiveDate,
  ) -> Vec<(i32, i32)> {
    let written = self.written.lock().unwrap_or_else(PoisonError::into_inner);
    let mut cells: Vec<_> =
      points.into_iter().map(Coverage::cell).filter(|&(x, y)| written.get(&(provider, x, y)) != Some(&today)).collect();
    cells.sort_unstable();
    cells.dedup();
    cells
  }

  fn mark(&self, provider: &'static str, cells: &[(i32, i32)], today: NaiveDate) {
    let mut written = self.written.lock().unwrap_or_else(PoisonError::into_inner);
    written.extend(cells.iter().map(|&(x, y)| ((provider, x, y), today)));
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn writes_a_cell_once_a_day() {
    let footprint = Footprint::default();
    let day = |d| NaiveDate::from_ymd_opt(2026, 12, d).unwrap_or_default();
    let here = Point { lat: -34.9011, lng: -56.1645 };
    let near = Point { lat: -34.9012, lng: -56.1646 };

    let cells = footprint.unwritten("stm", [here, near], day(10));
    assert_eq!(cells.len(), 1);
    assert_eq!(footprint.unwritten("stm", [here], day(10)), cells);

    footprint.mark("stm", &cells, day(10));
    assert!(footprint.unwritten("stm", [here], day(10)).is_empty());
    assert_eq!(footprint.unwritten("dnt", [here], day(10)).len(), 1);
    assert_eq!(footprint.unwritten("stm", [here], day(11)).len(), 1);
  }
}
