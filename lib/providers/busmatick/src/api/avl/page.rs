use super::{Marker, unreadable};
use crate::sdk::prelude::*;

use chrono::{DateTime, Utc};
use futures_util::future::join_all;
use serde_json::{Map, Value};

//# GET <base>/mapa.php?linea= (guscapar), markers inlined in html
pub async fn markers(client: &reqwest::Client, base: &str, company: &'static str, tag: &str) -> Result<Vec<Marker>> {
  let url = format!("{base}/mapa.php");
  let index = http::fetch(client.get(&url), tag).await?.text().await?;
  let lines = lines(&index).inspect_err(unreadable(tag))?;

  let pages = join_all(lines.iter().map(|line| {
    let req = client.get(format!("{url}?linea={line}"));
    async move { Ok::<_, Error>(http::fetch(req, tag).await?.text().await?) }
  }))
  .await;

  let now = Utc::now();
  let mut markers = Vec::new();
  for page in pages.into_iter().flatten() {
    markers.extend(parse(&page, company, now).inspect_err(unreadable(tag))?);
  }
  Ok(markers)
}

fn lines(page: &str) -> Result<Vec<String>> {
  let Some(start) = page.find("name=\"linea\"") else {
    return Err(Error::External("mapa.php has no line selector".into()));
  };
  let select = &page[start..page[start..].find("</select>").map_or(page.len(), |end| start + end)];
  let values = select.split("value=\"").skip(1).filter_map(|rest| rest.split('"').next());
  Ok(values.map(str::trim).filter(|v| !v.is_empty()).map(str::to_string).collect())
}

fn parse(page: &str, company: &'static str, now: DateTime<Utc>) -> Result<Vec<Marker>> {
  let array = page.find("const omnibus").and_then(|at| page[at..].find('[').map(|open| at + open));
  let Some(array) = array else {
    return Err(Error::External("mapa.php has no `omnibus` array".into()));
  };
  let mut stream = serde_json::Deserializer::from_str(&page[array..]).into_iter::<Vec<Map<String, Value>>>();
  let markers = stream.next().transpose().map_err(|e| Error::External(format!("`omnibus` array: {e}")))?;
  Ok(markers.unwrap_or_default().iter().filter_map(|m| Marker::read(m, company, now)).collect())
}

#[cfg(test)]
mod tests {
  use super::{lines, parse};
  use chrono::{TimeZone, Utc};

  #[test]
  fn lists_selector_lines() {
    let page = r#"<select name="linea" id="linea"><option value=""> Seleccionar </option>
      <option value="27" > Línea 27 </option><option value="100G" > Línea 100G </option></select>
      <option value="x">"#;
    assert_eq!(lines(page).unwrap(), ["27", "100G"]);
    assert!(lines("<html></html>").is_err());
  }

  #[test]
  fn reads_inlined_markers() {
    let page = r#"<script> const omnibus = [{"lat":"-34.8435602","lon":"-55.2690305","id":"13","bus":"34",
      "fec":"04/12/2026","hor":"15:40:20","lin":"27","tra":"2","lnm":"Piriápolis - Pan de Azúcar",
      "p1c":"1827","p1n":"MTRO O DELFANTE","p2c":"2095","p2n":"VILARDEBÓ","ico":"d1o"}];
      omnibus.forEach(function(bus) {});</script>"#;
    let now = Utc.with_ymd_and_hms(2026, 12, 4, 18, 41, 0).unwrap();

    let bus = parse(page, "GUSCAPAR", now).unwrap().pop().unwrap().into_bus(|_, _| None);
    assert_eq!(bus.id, "GUSCAPAR:34");
    assert_eq!(bus.next_stop.map(|s| s.id).as_deref(), Some("2095"));
    assert!(parse("<script>const omnibus = [];</script>", "GUSCAPAR", now).unwrap().is_empty());
  }
}
