// https://api.montevideo.gub.uy/apidocs/publictransport#/gtfs
// https://gtfs.org/
mod model;
mod times;
use model::LocalGtfs;

#[derive(Debug, PartialEq)]
enum SyncStatus {
  UpToDate,
  Synced(String),
}

async fn check_and_sync(
  state: &crate::Transit,
  handle: &crate::sdk::provider::Provider,
  feed: &dyn crate::sdk::feed::Feed,
) -> crate::Result<SyncStatus> {
  use gtfs_structures::Gtfs;
  use std::io::Cursor;

  let provider = handle.id;

  let new_version = feed.version().await?;
  let current_version = LocalGtfs::version(&state.tasks_db, provider).await?;

  if current_version.as_deref() == Some(new_version.as_str()) {
    return Ok(SyncStatus::UpToDate);
  }

  // download
  tracing::info!(provider, new = new_version, previous = ?current_version, "[gtfs] syncing");
  let mut extras = feed.download().await?;
  let zip_bytes = std::mem::take(&mut extras.gtfs);
  let gtfs = tokio::task::spawn_blocking(move || Gtfs::from_reader(Cursor::new(zip_bytes)))
    .await
    .map_err(|e| crate::Error::External(format!("GTFS parse task panicked: {e}")))?
    .map_err(|e| crate::Error::External(format!("GTFS parse failed: {e}")))?;

  // this provider only
  LocalGtfs::replace_transaction(&state.tasks_db, &gtfs, &new_version, handle, &state.priority(), feed, &extras)
    .await?;

  {
    // stop bearings, outside the transaction
    match sqlx::query(
      r#"
    UPDATE stops s
    SET bearing_rad = sub.rad
    FROM (SELECT DISTINCT ON (pairs.stop_id)
      pairs.stop_id,
      ST_Azimuth(s1.geom, s2.geom) AS rad
      FROM (SELECT stop_id, LEAD(stop_id) OVER (PARTITION BY variant_id ORDER BY stop_sequence) AS next_stop_id
        FROM variant_stops WHERE region = $1 AND provider = $2) pairs
          JOIN stops s1 ON s1.region = $1 AND s1.stop_id = pairs.stop_id
          JOIN stops s2 ON s2.region = $1 AND s2.stop_id = pairs.next_stop_id
        WHERE pairs.next_stop_id IS NOT NULL
          AND ST_Distance(s1.geom, s2.geom) > 0
        ORDER BY pairs.stop_id, pairs.next_stop_id
    ) sub WHERE s.region = $1 AND s.stop_id = sub.stop_id AND s.sources[1] = $2
    "#,
    )
    .bind(handle.authority.id())
    .bind(provider)
    .execute(&state.tasks_db)
    .await
    {
      Ok(r) => tracing::info!(rows = r.rows_affected(), "[gtfs] stop bearings computed"),
      Err(e) => tracing::warn!(error = %e, "[gtfs] stop bearing computation failed (non-fatal)"),
    }
  }

  Ok(SyncStatus::Synced(new_version))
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

/// Feeds sync independently
async fn run_once(state: &crate::Transit) {
  state.health.begin_sync();
  let mut synced = false;

  for handle in state.handles() {
    let Some(feed) = handle.feed.as_deref() else { continue };
    let provider = handle.id.to_string();

    match check_and_sync(state, &handle, feed).await {
      Ok(SyncStatus::Synced(version)) => {
        state.cache.flush_region(handle.authority).await;
        state.gtfs_versions.write().await.insert(provider.clone(), version);
        synced = true;
        tracing::info!(provider, "[gtfs] check complete");
      }
      Ok(SyncStatus::UpToDate) => tracing::info!(provider, "[gtfs] up to date"),
      Err(e) => tracing::error!(provider, "[gtfs] sync failed: {e:?}"),
    }
  }

  if synced {
    state.web_rebuild().await;

    // all providers, only after a change
    merge_physical_stops(state).await;
    state.synced.send_modify(|n| *n += 1);
  }

  // every time, outlines come from migrations
  assign_terminals(state).await;
  warm_stop_lists(state).await;
  state.health.end_sync();
}

/// Same shelter across providers (m)
const SAME_STOP_M: f64 = 31.0;

/// Max stop to terminal outline distance (m)
const TERMINAL_REACH_M: f64 = 50.0;

/// Groups stops of one point, the leader keeps name and id
async fn merge_physical_stops(state: &crate::Transit) {
  use crate::entities::stop::Stop;

  match Stop::rebuild_clusters(&state.tasks_db, &state.priority(), SAME_STOP_M).await {
    Ok(n) => tracing::info!(stops = n, radius_m = SAME_STOP_M, "[stops] shared shelters clustered"),
    Err(e) => tracing::warn!(error = ?e, "[stops] couldn't cluster stops"),
  }

  match Stop::absorb_zonal_schedules(&state.tasks_db, ZONAL_REACH_M).await {
    Ok(n) => tracing::info!(schedules = n, radius_m = ZONAL_REACH_M, "[stops] zonal schedules distributed"),
    Err(e) => tracing::warn!(error = ?e, "[stops] couldn't distribute zonal schedules"),
  }

  match crate::entities::line::Variants::follow_absorbed(&state.tasks_db).await {
    Ok(n) => tracing::info!(stops = n, "[stops] absorbed variants follow their trips"),
    Err(e) => tracing::warn!(error = ?e, "[stops] couldn't update absorbed variants"),
  }
}

/// Search radius for the real stop of a zone schedule (m)
const ZONAL_REACH_M: f64 = 80.0;

async fn assign_terminals(state: &crate::Transit) {
  use crate::entities::stop::Stop;

  match Stop::rebuild_terminals(&state.tasks_db, TERMINAL_REACH_M).await {
    Ok(n) => tracing::info!(terminals = n, radius_m = TERMINAL_REACH_M, "[stops] terminal footprints assigned"),
    Err(e) => tracing::warn!(error = ?e, "[stops] couldn't assign terminal footprints"),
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

  for area in areas {
    if let Err(e) = Stop::warm_list(&state.tasks_db, &state.cache, &area).await {
      tracing::warn!(area = %area, error = ?e, "[stops] couldn't pre-warm list");
    }
  }
}
