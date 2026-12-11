use super::*;

use crate::transit::{Snapshot, Stage};

#[derive(serde::Serialize)]
pub struct HealthResponse {
  #[serde(flatten)]
  transit: Snapshot,
  planner: PlannerState,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "snake_case")]
enum PlannerState {
  Building,
  Ready,
}

///# GET <MOVA>/health
pub async fn health(State(state): State<crate::State>) -> (StatusCode, Json<HealthResponse>) {
  let (transit, ready) = tokio::join!(state.transit.health(), state.planner.ready());
  let planner = if ready { PlannerState::Ready } else { PlannerState::Building };

  let status = if transit.state == Stage::Starting { StatusCode::SERVICE_UNAVAILABLE } else { StatusCode::OK };
  tracing::debug!(status = status.as_u16(), "GET /health");

  (status, Json(HealthResponse { transit, planner }))
}
