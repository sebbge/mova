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

  pub const fn name(self) -> &'static str {
    match self {
      Self::Uy => "Uruguay",
      Self::UyAr => "Artigas",
      Self::UyCa => "Canelones",
      Self::UyCl => "Cerro Largo",
      Self::UyCo => "Colonia",
      Self::UyDu => "Durazno",
      Self::UyFd => "Florida",
      Self::UyFs => "Flores",
      Self::UyLa => "Lavalleja",
      Self::UyMa => "Maldonado",
      Self::UyMo => "Montevideo",
      Self::UyPa => "Paysandú",
      Self::UyRn => "Río Negro",
      Self::UyRo => "Rocha",
      Self::UyRv => "Rivera",
      Self::UySa => "Salto",
      Self::UySj => "San José",
      Self::UySo => "Soriano",
      Self::UyTa => "Tacuarembó",
      Self::UyTt => "Treinta y Tres",
    }
  }

  /// `[[west, south], [east, north]]`
  pub const fn bounds(self) -> [[f64; 2]; 2] {
    match self {
      Self::Uy => [[-58.55, -35.1], [-53.1, -30.05]],
      Self::UyAr => [[-57.89, -31.083], [-55.99, -30.085]],
      Self::UyCa => [[-56.494, -34.88], [-55.393, -34.207]],
      Self::UyCl => [[-55.356, -33.029], [-53.182, -31.651]],
      Self::UyCo => [[-58.432, -34.476], [-56.983, -33.765]],
      Self::UyDu => [[-57.2, -33.507], [-55.006, -32.409]],
      Self::UyFd => [[-56.536, -34.426], [-55.098, -33.102]],
      Self::UyFs => [[-57.361, -33.985], [-56.396, -33.119]],
      Self::UyLa => [[-55.625, -34.636], [-54.129, -33.319]],
      Self::UyMa => [[-55.484, -35.032], [-54.464, -33.929]],
      Self::UyMo => [[-56.431, -34.938], [-56.017, -34.702]],
      Self::UyPa => [[-58.207, -32.596], [-56.238, -31.452]],
      Self::UyRn => [[-58.441, -33.441], [-56.547, -32.343]],
      Self::UyRo => [[-54.579, -34.802], [-53.369, -33.151]],
      Self::UyRv => [[-56.185, -32.11], [-54.452, -30.833]],
      Self::UySa => [[-58.083, -31.871], [-56.01, -30.742]],
      Self::UySj => [[-57.153, -34.784], [-56.342, -33.832]],
      Self::UySo => [[-58.495, -33.956], [-57.089, -33.0]],
      Self::UyTa => [[-56.684, -32.867], [-54.668, -31.231]],
      Self::UyTt => [[-55.159, -33.46], [-53.293, -32.697]],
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

  #[test]
  fn departments_within_the_country() {
    let [[west, south], [east, north]] = Region::Uy.bounds();
    for region in Region::ALL {
      let [[w, s], [e, n]] = region.bounds();
      assert!(w < e && s < n, "{region}");
      assert!(west <= w && east >= e && south <= s && north >= n, "{region}");
    }
  }
}
