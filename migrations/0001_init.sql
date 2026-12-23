CREATE TABLE predictions (id INTEGER PRIMARY KEY, made_at INTEGER NOT NULL, method TEXT NOT NULL, inputs TEXT NOT NULL, result TEXT NOT NULL);
CREATE INDEX predictions_time ON predictions(made_at);
-- Old predictions can never be rewritten or removed.
CREATE TRIGGER predictions_no_update BEFORE UPDATE ON predictions BEGIN SELECT RAISE(ABORT,'predictions are append-only'); END;
CREATE TRIGGER predictions_no_delete BEFORE DELETE ON predictions BEGIN SELECT RAISE(ABORT,'predictions are append-only'); END;
CREATE TABLE sources (name TEXT PRIMARY KEY, last_try INTEGER, last_ok INTEGER, error TEXT);
CREATE TABLE forecast (id INTEGER PRIMARY KEY CHECK(id=1), run INTEGER NOT NULL, fetched_at INTEGER NOT NULL, steps TEXT NOT NULL);
CREATE TABLE reports (id INTEGER PRIMARY KEY, created_at INTEGER NOT NULL, observed_at INTEGER NOT NULL, zone TEXT NOT NULL, sky TEXT NOT NULL, pm25 REAL, deleted INTEGER NOT NULL DEFAULT 0);
CREATE INDEX reports_time ON reports(observed_at);
CREATE TABLE rate (k TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX rate_k ON rate(k, at);
CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT);
