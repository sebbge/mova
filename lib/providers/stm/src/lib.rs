use mova_sdk as sdk;
use sdk::prelude::*;

mod api;
mod fares;
mod names;
mod provider;

pub use api::StmApi;
pub use api::models::Subsystem;

use std::sync::Arc;

pub struct StmConfig {
  pub api_url: String,
  pub auth_url: String,
  pub client_id: String,
  pub client_secret: String,
}

pub fn provider(api: Arc<StmApi>) -> Result<Provider> {
  let stm = provider::Stm::new(api);
  Ok(
    Provider::new("stm", Region::UyMo, &[Region::UyMo, Region::UyCa, Region::UySj])
      .profile(Profile { service: Service::Urban, massive: true, ..Profile::default() })
      .feed(stm.clone())
      .fleet(stm.clone())
      .arrivals(stm)
      .fares(fares::StmFares::load()?),
  )
}
