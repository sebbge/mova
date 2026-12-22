use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use std::collections::{HashMap, HashSet};

pub mod bus;
pub mod catalog;
pub mod coverage;
pub mod line;
pub mod place;
pub mod service_day;
pub mod stop;
pub mod unit;
