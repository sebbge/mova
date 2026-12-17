use super::*;
use crate::sdk::fares::{Category, Payment};
use crate::sdk::provider::{Attribution, Provider, Service};
use crate::sdk::region::Region;

mod company;
mod repository;
use company::Company;
use repository::Census;

use chrono::{DateTime, Utc};
use std::collections::BTreeMap;
use std::sync::Arc;

///# GET <MOVA>/catalog
#[derive(Debug, Serialize)]
pub struct Catalog {
  pub country: Area,
  pub regions: Vec<RegionEntry>,
  pub providers: Vec<ProviderEntry>,
  /// Uppercase name -> slug
  pub companies: BTreeMap<&'static str, &'static str>,
  pub fares: FareOptions,
}

#[derive(Debug, Serialize)]
pub struct Area {
  pub id: &'static str,
  pub slug: &'static str,
  pub name: &'static str,
  /// `[[west, south], [east, north]]`
  pub bounds: [[f64; 2]; 2],
  pub lines: u32,
  pub stops: u32,
}

#[derive(Debug, Serialize)]
pub struct RegionEntry {
  #[serde(flatten)]
  pub area: Area,
  pub fleet: bool,
  pub all_buses: bool,
  pub coverage: Coverage,
  pub live_only: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Coverage {
  Urban,
  Suburban,
  Inter,
}

#[derive(Debug, Serialize)]
pub struct ProviderEntry {
  pub id: &'static str,
  pub name: &'static str,
  pub long_name: Option<&'static str>,
  pub authority: &'static str,
  pub regions: Vec<&'static str>,
  pub numbered: bool,
  pub attribution: Option<Attribution>,
  pub lines: bool,
  pub fleet: bool,
  pub arrivals: bool,
  pub fares: bool,
  pub updated: Option<DateTime<Utc>>,
}

#[derive(Debug, Default, Serialize)]
pub struct FareOptions {
  pub payments: Vec<Payment>,
  pub categories: Vec<Category>,
}

impl Catalog {
  const ALL_BUSES_MAX_LINES: u32 = 50;

  pub async fn load(state: &crate::Transit) -> crate::Result<Self> {
    let census = Census::load(state).await?;
    let handles = state.handles();
    let regions: Vec<RegionEntry> =
      Region::ALL.into_iter().filter(|r| !r.is_national()).map(|r| Self::region(r, &census, &handles)).collect();

    let mut country = Area::new(Region::Uy, &census);
    country.lines += regions.iter().map(|r| r.area.lines).sum::<u32>();
    country.stops = regions.iter().map(|r| r.area.stops).sum();

    Ok(Self {
      country,
      regions,
      providers: handles.iter().map(|p| ProviderEntry::new(p, &census)).collect(),
      companies: Company::by_name(),
      fares: FareOptions::of(&state.fare_products().await),
    })
  }

  fn region(region: Region, census: &Census, handles: &[Arc<Provider>]) -> RegionEntry {
    let area = Area::new(region, census);
    let fleet = handles.iter().any(|p| p.authority == region && p.fleet.is_some());
    let all_buses = fleet && census.issued_lines(region) <= Self::ALL_BUSES_MAX_LINES;

    let own = census.line_services(region);
    let urban = all_buses || own.iter().any(|s| matches!(s, Service::Urban | Service::Neutral));
    let suburban = area.lines > 0 || census.stop_services(region).contains(&Service::Suburban);
    let coverage = match (urban, suburban) {
      (true, _) => Coverage::Urban,
      (false, true) => Coverage::Suburban,
      (false, false) => Coverage::Inter,
    };

    let live_only = all_buses && area.lines == 0;
    RegionEntry { area, fleet, all_buses, coverage, live_only }
  }
}

impl Area {
  fn new(region: Region, census: &Census) -> Self {
    Self {
      id: region.id(),
      slug: region.slug(),
      name: region.name(),
      bounds: region.bounds(),
      lines: census.lines(region),
      stops: census.stops(region),
    }
  }
}

impl ProviderEntry {
  fn new(provider: &Provider, census: &Census) -> Self {
    Self {
      id: provider.id,
      name: provider.name,
      long_name: provider.long_name,
      authority: provider.authority.id(),
      regions: provider.regions.iter().map(|r| r.id()).collect(),
      numbered: provider.profile.numbered,
      attribution: provider.profile.attribution,
      lines: census.has_lines(provider.id),
      fleet: provider.fleet.is_some(),
      arrivals: provider.arrivals.is_some(),
      fares: provider.fares.is_some(),
      updated: census.synced(provider.id),
    }
  }
}

impl FareOptions {
  fn of(products: &[crate::sdk::fares::FareProduct]) -> Self {
    let prices = products.iter().flat_map(|p| &p.prices);
    let mut payments: Vec<Payment> = prices.clone().map(|p| p.payment).collect();
    let mut categories: Vec<Category> = prices.map(|p| p.category).collect();
    payments.sort();
    payments.dedup();
    categories.sort();
    categories.dedup();
    Self { payments, categories }
  }
}
