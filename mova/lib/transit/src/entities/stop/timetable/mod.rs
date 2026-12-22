use super::StopKey;
use crate::entities::line::{DayTimetable, Week};

use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;

mod repository;
pub use repository::Timetables;

///# GET <MOVA>/timetables?area=uy-mo
#[derive(Debug, Serialize, Deserialize)]
pub struct StopTimetable {
  pub id: StopKey,
  pub lines: Vec<LineTimetable>,
}

#[skip_serializing_none]
#[derive(Debug, Serialize, Deserialize)]
pub struct LineTimetable {
  pub provider: String,
  pub line: String,
  pub destination: Option<String>,
  #[serde(default, skip_serializing_if = "std::ops::Not::not")]
  pub origin: bool,
  pub days: Vec<DayTimetable>,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
struct Line {
  provider: String,
  line: String,
  destination: Option<String>,
}

impl LineTimetable {
  fn new(line: Line, mut week: Week) -> Self {
    let days = DayTimetable::week(&mut week);
    let all = week.iter().flatten();
    let starting = all.clone().filter(|(_, starts)| *starts).count();

    Self {
      origin: 2 * starting > all.count(),
      days,
      provider: line.provider,
      line: line.line,
      destination: line.destination,
    }
  }
}
