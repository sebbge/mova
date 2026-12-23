use mova_provider_ibus::{IbusConfig, salto};

#[tokio::test]
#[ignore = "network"]
async fn salto_responds() {
  let provider = salto(IbusConfig { base: "https://ibus.salto.gub.uy/api".to_string() }).expect("config");
  let Some(fleet) = provider.fleet else { panic!("salto has no fleet") };
  let buses = fleet.fleet().await.expect("fleet");
  eprintln!("salto={}", buses.len());
}
