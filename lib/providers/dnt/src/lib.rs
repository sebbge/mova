use mova_sdk as sdk;
use sdk::prelude::*;

mod api;
mod names;
mod provider;

use mova_provider_stm::{CutcsaApi, CutcsaArrivals, StmApi, StmFleet, Subsystem};
use std::sync::Arc;

const URUGUAY: &[Region] = &[
  Region::UyAr,
  Region::UyCa,
  Region::UyCl,
  Region::UyCo,
  Region::UyDu,
  Region::UyFd,
  Region::UyFs,
  Region::UyLa,
  Region::UyMa,
  Region::UyMo,
  Region::UyPa,
  Region::UyRn,
  Region::UyRo,
  Region::UyRv,
  Region::UySa,
  Region::UySj,
  Region::UySo,
  Region::UyTa,
  Region::UyTt,
];

pub fn metropolitan(im: Arc<StmApi>, cutcsa: Arc<CutcsaApi>) -> Result<Provider> {
  let units = Some(mova_provider_stm::register()?);
  Ok(
    Provider::new("dnt", "DNT", Region::UyMo, &[Region::UyMo, Region::UyCa, Region::UySj, Region::UyFd])
      .long_name("Dirección Nacional de Transporte")
      .profile(Profile { service: Service::Suburban, massive: true, units, ..Profile::default() })
      .feed(provider::Dnt::new()?)
      .fleet(StmFleet::new(im.clone(), &[Subsystem::SanJose, Subsystem::Metropolitan]))
      .arrivals(CutcsaArrivals::suburban(cutcsa, im)),
  )
}

pub fn interdepartmental() -> Result<Provider> {
  let inter = provider::Inter::new()?;
  Ok(
    Provider::new("inter", "Interdepartamental", Region::Uy, URUGUAY)
      .profile(Profile { service: Service::Inter, numbered: false, ..Profile::default() })
      .feed(inter.clone())
      .fleet(inter),
  )
}
