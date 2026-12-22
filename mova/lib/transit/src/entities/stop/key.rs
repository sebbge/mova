use crate::sdk::region::Region;

use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::fmt;
use std::str::FromStr;

/// Public form `<authority slug>-<raw id>`, `mo-3336`
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct StopKey {
  pub region: Region,
  pub id: String,
}

impl StopKey {
  pub fn new(region: Region, id: impl Into<String>) -> Self {
    Self { region, id: id.into() }
  }

  pub fn from_parts(slug: &str, id: &str) -> Option<Self> {
    let region = Region::from_slug(slug)?;
    (!id.is_empty()).then(|| Self::new(region, id))
  }

  pub fn id_within(&self, region: Region) -> Option<&str> {
    (self.region == region).then_some(self.id.as_str())
  }
}

impl fmt::Display for StopKey {
  fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
    write!(f, "{}-{}", self.region.slug(), self.id)
  }
}

impl FromStr for StopKey {
  type Err = String;

  fn from_str(raw: &str) -> Result<Self, Self::Err> {
    raw.split_once('-').and_then(|(slug, id)| Self::from_parts(slug, id)).ok_or_else(|| format!("invalid stop: {raw}"))
  }
}

impl Serialize for StopKey {
  fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_str(self)
  }
}

impl<'de> Deserialize<'de> for StopKey {
  fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
    String::deserialize(deserializer)?.parse().map_err(serde::de::Error::custom)
  }
}

// `region`, `stop_id` columns
impl<'r> sqlx::FromRow<'r, sqlx::postgres::PgRow> for StopKey {
  fn from_row(row: &'r sqlx::postgres::PgRow) -> sqlx::Result<Self> {
    use sqlx::Row;
    let region: &str = row.try_get("region")?;
    let region =
      region.parse().map_err(|e: String| sqlx::Error::ColumnDecode { index: "region".into(), source: e.into() })?;
    Ok(Self::new(region, row.try_get::<String, _>("stop_id")?))
  }
}

#[cfg(test)]
mod tests {
  use super::{Region, StopKey};

  #[test]
  fn roundtrips_public_ids() {
    for (raw, key) in [
      ("mo-3336", StopKey::new(Region::UyMo, "3336")),
      ("mo-15001-A", StopKey::new(Region::UyMo, "15001-A")),
      ("uy-100", StopKey::new(Region::Uy, "100")),
    ] {
      assert_eq!(raw.parse(), Ok(key.clone()));
      assert_eq!(key.to_string(), raw);
    }
    for bad in ["stm-3336", "mo-", "-3", "3336"] {
      assert!(bad.parse::<StopKey>().is_err());
    }
  }
}
