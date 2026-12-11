use std::collections::HashMap;

pub struct Pattern<'a> {
  pub route: &'a str,
  pub direction: i16,
  pub shape: Option<&'a str>,
  pub destination: Option<&'a str>,
  pub origin: Option<&'a str>,
  /// (stop_id, stop_sequence)
  pub stops: &'a [(&'a str, i32)],
}

impl Pattern<'_> {
  fn key(&self) -> String {
    let mut key = format!(
      "{}\x1f{}\x1f{}\x1f{}",
      self.route,
      self.direction,
      self.shape.unwrap_or_default(),
      self.destination.unwrap_or_default()
    );
    for (stop, _) in self.stops {
      key.push('\x1f');
      key.push_str(stop);
    }
    key
  }
}

#[derive(Default)]
pub struct Variants {
  by_key: HashMap<String, usize>,
  ids: Vec<String>,
  routes: Vec<String>,
  directions: Vec<i16>,
  shapes: Vec<Option<String>>,
  destinations: Vec<Option<String>>,
  origins: Vec<Option<String>>,
  stop_variants: Vec<String>,
  stop_ids: Vec<String>,
  sequences: Vec<i32>,
}

impl Variants {
  pub fn declare(&mut self, id: &str, pattern: &Pattern) {
    let at = self.push(id.to_owned(), pattern);
    self.by_key.entry(pattern.key()).or_insert(at);
  }

  pub fn of_trip(&mut self, pattern: &Pattern) -> &str {
    let key = pattern.key();
    let at = match self.by_key.get(&key) {
      Some(&at) => at,
      None => {
        let at = self.push(format!("{:016x}", Self::hash(&key)), pattern);
        self.by_key.insert(key, at);
        at
      }
    };
    &self.ids[at]
  }

  pub fn count(&self) -> usize {
    self.ids.len()
  }

  fn push(&mut self, id: String, p: &Pattern) -> usize {
    for &(stop, sequence) in p.stops {
      self.stop_variants.push(id.clone());
      self.stop_ids.push(stop.to_owned());
      self.sequences.push(sequence);
    }
    self.ids.push(id);
    self.routes.push(p.route.to_owned());
    self.directions.push(p.direction);
    self.shapes.push(p.shape.map(str::to_owned));
    self.destinations.push(p.destination.map(str::to_owned));
    self.origins.push(p.origin.map(str::to_owned));
    self.ids.len() - 1
  }

  /// FNV-1a, stable across builds
  fn hash(key: &str) -> u64 {
    key.bytes().fold(0xcbf2_9ce4_8422_2325, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3))
  }

  /// Only writer of `variants` and `variant_stops`
  pub async fn insert(&self, tx: &mut sqlx::PgConnection, region: &str, provider: &str) -> crate::Result<()> {
    let q = r#"
      INSERT INTO variants (region, provider, variant_id, route_id, direction_id, shape_id, destination, origin)
      SELECT $1, $2, t.variant_id, t.route_id, t.direction_id, t.shape_id, t.destination, t.origin
      FROM UNNEST($3::text[], $4::text[], $5::int2[], $6::text[], $7::text[], $8::text[])
        AS t(variant_id, route_id, direction_id, shape_id, destination, origin)
      "#;
    sqlx::query(q)
      .bind(region)
      .bind(provider)
      .bind(&self.ids)
      .bind(&self.routes)
      .bind(&self.directions)
      .bind(&self.shapes)
      .bind(&self.destinations)
      .bind(&self.origins)
      .execute(&mut *tx)
      .await?;

    let q = r#"
      INSERT INTO variant_stops (region, provider, variant_id, stop_sequence, stop_id)
      SELECT $1, $2, t.variant_id, t.stop_sequence, t.stop_id
      FROM UNNEST($3::text[], $4::int4[], $5::text[]) AS t(variant_id, stop_sequence, stop_id)
      "#;
    sqlx::query(q)
      .bind(region)
      .bind(provider)
      .bind(&self.stop_variants)
      .bind(&self.sequences)
      .bind(&self.stop_ids)
      .execute(&mut *tx)
      .await?;
    Ok(())
  }

  pub async fn follow_absorbed(db: &crate::Db) -> crate::Result<u64> {
    let mut tx = db.begin().await?;
    let q = r#"
      DELETE FROM variant_stops s
      WHERE EXISTS (SELECT 1 FROM trips t
                    JOIN stop_times st ON st.region = t.region AND st.provider = t.provider AND st.trip_id = t.trip_id
                    WHERE t.region = s.region AND t.provider = s.provider AND t.variant_id = s.variant_id AND st.zonal)
      "#;
    sqlx::query(q).execute(tx.as_mut()).await?;

    let q = r#"
      INSERT INTO variant_stops (region, provider, variant_id, stop_sequence, stop_id)
      SELECT f.region, f.provider, f.variant_id, st.stop_sequence, st.stop_id
      FROM (
        SELECT DISTINCT ON (t.region, t.provider, t.variant_id) t.region, t.provider, t.variant_id, t.trip_id
        FROM trips t
        WHERE NOT EXISTS (SELECT 1 FROM variant_stops s
                          WHERE s.region = t.region AND s.provider = t.provider AND s.variant_id = t.variant_id)
        ORDER BY t.region, t.provider, t.variant_id, t.trip_id
      ) f
      JOIN stop_times st ON st.region = f.region AND st.provider = f.provider AND st.trip_id = f.trip_id
      "#;
    let done = sqlx::query(q).execute(tx.as_mut()).await?;
    tx.commit().await?;
    Ok(done.rows_affected())
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn pattern<'a>(stops: &'a [(&'a str, i32)]) -> Pattern<'a> {
    Pattern { route: "r", direction: 0, shape: Some("s"), destination: Some("Centro"), origin: None, stops }
  }

  #[test]
  fn ids_follow_the_pattern() {
    let mut variants = Variants::default();
    let a = variants.of_trip(&pattern(&[("1", 1), ("2", 2)])).to_owned();
    assert_eq!(variants.of_trip(&pattern(&[("1", 5), ("2", 9)])), a);
    assert_ne!(variants.of_trip(&pattern(&[("1", 1), ("3", 2)])), a);
    assert_eq!(Variants::default().of_trip(&pattern(&[("1", 1), ("2", 2)])), a);
    assert_eq!(variants.count(), 2);
  }

  #[test]
  fn trips_take_the_declared_id() {
    let mut variants = Variants::default();
    variants.declare("10", &pattern(&[("1", 1), ("2", 2)]));
    assert_eq!(variants.of_trip(&pattern(&[("1", 1), ("2", 2)])), "10");
    assert_eq!(variants.count(), 1);
  }
}
