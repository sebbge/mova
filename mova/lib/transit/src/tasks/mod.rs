mod fleet;
mod gtfs;
mod osm;
pub(crate) use self::fleet::FleetPoller;

use std::time::Duration;

pub fn spawn(state: &crate::Transit) {
  gtfs::spawn_scheduler(state.clone());
  osm::spawn_scheduler(state.clone());
  FleetPoller::spawn(state);
}

struct Retry(Duration);

impl Default for Retry {
  fn default() -> Self {
    Self(Self::FIRST)
  }
}

impl Retry {
  const FIRST: Duration = Duration::from_secs(5 * 60);

  fn before(&mut self, regular: Duration) -> Option<Duration> {
    let pause = self.0;
    if pause >= regular {
      return None;
    }
    self.0 *= 2;
    Some(pause)
  }
}

#[cfg(test)]
mod tests {
  use super::Retry;

  #[test]
  fn retries_until_the_regular_run() {
    let regular = Retry::FIRST * 3;
    let mut retry = Retry::default();
    assert_eq!(retry.before(regular), Some(Retry::FIRST));
    assert_eq!(retry.before(regular), Some(Retry::FIRST * 2));
    assert_eq!(retry.before(regular), None);
  }
}
