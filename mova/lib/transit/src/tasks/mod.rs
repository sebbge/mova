mod fleet;
mod gtfs;
mod osm;
pub(crate) use self::fleet::FleetPoller;

pub fn spawn(state: &crate::Transit) {
  gtfs::spawn_scheduler(state.clone());
  osm::spawn_scheduler(state.clone());
  FleetPoller::spawn(state);
}
