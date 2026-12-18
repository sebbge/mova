use mova_sdk as sdk;
use sdk::prelude::*;

mod api;
mod fares;
mod names;
mod provider;

pub use api::StmApi;
pub use api::cutcsa::CutcsaApi;
pub use api::models::Subsystem;
pub use provider::{CutcsaArrivals, StmFleet};

use std::sync::Arc;

pub struct StmConfig {
  pub api_url: String,
  pub auth_url: String,
  pub client_id: String,
  pub client_secret: String,
}

pub struct CutcsaConfig {
  pub api_url: String,
  pub key: String,
}

pub fn provider(api: Arc<StmApi>, cutcsa: Arc<CutcsaApi>) -> Result<Provider> {
  let stm = provider::Stm::new(api.clone(), cutcsa);
  Ok(
    Provider::new("stm", "STM", Region::UyMo, &[Region::UyMo, Region::UyCa, Region::UySj])
      .long_name("Sistema de Transporte Metropolitano")
      .profile(Profile { service: Service::Urban, massive: true, units: Some(register()?), ..Profile::default() })
      .feed(stm.clone())
      .fleet(StmFleet::new(api, &[Subsystem::Montevideo]))
      .arrivals(stm)
      .fares(fares::StmFares::load()?),
  )
}

pub fn canelones(api: Arc<StmApi>) -> Result<Provider> {
  Ok(
    Provider::new("canelones", "IdC", Region::UyCa, &[Region::UyCa])
      .long_name("Intendencia de Canelones")
      .profile(Profile { units: Some(register()?), ..Profile::default() })
      .fleet(StmFleet::new(api, &[Subsystem::Canelones])),
  )
}

pub fn register() -> Result<Register> {
  Register::curated("im", include_str!("../data/units.json"))
}
