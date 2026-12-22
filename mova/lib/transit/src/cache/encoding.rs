/// Stored encodings, `Identity` is the raw body
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Encoding {
  Br,
  Gzip,
  Identity,
}

impl Encoding {
  pub const ALL: [Self; 3] = [Self::Identity, Self::Gzip, Self::Br];

  pub fn suffix(self) -> &'static str {
    match self {
      Self::Br => ":br",
      Self::Gzip => ":gz",
      Self::Identity => "",
    }
  }

  pub fn header(self) -> Option<&'static str> {
    match self {
      Self::Br => Some("br"),
      Self::Gzip => Some("gzip"),
      Self::Identity => None,
    }
  }

  /// Brotli first
  pub fn best(accept: Option<&str>) -> Self {
    let accept = accept.unwrap_or_default();
    let accepts = |token: &str| {
      accept.split(',').any(|part| {
        let mut it = part.split(';');
        let name = it.next().unwrap_or_default().trim();
        let refused = it.any(|p| p.trim().replace(' ', "") == "q=0");
        name.eq_ignore_ascii_case(token) && !refused
      })
    };

    if accepts("br") {
      Self::Br
    } else if accepts("gzip") {
      Self::Gzip
    } else {
      Self::Identity
    }
  }
}

#[derive(Debug, Clone, Copy)]
pub enum Effort {
  Max,
  Fast,
}

impl Effort {
  fn brotli(self) -> i32 {
    match self {
      Self::Max => 11,
      Self::Fast => 5,
    }
  }

  fn gzip(self) -> flate2::Compression {
    match self {
      Self::Max => flate2::Compression::best(),
      Self::Fast => flate2::Compression::default(),
    }
  }
}

impl Encoding {
  pub fn compress(self, body: &[u8], effort: Effort) -> std::io::Result<Vec<u8>> {
    use std::io::Write;

    match self {
      Encoding::Identity => Ok(body.to_vec()),
      Encoding::Gzip => {
        let mut out = flate2::write::GzEncoder::new(Vec::new(), effort.gzip());
        out.write_all(body)?;
        out.finish()
      }
      Encoding::Br => {
        let params = brotli::enc::BrotliEncoderParams { quality: effort.brotli(), ..Default::default() };
        let mut out = Vec::new();
        brotli::BrotliCompress(&mut std::io::Cursor::new(body), &mut out, &params)?;
        Ok(out)
      }
    }
  }
}

pub struct Packed {
  bodies: Vec<(Encoding, Vec<u8>)>,
}

impl Packed {
  pub async fn new<T: serde::Serialize + Send + 'static>(value: T, what: &str, effort: Effort) -> crate::Result<Self> {
    let panicked = |e: tokio::task::JoinError| crate::Error::External(format!("{what} packing panicked: {e}"));

    let json = tokio::task::spawn_blocking(move || serde_json::to_vec(&value))
      .await
      .map_err(panicked)?
      .map_err(|e| crate::Error::External(format!("couldn't serialize {what}: {e}")))?;

    let json = std::sync::Arc::new(json);
    let tasks = Encoding::ALL.map(|enc| {
      let json = json.clone();
      tokio::task::spawn_blocking(move || enc.compress(&json, effort).map(|body| (enc, body)))
    });
    let mut bodies = Vec::with_capacity(tasks.len());
    for task in tasks {
      let body = task.await.map_err(panicked)?;
      bodies.push(body.map_err(|e| crate::Error::External(format!("couldn't compress {what}: {e}")))?);
    }
    Ok(Self { bodies })
  }

  pub fn size(&self, enc: Encoding) -> usize {
    self.body(enc).len()
  }

  pub fn token(&self) -> String {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut hasher = DefaultHasher::new();
    self.body(Encoding::Identity).hash(&mut hasher);
    format!("{:016x}", hasher.finish())
  }

  pub fn body(&self, enc: Encoding) -> &[u8] {
    self.bodies.iter().find_map(|(e, b)| (*e == enc).then_some(b.as_slice())).unwrap_or_default()
  }

  pub fn take(self, enc: Encoding) -> crate::Result<Vec<u8>> {
    self
      .bodies
      .into_iter()
      .find_map(|(e, bytes)| (e == enc).then_some(bytes))
      .ok_or_else(|| crate::Error::External("missing requested encoding variant".into()))
  }
}

//- cache
impl super::Cache {
  fn packed_key(key: &str, enc: Encoding) -> String {
    format!("{key}{}", enc.suffix())
  }

  pub async fn get_packed<F>(&self, key: &str, enc: Encoding, flight: &str, warm: F) -> crate::Result<Vec<u8>>
  where
    F: Future<Output = crate::Result<Packed>>,
  {
    let key = Self::packed_key(key, enc);
    if let Some(bytes) = self.get_bytes(&key).await {
      return Ok(bytes);
    }
    let _flight = self.flight(flight).await;
    if let Some(bytes) = self.get_bytes(&key).await {
      return Ok(bytes);
    }
    warm.await?.take(enc)
  }

  pub async fn set_packed(&self, key: &str, packed: &Packed, ttl: u64) {
    for (enc, bytes) in &packed.bodies {
      self.set_bytes(&Self::packed_key(key, *enc), bytes, ttl).await;
    }
  }
}
