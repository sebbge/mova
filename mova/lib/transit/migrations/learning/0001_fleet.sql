-- line company, learned from buses in service
CREATE TABLE learning.line_companies (
    region   TEXT NOT NULL,
    provider TEXT NOT NULL,
    line     TEXT NOT NULL,
    company  TEXT NOT NULL,
    seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (region, provider, line, company)
);

-- none for shared lines (CE1)
CREATE VIEW learning.line_company AS
SELECT region, provider, line, min(company) AS company FROM (
    SELECT region, provider, line, company, seen_at,
           max(seen_at) OVER (PARTITION BY region, provider, line) AS newest
    FROM learning.line_companies
) c
WHERE seen_at > newest - INTERVAL '1 day'
GROUP BY region, provider, line
HAVING count(*) = 1;

CREATE TABLE learning.stop_passes (
    region    TEXT NOT NULL,
    provider  TEXT NOT NULL,
    stop_id   TEXT NOT NULL,
    stop_name TEXT NOT NULL,
    line      TEXT NOT NULL,
    geom      GEOGRAPHY(Point, 4326) NOT NULL,
    speed     REAL,
    seen_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_stop_passes_stop ON learning.stop_passes (region, provider, stop_id, seen_at DESC);

-- x, y in Coverage::CELL_DEG
CREATE TABLE learning.fleet_cells (
    provider TEXT     NOT NULL,
    x        INT      NOT NULL,
    y        INT      NOT NULL,
    days     SMALLINT NOT NULL DEFAULT 1,
    seen_on  DATE     NOT NULL,
    PRIMARY KEY (provider, x, y)
);

-- per physical bus, by claimant
CREATE TABLE learning.unit_claims (
    register   TEXT  NOT NULL,
    bus        TEXT  NOT NULL,
    claimant   TEXT  NOT NULL,
    features   JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (register, bus, claimant)
);
