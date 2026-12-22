use super::*;

use entities::catalog::Catalog;

///# GET <MOVA>/catalog
pub async fn catalog(State(state): State<crate::State>) -> crate::Res<Catalog> {
  let catalog = Catalog::load(&state.transit).await?;
  tracing::info!(regions = catalog.regions.len(), providers = catalog.providers.len(), "GET 200 /catalog");
  Ok(Json(catalog))
}
