use super::{Fields, Marker, unreadable};
use crate::sdk::prelude::*;

use chrono::{DateTime, Utc};
use std::borrow::Cow;

//# GET <base>/avl.xml (ISO-8859-1)
pub async fn markers(client: &reqwest::Client, base: &str, company: &'static str, tag: &str) -> Result<Vec<Marker>> {
  let res = http::fetch(client.get(format!("{base}/avl.xml")), tag).await?;
  parse(&http::bytes(res, tag).await?, company, Utc::now()).inspect_err(unreadable(tag))
}

fn parse(bytes: &[u8], company: &'static str, now: DateTime<Utc>) -> Result<Vec<Marker>> {
  let text: String = bytes.iter().map(|&b| b as char).collect();
  let Some(start) = text.find("<list") else {
    return Err(Error::External("avl.xml has no <list> root".into()));
  };

  let blocks = text[start..].split("<marker>").skip(1).filter_map(|block| block.split("</marker>").next());
  Ok(blocks.filter_map(|block| Marker::read(&Block(block), company, now)).collect())
}

struct Block<'a>(&'a str);

impl Fields for Block<'_> {
  fn field(&self, name: &str) -> Option<Cow<'_, str>> {
    let open = format!("<{name}>");
    let start = self.0.find(&open)? + open.len();
    let rest = &self.0[start..];
    Some(Cow::Borrowed(rest[..rest.find('<')?].trim()))
  }
}
