use crate::Result;
use crate::geo::Point;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;

#[async_trait::async_trait]
pub trait Fleet: Send + Sync {
  async fn fleet(&self) -> Result<Vec<BusEntry>>;
}

#[skip_serializing_none]
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BusEntry {
  pub timestamp: Option<DateTime<Utc>>,

  pub id: String,
  pub unit: String,
  pub line: String,
  /// Unconfirmed line, `line` left empty
  pub line_hint: Option<String>,
  pub company: String,
  pub location: Point,
  pub speed: Option<f64>,

  pub shape_id: Option<String>,
  pub origin: Option<String>,
  pub destination: Option<String>,
  pub delay_min: Option<i64>,
  pub stop: Option<StopRef>,
  pub next_stop: Option<StopRef>,

  #[serde(flatten)]
  pub features: Features,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct StopRef {
  pub id: String,
  pub name: String,
}

impl BusEntry {
  pub fn identity(company: &str, unit: &str) -> String {
    format!("{company}:{unit}")
  }
}

// ============================ //

#[skip_serializing_none]
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Features {
  pub access: Option<Access>,
  pub emissions: Option<Emissions>,
  pub air_conditioning: Option<bool>,
  pub heating: Option<bool>,
  pub usb: Option<bool>,
}

impl Features {
  pub fn absorb(&mut self, newer: &Self) -> bool {
    let before = self.clone();
    self.access = newer.access.or(self.access);
    self.emissions = newer.emissions.or(self.emissions);
    self.air_conditioning = newer.air_conditioning.or(self.air_conditioning);
    self.heating = newer.heating.or(self.heating);
    self.usb = newer.usb.or(self.usb);
    *self != before
  }

  pub fn settle(claims: &[&Self]) -> Self {
    Self {
      access: Claim::settle(claims.iter().map(|c| c.access)),
      emissions: Claim::settle(claims.iter().map(|c| c.emissions)),
      air_conditioning: Claim::settle(claims.iter().map(|c| c.air_conditioning)),
      heating: Claim::settle(claims.iter().map(|c| c.heating)),
      usb: Claim::settle(claims.iter().map(|c| c.usb)),
    }
  }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Access {
  LowFloor,
  Lift,
  Accessible,
  Step,
  Inaccessible,
}

impl Access {
  const fn accessible(self) -> bool {
    matches!(self, Self::LowFloor | Self::Lift | Self::Accessible)
  }

  const fn detailed(self) -> bool {
    matches!(self, Self::LowFloor | Self::Lift | Self::Inaccessible)
  }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(into = "String", try_from = "String")]
pub enum Emissions {
  Euro(u8),
  Low,
  Zero,
}

impl From<Emissions> for String {
  fn from(emissions: Emissions) -> Self {
    match emissions {
      Emissions::Euro(class) => format!("euro{class}"),
      Emissions::Low => "low".into(),
      Emissions::Zero => "zero".into(),
    }
  }
}

impl TryFrom<String> for Emissions {
  type Error = String;

  fn try_from(id: String) -> std::result::Result<Self, Self::Error> {
    match id.as_str() {
      "low" => Ok(Self::Low),
      "zero" => Ok(Self::Zero),
      _ => id.strip_prefix("euro").and_then(|n| n.parse().ok()).map(Self::Euro).ok_or(format!("emissions {id:?}")),
    }
  }
}

trait Claim: Copy + PartialEq {
  fn agree(self, other: Self) -> Option<Self> {
    (self == other).then_some(self)
  }

  fn settle(claims: impl Iterator<Item = Option<Self>>) -> Option<Self> {
    let mut settled = None;
    for claim in claims.flatten() {
      settled = Some(match settled {
        None => claim,
        Some(held) => Self::agree(held, claim)?,
      });
    }
    settled
  }
}

impl Claim for bool {}

impl Claim for Emissions {}

impl Claim for Access {
  fn agree(self, other: Self) -> Option<Self> {
    (self.accessible() == other.accessible()).then_some(if other.detailed() { other } else { self })
  }
}

// ============================ //

#[skip_serializing_none]
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct UnitCard {
  pub model: Option<String>,
  pub year: Option<u16>,
  pub photo_url: Option<String>,
  pub photo_credit: Option<String>,
  #[serde(default, skip_deserializing, skip_serializing_if = "std::ops::Not::not")]
  pub photo_of_model: bool,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Curated {
  pub company: String,
  pub units: UnitRange,
  #[serde(flatten)]
  pub card: UnitCard,
}

impl UnitCard {
  pub fn of(curated: &[Curated], company: &str, unit: &str) -> Self {
    let mut matching: Vec<&Curated> =
      curated.iter().filter(|c| c.company == company && c.units.contains(unit)).collect();
    matching.sort_by_key(|c| c.units.single());

    let mut card = Self::default();
    for c in matching {
      if c.card.photo_url.is_some() {
        card.photo_url.clone_from(&c.card.photo_url);
        card.photo_credit.clone_from(&c.card.photo_credit);
        card.photo_of_model = !c.units.single();
      }
      card.model = c.card.model.clone().or(card.model);
      card.year = c.card.year.or(card.year);
    }
    card
  }
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(try_from = "String")]
pub struct UnitRange {
  first: u32,
  last: u32,
}

impl UnitRange {
  fn contains(self, unit: &str) -> bool {
    unit.parse().is_ok_and(|n| (self.first..=self.last).contains(&n))
  }

  fn single(self) -> bool {
    self.first == self.last
  }
}

impl TryFrom<String> for UnitRange {
  type Error = String;

  fn try_from(raw: String) -> std::result::Result<Self, Self::Error> {
    let (first, last) = raw.split_once('-').unwrap_or((&raw, &raw));
    match (first.trim().parse(), last.trim().parse()) {
      (Ok(first), Ok(last)) if first <= last => Ok(Self { first, last }),
      _ => Err(format!("unit range {raw:?}")),
    }
  }
}

#[cfg(test)]
mod tests {
  use super::{Access, Curated, Emissions, Features, UnitCard};

  fn access(claims: &[Access]) -> Option<Access> {
    let claims: Vec<Features> = claims.iter().map(|&a| Features { access: Some(a), ..Features::default() }).collect();
    Features::settle(&claims.iter().collect::<Vec<_>>()).access
  }

  #[test]
  fn access_shown_only_when_confirmed() {
    use Access::*;
    assert_eq!(access(&[LowFloor, Accessible]), Some(LowFloor));
    assert_eq!(access(&[Accessible, Lift]), Some(Lift));
    assert_eq!(access(&[Step, Inaccessible]), Some(Inaccessible));
    assert_eq!(access(&[Step, Accessible]), None);
    assert_eq!(access(&[LowFloor, Inaccessible]), None);
    assert_eq!(access(&[Step, Accessible, Step]), None);
  }

  #[test]
  fn silence_neither_contradicts_nor_erases() {
    let im = Features { air_conditioning: Some(true), ..Features::default() };
    let cutcsa = Features { air_conditioning: Some(true), usb: Some(true), ..Features::default() };
    assert_eq!(Features::settle(&[&im, &cutcsa]), cutcsa);

    let mut stored = cutcsa.clone();
    assert!(!stored.absorb(&Features::default()));
    assert!(stored.absorb(&Features { usb: Some(false), ..Features::default() }));
    assert_eq!(stored.usb, Some(false));
  }

  #[test]
  fn emissions_ids_roundtrip() {
    for emissions in [Emissions::Euro(3), Emissions::Euro(5), Emissions::Low, Emissions::Zero] {
      let id = serde_json::to_value(emissions).unwrap();
      assert_eq!(serde_json::from_value::<Emissions>(id).unwrap(), emissions);
    }
  }

  #[test]
  fn unit_photo_over_model_photo() {
    let curated: Vec<Curated> = serde_json::from_value(serde_json::json!([
      { "company": "CUTCSA", "units": "1131", "photo_url": "/units/1131.webp" },
      { "company": "CUTCSA", "units": "1101-1160", "model": "Yutong E12", "photo_url": "/units/e12.webp" },
    ]))
    .unwrap();

    let own = UnitCard::of(&curated, "CUTCSA", "1131");
    assert_eq!(
      (own.photo_url.as_deref(), own.photo_of_model, own.model.as_deref()),
      (Some("/units/1131.webp"), false, Some("Yutong E12"))
    );
    assert!(UnitCard::of(&curated, "CUTCSA", "1140").photo_of_model);
    assert_eq!(UnitCard::of(&curated, "UCOT", "1131"), UnitCard::default());
  }
}
