use super::*;

use axum::http::HeaderMap;
use entities::coverage::Coverage;

///# GET <MOVA>/coverage
/// Precompressed by the sync
pub async fn coverage(State(state): State<crate::State>, headers: HeaderMap) -> crate::Result<Response> {
  let enc = Encoding::best(headers.get(header::ACCEPT_ENCODING).and_then(|v| v.to_str().ok()));
  let body = Coverage::load(&state.transit, enc).await?;

  tracing::info!(bytes = body.len(), encoding = ?enc, "GET 200 /coverage");
  Ok(precompressed(body, enc, "application/geo+json"))
}
