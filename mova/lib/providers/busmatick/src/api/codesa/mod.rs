mod kmz;
mod points;
mod sheet;
mod synthesis;

use crate::sdk::prelude::*;

pub use sheet::{Trip, parse as parse_sheet};
pub use synthesis::{Variant, Variants, gtfs as synthesize};

use futures_util::StreamExt;
use std::collections::BTreeSet;
use std::hash::{DefaultHasher, Hash, Hasher};

const CONCURRENCY: usize = 8;

pub struct Numbering;

impl Numbering {
  // line, number, sublines
  const SHARED: [(&str, &str, [&str; 2]); 3] =
    [("D", "4", ["7", "8"]), ("7/24", "7", ["3", "4"]), ("9/12", "9", ["3", "4"])];

  fn number(line: &str) -> &str {
    Self::SHARED.iter().find(|(name, ..)| *name == line).map_or(line, |(_, number, _)| number)
  }

  pub fn line<'a>(number: &'a str, subline: &str) -> &'a str {
    let named = Self::SHARED.iter().find(|(_, n, sublines)| *n == number && sublines.contains(&subline));
    named.map_or(number, |(name, ..)| name)
  }
}

//# GET <GSHEETS>/gviz/tq?sheet=BASE_HORARIOS
pub async fn sheet(client: &reqwest::Client) -> Result<Vec<u8>> {
  let res = http::fetch(client.get(sheet::URL), "[codesa/sheet]").await?;
  http::bytes(res, "[codesa/sheet]").await
}

pub fn version(sheet: &[u8]) -> String {
  let mut hasher = DefaultHasher::new();
  sheet.hash(&mut hasher);
  format!("{:x}+{:x}", hasher.finish(), points::fingerprint())
}

pub async fn variants(client: &reqwest::Client, base: &str, trips: &[Trip]) -> Variants {
  let combos: BTreeSet<(String, String)> = trips.iter().map(|v| (v.line.clone(), v.subline.clone())).collect();
  let total = combos.len();

  let variants: Variants = futures_util::stream::iter(combos)
    .map(|(line, subline)| async move {
      let variant = variant(client, base, &line, &subline).await;
      variant.map(|v| ((line, subline), v))
    })
    .buffer_unordered(CONCURRENCY)
    .filter_map(|v| async move { v })
    .collect()
    .await;

  let without_shape = variants.values().filter(|v| v.shape.is_none()).count();
  if variants.len() < total || without_shape > 0 {
    tracing::warn!(
      without_stops = total - variants.len(),
      without_shape = without_shape,
      "[codesa/kmz] incomplete variants"
    );
  }
  variants
}

async fn variant(client: &reqwest::Client, base: &str, line: &str, subline: &str) -> Option<Variant> {
  let (stops, shape) =
    tokio::join!(kmz(client, base, "Paradas", line, subline), kmz(client, base, "Recorridos", line, subline));
  let stops = kmz::stops(&stops?);
  if stops.len() < 2 {
    return None;
  }
  Some(Variant { stops, shape: shape.as_deref().and_then(kmz::shape) })
}

//# GET <CODESA>/{Paradas,Recorridos}/{number}_{subline}.kmz
async fn kmz(client: &reqwest::Client, base: &str, folder: &str, line: &str, subline: &str) -> Option<String> {
  let url = format!("{base}/{folder}/{}_{subline}.kmz", Numbering::number(line));
  let res = http::send(client.get(url), "[codesa/kmz]").await.ok()?;
  if res.status() == reqwest::StatusCode::NOT_FOUND {
    return None;
  }
  let res = http::ok(res, "[codesa/kmz]").await.ok()?;
  let bytes = http::bytes(res, "[codesa/kmz]").await.ok()?;
  kmz::kml(&bytes).inspect_err(|e| tracing::warn!(line, subline, folder, error = ?e, "[codesa/kmz] unreadable")).ok()
}

#[cfg(test)]
mod tests {
  use super::Numbering;

  #[test]
  fn shared_numbers_split_by_subline() {
    for (name, _, sublines) in Numbering::SHARED {
      assert!(sublines.iter().all(|sub| Numbering::line(Numbering::number(name), sub) == name));
    }
    assert_eq!(Numbering::line("7", "1"), "7");
    assert_eq!(Numbering::number("7"), "7");
  }
}
