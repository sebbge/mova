use std::fmt;
use std::str::FromStr;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Region {
  Uy,
  UyAr,
  UyCa,
  UyCl,
  UyCo,
  UyDu,
  UyFd,
  UyFs,
  UyLa,
  UyMa,
  UyMo,
  UyPa,
  UyRn,
  UyRo,
  UyRv,
  UySa,
  UySj,
  UySo,
  UyTa,
  UyTt,
}

impl Region {
  pub const ALL: [Self; 20] = [
    Self::Uy,
    Self::UyAr,
    Self::UyCa,
    Self::UyCl,
    Self::UyCo,
    Self::UyDu,
    Self::UyFd,
    Self::UyFs,
    Self::UyLa,
    Self::UyMa,
    Self::UyMo,
    Self::UyPa,
    Self::UyRn,
    Self::UyRo,
    Self::UyRv,
    Self::UySa,
    Self::UySj,
    Self::UySo,
    Self::UyTa,
    Self::UyTt,
  ];

  pub const fn id(self) -> &'static str {
    match self {
      Self::Uy => "uy",
      Self::UyAr => "uy-ar",
      Self::UyCa => "uy-ca",
      Self::UyCl => "uy-cl",
      Self::UyCo => "uy-co",
      Self::UyDu => "uy-du",
      Self::UyFd => "uy-fd",
      Self::UyFs => "uy-fs",
      Self::UyLa => "uy-la",
      Self::UyMa => "uy-ma",
      Self::UyMo => "uy-mo",
      Self::UyPa => "uy-pa",
      Self::UyRn => "uy-rn",
      Self::UyRo => "uy-ro",
      Self::UyRv => "uy-rv",
      Self::UySa => "uy-sa",
      Self::UySj => "uy-sj",
      Self::UySo => "uy-so",
      Self::UyTa => "uy-ta",
      Self::UyTt => "uy-tt",
    }
  }

  /// `uy-mo` -> `mo`, `uy` -> `uy`
  pub fn slug(self) -> &'static str {
    let id = self.id();
    id.split_once('-').map_or(id, |(_, slug)| slug)
  }

  pub fn from_slug(slug: &str) -> Option<Self> {
    Self::ALL.into_iter().find(|r| r.slug() == slug)
  }

  pub const fn is_national(self) -> bool {
    matches!(self, Self::Uy)
  }
}

impl FromStr for Region {
  type Err = String;

  fn from_str(id: &str) -> Result<Self, Self::Err> {
    Self::ALL.into_iter().find(|r| r.id() == id).ok_or_else(|| format!("unknown region: {id}"))
  }
}

impl fmt::Display for Region {
  fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
    f.write_str(self.id())
  }
}

#[cfg(test)]
mod tests {
  use super::Region;
  use std::collections::HashSet;

  #[test]
  fn ids_and_slugs_roundtrip() {
    let mut slugs = HashSet::new();
    for region in Region::ALL {
      assert_eq!(region.id().parse(), Ok(region));
      assert_eq!(Region::from_slug(region.slug()), Some(region));
      assert!(!region.slug().contains('-'));
      assert!(slugs.insert(region.slug()));
    }
  }
}
