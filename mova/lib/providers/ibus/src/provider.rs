use crate::IbusConfig;
use crate::feed::Network;
use crate::sdk::gtfs;
use crate::sdk::prelude::*;

use std::time::Duration;

#[derive(Clone)]
pub struct Ibus {
  http: reqwest::Client,
  base: String,
  id: &'static str,
  company: &'static str,
  tag: String,
}
impl Ibus {
  const SITE: &str = "https://ibus.salto.gub.uy";
  const INTERMEDIATES: &[u8] = include_bytes!("../certs/lets-encrypt-yr.pem");

  pub fn new(id: &'static str, company: &'static str, config: &IbusConfig) -> Result<Self> {
    let http = http::client_trusting(Duration::from_secs(15), Self::INTERMEDIATES)?;
    Ok(Self { http, base: config.base.clone(), id, company, tag: format!("[{id}/live]") })
  }

  async fn network(&self) -> Result<Network> {
    Network::fetch(&self.http, &self.base, &format!("[{}/feed]", self.id)).await
  }
}

#[async_trait::async_trait]
impl Feed for Ibus {
  async fn version(&self) -> Result<String> {
    Ok(self.network().await?.version())
  }

  async fn download(&self) -> Result<Static> {
    self.network().await?.feed(gtfs::Agency { id: self.id, name: self.company, url: Self::SITE })
  }
}

#[async_trait::async_trait]
impl Fleet for Ibus {
  async fn fleet(&self) -> Result<Vec<BusEntry>> {
    let buses = crate::api::live_buses(&self.http, &self.base, &self.tag).await?;
    Ok(buses.into_iter().filter_map(|bus| bus.into_bus(self.company)).collect())
  }
}
