mod posts;
use posts::Post;

use crate::api::{self, Route, RouteShape, RouteStop};
use crate::sdk::feed::Variant as Declared;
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
  shape: RouteShape,
}

impl Network {
  const CONCURRENCY: usize = 6;
  /// Bumped when the grouping changes
  const RULES: u32 = 3;

  pub async fn fetch(client: &reqwest::Client, base: &str, tag: &str) -> Result<Self> {
    let routes = api::routes(client, base, tag).await?;
    let mut variants: Vec<Variant> = futures_util::stream::iter(routes)
      .map(|route| async move {
        let stops = api::route_stops(client, base, route.id, tag).await?;
        let shape = api::route_shape(client, base, route.id, tag).await?;
        Ok::<_, Error>(Variant::new(route, stops, shape))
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

    let ids: Vec<String> = self.variants.iter().map(|v| v.route.id.to_string()).collect();
    for (v, id) in self.variants.iter().zip(&ids) {
      for (sequence, location) in v.shape.points().enumerate() {
        feed.add(gtfs::ShapePoint { shape: id, location, sequence });
      }
    }

    let mut calls: HashMap<u32, Vec<(usize, &str)>> = HashMap::new();
    for post in &posts {
      for &(variant, position) in &post.calls {
        calls.entry(variant).or_default().push((position, &post.id));
      }
    }
    let variants = self.variants.iter().zip(ids).map(|(v, id)| {
      let mut stops = calls.remove(&v.route.id).unwrap_or_default();
      stops.sort_unstable();
      let (origin, destination) = v.ends();
      Declared {
        route: v.line(),
        direction: self.direction(v),
        origin: origin.map(str::to_owned),
        destination: destination.to_owned(),
        stops: stops.into_iter().map(|(_, post)| post.to_owned()).collect(),
        shape: Some(id.clone()),
        id,
      }
    });
    let variants = variants.collect();

    let lines_by_stop: LinesByStop =
      posts.into_iter().map(|p| (p.id, p.lines.into_iter().collect())).collect::<HashMap<_, _>>();
    Ok(Static { gtfs: feed.finish()?, variants, lines_by_stop: Some(lines_by_stop), ends: None })
  }

  fn direction(&self, variant: &Variant) -> u8 {
    let line = variant.line();
    let first = self.variants.iter().find(|v| v.line() == line).and_then(|v| v.ends().0);
    match (first, variant.ends().0) {
      (Some(a), Some(b)) if key(a) != key(b) => 1,
      _ => 0,
    }
  }
}

impl Variant {
  fn new(route: Route, mut stops: Vec<RouteStop>, shape: RouteShape) -> Self {
    stops.sort_by_key(|s| s.stop_sequence);
    Self { route, stops, shape }
  }

  /// `L1`
  fn line(&self) -> String {
    let short = &self.route.short_name;
    format::line_name(short.strip_prefix('L').unwrap_or(short))
  }

  /// "A - B (por C)"
  fn ends(&self) -> (Option<&str>, &str) {
    let name = self.route.long_name.as_str();
    match name.split_once(" - ") {
      Some((origin, destination)) => (Some(origin.trim()), destination.trim()),
      None => (None, name.trim()),
    }
  }
}

fn key(name: &str) -> String {
  name.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_uppercase).collect()
}
