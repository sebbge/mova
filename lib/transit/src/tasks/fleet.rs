use crate::entities::bus::Line;

use std::time::Duration;

/// One poller per fleet provider, awake on-demand or always when inferring stops
pub struct FleetPoller;
impl FleetPoller {
  const INTERVAL: Duration = Duration::from_secs(10);
  pub const DEMAND: Duration = Duration::from_secs(120);

  pub fn spawn(state: &crate::Transit) {
    for scope in state.scopes().filter(|s| s.fleet().is_some()) {
      let state = state.clone();

      tokio::spawn(async move {
        let tracker = state.cache.tracker();
        let always = state.infers_stops(scope.provider);
        loop {
          if !always && !tracker.demanded(scope.provider, Self::DEMAND) {
            tracing::info!(provider = scope.provider, "[fleet] idle");
            tracker.await_demand(scope.provider, Self::DEMAND).await;
            tracing::info!(provider = scope.provider, "[fleet] polling");
          }

          let Some(fleet) = scope.fleet() else { return };
          let buses = fleet.fleet().await.map_err(crate::Error::from);
          state.health.observe(scope.provider, &buses);
          if let Ok(buses) = buses {
            Line::observe_fleet(&state, &scope, buses).await;
          }
          tokio::time::sleep(Self::INTERVAL).await;
        }
      });
    }
  }
}
