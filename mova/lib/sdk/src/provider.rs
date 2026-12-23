use crate::arrivals::Arrivals;
use crate::fares::Fares;
use crate::feed::Feed;
use crate::region::Region;
use crate::vehicles::{Curated, Fleet};
use crate::{Error, Result};

use serde::{Deserialize, Serialize};
use std::sync::Arc;

pub struct Provider {
  pub id: &'static str,
  pub name: &'static str,
  pub long_name: Option<&'static str>,
  pub authority: Region,
  pub regions: &'static [Region],
  pub profile: Profile,
  pub feed: Option<Arc<dyn Feed>>,
  pub fleet: Option<Arc<dyn Fleet>>,
  pub arrivals: Option<Arc<dyn Arrivals>>,
  pub fares: Option<Arc<dyn Fares>>,
}

impl Provider {
  pub fn new(id: &'static str, name: &'static str, authority: Region, regions: &'static [Region]) -> Self {
    Self {
      id,
      name,
      long_name: None,
      authority,
      regions,
      profile: Profile::default(),
      feed: None,
      fleet: None,
      arrivals: None,
      fares: None,
    }
  }

  pub fn long_name(self, long_name: &'static str) -> Self {
    Self { long_name: Some(long_name), ..self }
  }

  pub fn profile(self, profile: Profile) -> Self {
    Self { profile, ..self }
  }

  pub fn own_units(self) -> Self {
    let units = Some(Register::new(self.id));
    Self { profile: Profile { units, ..self.profile }, ..self }
  }

  pub fn feed(self, feed: impl Feed + 'static) -> Self {
    Self { feed: Some(Arc::new(feed)), ..self }
  }

  pub fn fleet(self, fleet: impl Fleet + 'static) -> Self {
    Self { fleet: Some(Arc::new(fleet)), ..self }
  }

  pub fn arrivals(self, arrivals: impl Arrivals + 'static) -> Self {
    Self { arrivals: Some(Arc::new(arrivals)), ..self }
  }

  pub fn fares(self, fares: impl Fares + 'static) -> Self {
    Self { fares: Some(Arc::new(fares)), ..self }
  }
}

pub struct Profile {
  pub service: Service,
  /// Stop ids are public numbers
  pub numbered: bool,
  pub attribution: Option<Attribution>,
  /// Lines we lack may stop
  pub partial: bool,
  /// Fleet polled even unwatched
  pub tracked: bool,
  /// An empty fleet is an outage
  pub massive: bool,
  pub units: Option<Register>,
}

impl Profile {
  pub const fn stops(&self) -> Service {
    if self.partial { Service::Neutral } else { self.service }
  }
}

impl Default for Profile {
  fn default() -> Self {
    Self {
      service: Service::Neutral,
      numbered: true,
      attribution: None,
      partial: false,
      tracked: false,
      massive: false,
      units: None,
    }
  }
}

pub struct Register {
  pub id: &'static str,
  pub curated: Vec<Curated>,
}

impl Register {
  pub const fn new(id: &'static str) -> Self {
    Self { id, curated: Vec::new() }
  }

  pub fn curated(id: &'static str, json: &str) -> Result<Self> {
    let curated = serde_json::from_str(json).map_err(|e| Error::Config(format!("{id} units: {e}")))?;
    Ok(Self { id, curated })
  }
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct Attribution {
  pub label: &'static str,
  pub source: &'static str,
  pub license: &'static str,
  pub href: &'static str,
}

/// Display order
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Service {
  Urban,
  Suburban,
  Inter,
  #[default]
  Neutral,
}

impl Service {
  pub const ALL: [Self; 4] = [Self::Urban, Self::Suburban, Self::Inter, Self::Neutral];

  pub const fn id(self) -> &'static str {
    match self {
      Self::Urban => "urban",
      Self::Suburban => "suburban",
      Self::Inter => "inter",
      Self::Neutral => "neutral",
    }
  }
}

#[cfg(test)]
mod tests {
  use super::Service;

  #[test]
  fn service_ids_match_serde() {
    for service in Service::ALL {
      assert_eq!(serde_json::to_value(service).unwrap(), service.id());
    }
  }
}
