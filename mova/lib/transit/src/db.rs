use crate::{Error, Result};

use sqlx::ConnectOptions;
use sqlx::migrate::Migrator;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use std::time::Duration;

pub type Db = sqlx::PgPool;

pub struct Database {
  pub db: Db,
  pub tasks_db: Db,
}

impl Database {
  const SEARCH_PATH: &'static str = "sources,public";
  const SLOW_TASK: Duration = Duration::from_secs(30);

  pub async fn connect(url: &str) -> Result<Self> {
    let options = url.parse::<PgConnectOptions>()?.options([("search_path", Self::SEARCH_PATH)]);
    let db = PgPoolOptions::new().max_connections(10).connect_with(options.clone()).await?;
    for schema in Schema::all() {
      schema.migrate(&db).await?;
    }

    let options = options.log_slow_statements(tracing::log::LevelFilter::Warn, Self::SLOW_TASK);
    let tasks_db =
      PgPoolOptions::new().max_connections(4).acquire_slow_threshold(Self::SLOW_TASK).connect_lazy_with(options);
    Ok(Self { db, tasks_db })
  }
}

struct Schema {
  name: &'static str,
  migrator: Migrator,
}

impl Schema {
  fn all() -> [Self; 2] {
    [
      Self { name: "sources", migrator: sqlx::migrate!("migrations/sources") },
      Self { name: "learning", migrator: sqlx::migrate!("migrations/learning") },
    ]
  }

  async fn migrate(mut self, db: &Db) -> Result<()> {
    self.migrator.create_schema(self.name);
    self.migrator.dangerous_set_table_name(format!("{}._sqlx_migrations", self.name));
    self.migrator.run(db).await.map_err(|e| Error::Config(format!("{} migrations: {e}", self.name)))
  }
}
