// https://api.montevideo.gub.uy/apidocs/publictransport#/gtfs
// https://gtfs.org/
mod model;
mod times;
use model::LocalGtfs;

use futures_util::future::join_all;

#[derive(Debug, PartialEq)]
enum SyncStatus {
  UpToDate,
  Outdated { new: String, previous: Option<String> },
}

async fn check(state: &crate::Transit, provider: &str, feed: &dyn crate::sdk::feed::Feed) -> crate::Result<SyncStatus> {
  let new = feed.version().await?;
  let previous = LocalGtfs::version(&state.tasks_db, provider).await?;

  if previous.as_deref() == Some(new.as_str()) {
    return Ok(SyncStatus::UpToDate);
  }
  Ok(SyncStatus::Outdated { new, previous })
}

async fn sync(
  state: &crate::Transit,
  handle: &crate::sdk::provider::Provider,
  feed: &dyn crate::sdk::feed::Feed,
  version: &str,
) -> crate::Result<()> {
  use gtfs_structures::Gtfs;
  use std::io::Cursor;

  let provider = handle.id;

  // download
  let mut extras = feed.download().await?;
  let zip_bytes = std::mem::take(&mut extras.gtfs);
  let gtfs = tokio::task::spawn_blocking(move || Gtfs::from_reader(Cursor::new(zip_bytes)))
    .await
    .map_err(|e| crate::Error::External(format!("GTFS parse task panicked: {e}")))?
    .map_err(|e| crate::Error::External(format!("GTFS parse failed: {e}")))?;

  // this provider only
  LocalGtfs::replace_transaction(&state.tasks_db, &gtfs, version, handle, &state.priority(), feed, &extras).await?;

  // stop bearings, outside the transaction
  match crate::entities::stop::Stop::rebuild_bearings(&state.tasks_db, handle.authority, provider).await {
    Ok(n) => tracing::info!(rows = n, "[gtfs] stop bearings computed"),
    Err(e) => tracing::warn!(error = ?e, "[gtfs] stop bearing computation failed (non-fatal)"),
  }
  Ok(())
}

pub fn spawn_scheduler(state: crate::Transit) {
  tokio::spawn(async move {
    run_once(&state).await;

    loop {
      let wait = std::time::Duration::from_secs(state.cache.until_sync());

      tracing::info!("[gtfs] next check in {wait:?}");
      tokio::time::sleep(wait).await;
      run_once(&state).await;
    }
  });
}

async fn run_once(state: &crate::Transit) {
  state.health.begin_sync();

  let handles = state.handles();
  let feeds: Vec<_> = handles.iter().filter_map(|handle| Some((handle, handle.feed.as_deref()?))).collect();
  let checks = join_all(feeds.iter().map(|(handle, feed)| check(state, handle.id, *feed))).await;

  let mut synced = false;
  for ((handle, feed), status) in feeds.into_iter().zip(checks) {
    let provider = handle.id.to_string();
    let version = match status {
      Ok(SyncStatus::UpToDate) => {
        tracing::info!(provider, "[gtfs] up to date");
        continue;
      }
      Ok(SyncStatus::Outdated { new, previous }) => {
        tracing::info!(provider, new, previous = ?previous, "[gtfs] syncing");
        new
      }
      Err(e) => {
        tracing::error!(provider, "[gtfs] sync failed: {e:?}");
        continue;
      }
    };

    match sync(state, handle, feed, &version).await {
      Ok(()) => {
        state.cache.flush_region(handle.authority).await;
        state.gtfs_versions.write().await.insert(provider.clone(), version);
        synced = true;
        tracing::info!(provider, "[gtfs] check complete");
      }
      Err(e) => tracing::error!(provider, "[gtfs] sync failed: {e:?}"),
    }
  }

  if synced {
    // all providers, only after a change
    merge_physical_stops(state).await;
    state.synced.send_modify(|n| *n += 1);
  }

  tokio::join!(
    async {
      assign_terminals(state).await;
      assign_services(state).await;
      tokio::join!(warm_stop_lists(state), warm_catalog(state));
    },
    warm_timetables(state),
    warm_coverage(state),
  );

  if synced {
    state.web_rebuild().await;
  }
  state.health.end_sync();
}

/// Groups stops of one point, the leader keeps name and id
async fn merge_physical_stops(state: &crate::Transit) {
  use crate::entities::stop::Stop;

  match Stop::rebuild_clusters(&state.tasks_db, &state.priority()).await {
    Ok(n) => tracing::info!(stops = n, radius_m = Stop::SAME_STOP_M, "[stops] shared shelters clustered"),
    Err(e) => tracing::warn!(error = ?e, "[stops] couldn't cluster stops"),
  }

  match Stop::absorb_zonal_schedules(&state.tasks_db).await {
    Ok(n) => tracing::info!(schedules = n, radius_m = Stop::ZONAL_REACH_M, "[stops] zonal schedules distributed"),
    Err(e) => tracing::warn!(error = ?e, "[stops] couldn't distribute zonal schedules"),
  }

  match crate::entities::line::Variants::follow_absorbed(&state.tasks_db).await {
    Ok(n) => tracing::info!(stops = n, "[stops] absorbed variants follow their trips"),
    Err(e) => tracing::warn!(error = ?e, "[stops] couldn't update absorbed variants"),
  }
}

async fn assign_terminals(state: &crate::Transit) {
  use crate::entities::stop::Stop;

  match Stop::rebuild_terminals(&state.tasks_db).await {
    Ok(n) => tracing::info!(terminals = n, radius_m = Stop::TERMINAL_REACH_M, "[stops] terminal footprints assigned"),
    Err(e) => tracing::warn!(error = ?e, "[stops] couldn't assign terminal footprints"),
  }
}

async fn assign_services(state: &crate::Transit) {
  use crate::entities::stop::Stop;

  let handles = state.handles();
  let defaults: Vec<(&str, crate::sdk::provider::Service)> =
    handles.iter().map(|p| (p.id, p.profile.stops())).collect();
  let partial: Vec<&str> = handles.iter().filter(|p| p.profile.partial).map(|p| p.id).collect();
  match Stop::rebuild_services(&state.tasks_db, &defaults, &partial).await {
    Ok(n) => tracing::info!(stops = n, "[stops] services assigned"),
    Err(e) => tracing::warn!(error = ?e, "[stops] couldn't assign services"),
  }
}

async fn warm_timetables(state: &crate::Transit) {
  if let Err(e) = crate::entities::stop::StopTimetable::warm(&state.tasks_db, &state.cache, &state.timetables).await {
    tracing::warn!(error = ?e, "[timetables] couldn't build");
  }
}

async fn warm_catalog(state: &crate::Transit) {
  if let Err(e) = crate::entities::catalog::Catalog::warm(&state.tasks_db, &state.cache).await {
    tracing::warn!(error = ?e, "[catalog] couldn't count");
  }
}

async fn warm_coverage(state: &crate::Transit) {
  if let Err(e) = crate::entities::coverage::Coverage::warm(&state.tasks_db, &state.cache).await {
    tracing::warn!(error = ?e, "[coverage] couldn't build");
  }
}

/// Stop list precompressed ahead of the first visit
async fn warm_stop_lists(state: &crate::Transit) {
  use crate::entities::stop::Stop;

  // per department, as the map asks
  let areas = match Stop::areas(&state.tasks_db).await {
    Ok(areas) => areas,
    Err(e) => {
      tracing::warn!(error = ?e, "[stops] couldn't list areas");
      return;
    }
  };

  join_all(areas.iter().map(|area| async move {
    if let Err(e) = Stop::warm_list(&state.tasks_db, &state.cache, area).await {
      tracing::warn!(area = %area, error = ?e, "[stops] couldn't pre-warm list");
    }
  }))
  .await;
}
