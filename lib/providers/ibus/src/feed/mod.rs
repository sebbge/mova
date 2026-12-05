mod posts;
use posts::Post;

use crate::api::{self, Route, RouteStop};
use crate::sdk::gtfs;
use crate::sdk::prelude::*;

use futures_util::{StreamExt, TryStreamExt};
use std::collections::{BTreeMap, HashMap};
use std::hash::{DefaultHasher, Hash, Hasher};

#[derive(Hash)]
pub struct Network {
  variants: Vec<Variant>,
}

#[derive(Hash)]
struct Variant {
  route: Route,
  stops: Vec<RouteStop>,
}

impl Network {
  const CONCURRENCY: usize = 6;
  /// Bumped when the grouping changes
  const RULES: u32 = 1;

  pub async fn fetch(client: &reqwest::Client, base: &str, tag: &str) -> Result<Self> {
    let routes = api::routes(client, base, tag).await?;
    let mut variants: Vec<Variant> = futures_util::stream::iter(routes)
      .map(|route| async move {
        let mut stops = api::route_stops(client, base, route.id, tag).await?;
        stops.sort_by_key(|s| s.stop_sequence);
        Ok::<_, Error>(Variant { route, stops })
      })
      .buffer_unordered(Self::CONCURRENCY)
      .try_collect()
      .await?;
    variants.sort_by_key(|v| v.route.id);
    Ok(Self { variants })
  }

  pub fn version(&self) -> String {
    let mut hasher = DefaultHasher::new();
    self.hash(&mut hasher);
    format!("{:x}+{}", hasher.finish(), Self::RULES)
  }

  /// Stops and the lines through them, no trips yet
  pub fn feed(&self, agency: gtfs::Agency) -> Result<Static> {
    let posts = Post::group(&self.variants);
    if posts.is_empty() {
      return Err(Error::External("iBus network came out without stops".into()));
    }

    let agency_id = agency.id;
    let mut feed = gtfs::Writer::default();
    feed.add(agency);
    for post in &posts {
      feed.add(gtfs::Stop { id: &post.id, name: &post.name, location: post.at });
    }

    let mut lines: BTreeMap<String, &str> = BTreeMap::new();
    for v in &self.variants {
      lines.entry(v.line()).or_insert(&v.route.long_name);
    }
    for (line, long_name) in &lines {
      feed.add(gtfs::Route { id: line, agency: agency_id, short_name: line, long_name });
    }

    let lines_by_stop: LinesByStop =
      posts.into_iter().map(|p| (p.id, p.lines.into_iter().collect())).collect::<HashMap<_, _>>();
    Ok(Static { gtfs: feed.finish()?, lines_by_stop: Some(lines_by_stop), ends: None })
  }
}

impl Variant {
  /// `L1`
  fn line(&self) -> String {
    let short = &self.route.short_name;
    format::line_name(short.strip_prefix('L').unwrap_or(short))
  }
}
