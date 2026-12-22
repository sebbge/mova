use std::collections::BTreeMap;

pub(super) struct Company {
  slug: &'static str,
  names: &'static [&'static str],
}

impl Company {
  const ALL: [Self; 33] = [
    Self { slug: "cutcsa", names: &["CUTCSA"] },
    Self { slug: "come", names: &["COME"] },
    Self { slug: "ucot", names: &["UCOT"] },
    Self { slug: "coetc", names: &["COETC"] },
    Self { slug: "codeleste", names: &["CODELESTE"] },
    Self { slug: "rutasdelnorte", names: &["RUTAS DEL NORTE"] },
    Self { slug: "sanantonio", names: &["SAN ANTONIO"] },
    Self { slug: "zeballos", names: &["ZEBALLOS HERMANOS"] },
    Self { slug: "codesa", names: &["CODESA"] },
    Self { slug: "mdoturismo", names: &["MALDONADO TURISMO"] },
    Self { slug: "micro", names: &["MICRO"] },
    Self { slug: "guscapar", names: &["GUSCAPAR"] },
    Self { slug: "solantigua", names: &["SOL ANTIGUA"] },
    Self { slug: "salto", names: &["SALTO"] },
    Self { slug: "cita", names: &["CITA"] },
    Self { slug: "copsa", names: &["COPSA"] },
    Self { slug: "rutasdelplata", names: &["RUTAS DEL PLATA"] },
    Self { slug: "cot", names: &["COT"] },
    Self { slug: "turismar", names: &["TURISMAR", "BRUNO TI"] },
    Self { slug: "casanova", names: &["CASANOVA"] },
    Self { slug: "tpm", names: &["TALA-PANDO"] },
    Self { slug: "nunez", names: &["NUÑEZ T. Y T."] },
    Self { slug: "agenciacentral", names: &["AGENCIA CENTRAL"] },
    Self { slug: "chadre", names: &["CHADRE"] },
    Self { slug: "sabelin", names: &["SABELIN"] },
    Self { slug: "ega", names: &["EGA"] },
    Self { slug: "nossar", names: &["NOSSAR", "EXPRESO MINUANO"] },
    Self { slug: "copay", names: &["COPAY"] },
    Self { slug: "rutasdelsol", names: &["RUTAS DEL SOL"] },
    Self { slug: "tureste", names: &["TUR ESTE"] },
    Self { slug: "turil", names: &["TURIL"] },
    Self { slug: "elnorteno", names: &["EL NORTEÑO"] },
    Self { slug: "buquebus", names: &["BUQUEBUS"] },
  ];

  pub fn by_name() -> BTreeMap<&'static str, &'static str> {
    Self::ALL.iter().flat_map(|c| c.names.iter().map(|&name| (name, c.slug))).collect()
  }
}

#[cfg(test)]
mod tests {
  use super::Company;

  #[test]
  fn names_are_uppercase_and_unique() {
    let names = Company::by_name();
    assert_eq!(names.len(), Company::ALL.iter().map(|c| c.names.len()).sum::<usize>());
    assert!(names.keys().all(|n| *n == n.to_uppercase()));
  }
}
