use super::bus::Bus;
use super::*;
use crate::scope::Scope;
use crate::sdk::vehicles::{Features, UnitCard};

use sqlx::types::Json;
use std::sync::{PoisonError, RwLock};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Claimant {
  Provider,
  Operator,
}

impl Claimant {
  const fn id(self) -> &'static str {
    match self {
      Self::Provider => "provider",
      Self::Operator => "operator",
    }
  }

  fn parse(id: &str) -> Option<Self> {
    [Self::Provider, Self::Operator].into_iter().find(|c| c.id() == id)
  }
}

#[derive(Default)]
struct Claims {
  provider: Features,
  operator: Features,
}

impl Claims {
  const fn of(&self, claimant: Claimant) -> &Features {
    match claimant {
      Claimant::Provider => &self.provider,
      Claimant::Operator => &self.operator,
    }
  }

  const fn of_mut(&mut self, claimant: Claimant) -> &mut Features {
    match claimant {
      Claimant::Provider => &mut self.provider,
      Claimant::Operator => &mut self.operator,
    }
  }
}

#[derive(Default)]
pub struct Units {
  claims: RwLock<HashMap<String, HashMap<String, Claims>>>,
}

impl Units {
  pub async fn load(db: &crate::Db) -> Self {
    let q = "SELECT register, bus, claimant, features FROM learning.unit_claims";
    let rows: Vec<(String, String, String, Json<Features>)> = match sqlx::query_as(q).fetch_all(db).await {
      Ok(rows) => rows,
      Err(e) => {
        tracing::warn!(error = ?e, "[units] couldn't load claims");
        return Self::default();
      }
    };
    let mut claims: HashMap<String, HashMap<String, Claims>> = HashMap::new();
    for (register, bus, claimant, Json(features)) in rows {
      let Some(claimant) = Claimant::parse(&claimant) else { continue };
      *claims.entry(register).or_default().entry(bus).or_default().of_mut(claimant) = features;
    }
    tracing::info!(
      registers = claims.len(),
      units = claims.values().map(HashMap::len).sum::<usize>(),
      "[units] loaded"
    );
    Self { claims: RwLock::new(claims) }
  }

  pub async fn learn<'a>(
    &self,
    db: &crate::Db,
    scope: &Scope,
    claimant: Claimant,
    readings: impl IntoIterator<Item = (&'a str, &'a Features)>,
  ) {
    let Some(register) = scope.units() else { return };
    let changed = self.changed(register.id, claimant, readings);
    if changed.is_empty() {
      return;
    }
    let (buses, features): (Vec<&str>, Vec<Json<&Features>>) =
      changed.iter().map(|(bus, features)| (bus.as_str(), Json(features))).unzip();

    let q = r#"
      INSERT INTO learning.unit_claims (register, bus, claimant, features)
      SELECT $1, t.bus, $2, t.features FROM UNNEST($3::text[], $4::jsonb[]) AS t(bus, features)
      ON CONFLICT (register, bus, claimant) DO UPDATE SET features = EXCLUDED.features, updated_at = now()
      "#;
    let query = sqlx::query(q).bind(register.id).bind(claimant.id()).bind(&buses).bind(&features);
    match query.execute(db).await {
      Ok(_) => {
        tracing::debug!(register = register.id, claimant = claimant.id(), units = changed.len(), "[units] learned");
        let mut claims = self.claims.write().unwrap_or_else(PoisonError::into_inner);
        let known = claims.entry(register.id.to_owned()).or_default();
        for (bus, features) in changed {
          *known.entry(bus).or_default().of_mut(claimant) = features;
        }
      }
      Err(e) => tracing::warn!(register = register.id, error = ?e, "[units] couldn't save claims"),
    }
  }

  fn changed<'a>(
    &self,
    register: &str,
    claimant: Claimant,
    readings: impl IntoIterator<Item = (&'a str, &'a Features)>,
  ) -> HashMap<String, Features> {
    let claims = self.claims.read().unwrap_or_else(PoisonError::into_inner);
    let known = claims.get(register);
    let mut changed: HashMap<String, Features> = HashMap::new();
    for (bus, features) in readings {
      if let Some(pending) = changed.get_mut(bus) {
        pending.absorb(features);
        continue;
      }
      let mut claim = known.and_then(|k| k.get(bus)).map(|c| c.of(claimant).clone()).unwrap_or_default();
      if claim.absorb(features) {
        changed.insert(bus.to_owned(), claim);
      }
    }
    changed
  }

  pub fn bind(&self, scope: &Scope, bus: &mut Bus) {
    let Some(register) = scope.units() else { return };
    let claims = self.claims.read().unwrap_or_else(PoisonError::into_inner);
    if let Some(known) = claims.get(register.id).and_then(|k| k.get(&bus.seen.id)) {
      let mut provider = known.provider.clone();
      provider.absorb(&bus.seen.features);
      bus.seen.features = Features::settle(&[&provider, &known.operator]);
    }
    bus.card = UnitCard::of(&register.curated, &bus.seen.company, &bus.seen.unit);
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::sdk::provider::{Profile, Provider, Register};
  use crate::sdk::region::Region;
  use crate::sdk::vehicles::{Access, BusEntry};

  fn scope(units: Option<Register>) -> Scope {
    let provider = Provider::new("stm", "STM", Region::UyMo, &[Region::UyMo]);
    Scope::new(std::sync::Arc::new(provider.profile(Profile { units, ..Profile::default() })))
  }

  fn bus(access: Access) -> Bus {
    let seen: BusEntry = serde_json::from_value(serde_json::json!({
      "id": "CUTCSA:1131", "unit": "1131", "line": "121", "company": "CUTCSA",
      "location": { "lat": -34.9, "lng": -56.1 }, "access": access,
    }))
    .unwrap();
    Bus::live(seen)
  }

  #[test]
  fn operator_settles_the_stored_unit() {
    let units = Units::default();
    let operator = Features { access: Some(Access::Accessible), usb: Some(true), ..Features::default() };
    units.claims.write().unwrap().entry("im".into()).or_default().entry("CUTCSA:1131".into()).or_default().operator =
      operator;

    let mut low_floor = bus(Access::LowFloor);
    units.bind(&scope(Some(Register::new("im"))), &mut low_floor);
    assert_eq!((low_floor.seen.features.access, low_floor.seen.features.usb), (Some(Access::LowFloor), Some(true)));

    let mut step = bus(Access::Step);
    units.bind(&scope(Some(Register::new("im"))), &mut step);
    assert_eq!(step.seen.features.access, None);

    let mut off = bus(Access::Step);
    units.bind(&scope(None), &mut off);
    assert_eq!((off.seen.features.access, off.seen.features.usb), (Some(Access::Step), None));
  }

  #[test]
  fn learns_only_what_changed() {
    let units = Units::default();
    let usb = Features { usb: Some(true), ..Features::default() };
    let changed = units.changed("im", Claimant::Operator, [("CUTCSA:1131", &usb), ("CUTCSA:1131", &usb)]);
    assert_eq!(changed.len(), 1);

    units.claims.write().unwrap().entry("im".into()).or_default().entry("CUTCSA:1131".into()).or_default().operator =
      usb.clone();
    assert!(units.changed("im", Claimant::Operator, [("CUTCSA:1131", &usb)]).is_empty());
    assert_eq!(units.changed("im", Claimant::Provider, [("CUTCSA:1131", &usb)]).len(), 1);
  }
}
