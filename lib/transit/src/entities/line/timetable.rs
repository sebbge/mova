use super::DayType;

use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;

#[skip_serializing_none]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DayTimetable {
  pub day: DayType,
  pub first: i32,
  pub last: i32,
  pub count: i32,
  pub bands: [Band; Band::STARTS.len()],
  pub times: Option<Vec<i32>>,
}

/// (departures, median gap in s)
#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize)]
pub struct Band(pub i32, pub Option<i32>);

/// (s within the service day, starts at the stop)
pub type Departure = (i32, bool);

/// In `DayType::ALL` order
pub type Week = [Vec<Departure>; DayType::ALL.len()];

impl DayTimetable {
  const STARTS: i32 = 3 * 3600;
  const LENGTH: i32 = 24 * 3600;
  const LISTED: usize = 3;

  pub(crate) fn normalize(secs: i32) -> i32 {
    (secs - Self::STARTS).rem_euclid(Self::LENGTH) + Self::STARTS
  }

  pub(crate) fn week(week: &mut Week) -> Vec<Self> {
    for departures in week.iter_mut() {
      departures.sort_unstable();
      departures.dedup();
    }
    DayType::ALL
      .into_iter()
      .zip(week.iter())
      .filter(|(_, departures)| !departures.is_empty())
      .map(|(day, departures)| Self::new(day, departures))
      .collect()
  }

  fn new(day: DayType, departures: &[Departure]) -> Self {
    let times: Vec<i32> = departures.iter().map(|&(at, _)| at).collect();
    let mut bands = [Band::default(); Band::STARTS.len()];
    let mut gaps: [Vec<i32>; Band::STARTS.len()] = Default::default();
    let (mut first, mut last, mut widest) = (0, 0, i32::MIN);

    for (i, &at) in times.iter().enumerate() {
      let prev = times[(i + times.len() - 1) % times.len()];
      let wait = if i == 0 { at + Self::LENGTH - prev } else { at - prev };
      if wait > widest {
        (first, last, widest) = (at, prev, wait);
      }

      let band = Band::of(at);
      bands[band].0 += 1;
      if i > 0 {
        gaps[band].push(wait);
      }
    }

    for (band, mut gaps) in bands.iter_mut().zip(gaps) {
      gaps.sort_unstable();
      band.1 = gaps.get(gaps.len().saturating_sub(1) / 2).copied();
    }

    Self { day, first, last, count: times.len() as i32, bands, times: (times.len() <= Self::LISTED).then_some(times) }
  }
}

impl Band {
  const STARTS: [i32; 5] = [DayTimetable::STARTS, 6 * 3600, 9 * 3600, 17 * 3600, 20 * 3600];

  fn of(secs: i32) -> usize {
    Self::STARTS.partition_point(|&start| start <= secs).saturating_sub(1)
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn opens_after_the_night() {
    let h = |h: f32| (h * 3600.0) as i32;
    let departures = [6.0, 7.0, 7.5, 12.0, 17.0, 21.0, 24.5].map(|at| (h(at), false));
    let day = DayTimetable::new(DayType::Workday, &departures);

    assert_eq!((day.first, day.last), (h(6.0), h(24.5)));
    assert_eq!(day.bands.map(|b| b.0), [0, 3, 1, 1, 2]);
    assert_eq!(day.bands.map(|b| b.1), [None, Some(h(0.5)), Some(h(4.5)), Some(h(5.0)), Some(h(3.5))]);
    assert_eq!(DayTimetable::normalize(h(0.5)), h(24.5));
  }
}
