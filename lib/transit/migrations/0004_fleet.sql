-- line company, learned from buses in service
CREATE TABLE line_companies (
    region   TEXT NOT NULL,
    provider TEXT NOT NULL,
    line     TEXT NOT NULL,
    company  TEXT NOT NULL,
    seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (region, provider, line, company)
);

CREATE TABLE stop_passes (
    region    TEXT NOT NULL,
    provider  TEXT NOT NULL,
    stop_id   TEXT NOT NULL,
    stop_name TEXT NOT NULL,
    line      TEXT NOT NULL,
    geom      GEOGRAPHY(Point, 4326) NOT NULL,
    speed     REAL,
    seen_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_stop_passes_stop ON stop_passes (region, provider, stop_id, seen_at DESC);
