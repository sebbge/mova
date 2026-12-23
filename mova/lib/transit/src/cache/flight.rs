use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

#[derive(Default)]
pub struct Flights(Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>);

pub struct Flight<'a> {
  flights: &'a Flights,
  name: String,
  _held: tokio::sync::OwnedMutexGuard<()>,
}

impl Flights {
  pub async fn join(&self, name: &str) -> Flight<'_> {
    let lock = self.0.lock().unwrap_or_else(PoisonError::into_inner).entry(name.to_string()).or_default().clone();
    Flight { flights: self, name: name.to_string(), _held: lock.lock_owned().await }
  }
}

impl Drop for Flight<'_> {
  fn drop(&mut self) {
    let mut flights = self.flights.0.lock().unwrap_or_else(PoisonError::into_inner);
    if flights.get(&self.name).is_some_and(|lock| Arc::strong_count(lock) == 2) {
      flights.remove(&self.name);
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[tokio::test]
  async fn waits_and_forgets() {
    let flights = Arc::new(Flights::default());
    let held = flights.join("a").await;

    let waiter = tokio::spawn({
      let flights = flights.clone();
      async move { drop(flights.join("a").await) }
    });
    tokio::task::yield_now().await;
    assert!(!waiter.is_finished());

    drop(held);
    waiter.await.unwrap();
    assert!(flights.0.lock().unwrap().is_empty());
  }
}
