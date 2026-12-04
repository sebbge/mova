use crate::IbusConfig;
use crate::sdk::prelude::*;

use std::time::Duration;

pub struct Ibus {
  http: reqwest::Client,
  base: String,
  company: &'static str,
  tag: String,
}
impl Ibus {
  pub fn new(id: &str, company: &'static str, config: &IbusConfig) -> Result<Self> {
    let http = http::client(Duration::from_secs(15))?;
    Ok(Self { http, base: config.base.clone(), company, tag: format!("[{id}/live]") })
  }
}

#[async_trait::async_trait]
impl Fleet for Ibus {
  async fn fleet(&self) -> Result<Vec<BusEntry>> {
    let buses = crate::api::live_buses(&self.http, &self.base, &self.tag).await?;
    Ok(buses.into_iter().filter_map(|bus| bus.into_bus(self.company)).collect())
  }
}
