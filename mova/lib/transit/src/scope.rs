use crate::sdk::region::Region;
use crate::sdk::{arrivals::Arrivals, provider::Provider, provider::Register, vehicles::Fleet};

use std::sync::Arc;

#[derive(Clone)]
pub struct Scope {
  pub region: Region,
  pub provider: &'static str,
  handle: Arc<Provider>,
}

impl Scope {
  pub fn new(handle: Arc<Provider>) -> Self {
    Self { region: handle.authority, provider: handle.id, handle }
  }

  pub fn fleet(&self) -> Option<&dyn Fleet> {
    self.handle.fleet.as_deref()
  }

  pub fn arrivals(&self) -> Option<&dyn Arrivals> {
    self.handle.arrivals.as_deref()
  }

  pub fn tracked(&self) -> bool {
    self.handle.profile.tracked
  }

  pub fn units(&self) -> Option<&Register> {
    self.handle.profile.units.as_ref()
  }
}
