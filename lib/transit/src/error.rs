use crate::health::Reason;

#[derive(Debug)]
pub enum Error {
  Config(String),
  Database(sqlx::Error),
  External(String),
  Timeout,
  Unreachable,
  RateLimited,
  NotFound(String),
}
pub type Result<T> = std::result::Result<T, Error>;

impl Error {
  pub fn reason(&self) -> Option<Reason> {
    match self {
      Self::Timeout => Some(Reason::Timeout),
      Self::Unreachable => Some(Reason::Unreachable),
      Self::RateLimited => Some(Reason::RateLimited),
      Self::External(_) => Some(Reason::BadResponse),
      Self::Config(_) | Self::Database(_) | Self::NotFound(_) => None,
    }
  }
}

impl From<sqlx::Error> for Error {
  fn from(e: sqlx::Error) -> Self {
    Self::Database(e)
  }
}

impl From<crate::sdk::Error> for Error {
  fn from(e: crate::sdk::Error) -> Self {
    use crate::sdk::Error as Sdk;
    match e {
      Sdk::Config(msg) => Self::Config(msg),
      Sdk::External(msg) => Self::External(msg),
      Sdk::Timeout => Self::Timeout,
      Sdk::Unreachable => Self::Unreachable,
      Sdk::RateLimited => Self::RateLimited,
    }
  }
}
