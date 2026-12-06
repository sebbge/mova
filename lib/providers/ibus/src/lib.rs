use mova_sdk as sdk;
use sdk::prelude::*;

mod api;
mod feed;
mod provider;

pub struct IbusConfig {
  pub base: String,
}

// salto, uruguay
pub fn salto(config: IbusConfig) -> Result<Provider> {
  let ibus = provider::Ibus::new("salto", "SALTO", &config)?;
  Ok(
    Provider::new("salto", Region::UySa, &[Region::UySa])
      .profile(Profile { service: Service::Urban, numbered: false, partial: true, tracked: true, ..Profile::default() })
      .feed(ibus.clone())
      .fleet(ibus),
  )
}
