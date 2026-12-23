use crate::entities::bus::Line;

use std::time::Duration;

pub struct FleetPoller;
impl FleetPoller {
  const INTERVAL: Duration = Duration::from_secs(10);
  pub const DEMAND: Duration = Duration::from_secs(120);

  pub fn spawn(state: &crate::Transit) {
    for scope in state.scopes().filter(|s| s.fleet().is_some()) {
      let state = state.clone();

      tokio::spawn(async move {
        let tracker = state.cache.tracker();
        let always = scope.tracked() || state.infers_stops(scope.provider);
        loop {
          if !always && !tracker.demanded(scope.provider, Self::DEMAND) {
            tracing::info!(provider = scope.provider, "[fleet] idle");
            tracker.await_demand(scope.provider, Self::DEMAND).await;
            tracing::info!(provider = scope.provider, "[fleet] polling");
          }

          let Some(fleet) = scope.fleet() else { return };
          let buses = fleet.fleet().await.map_err(crate::Error::from);
          state.health.observe_fleet(scope.provider, &buses);
          match buses {
            Ok(buses) => Line::observe_fleet(&state, &scope, buses).await,
            Err(_) => tracker.fail(scope.provider),
          }
          tokio::time::sleep(Self::INTERVAL).await;
        }
      });
    }
  }
}
