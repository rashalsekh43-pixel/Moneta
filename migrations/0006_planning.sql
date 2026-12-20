ALTER TABLE plans ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN priority TEXT NOT NULL DEFAULT 'Normal';
ALTER TABLE plans ADD COLUMN target_day TEXT;
ALTER TABLE plans ADD COLUMN contribution INTEGER NOT NULL DEFAULT 0;
CREATE TABLE trackers(
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('loan','group','challenge','limit')),
 title TEXT NOT NULL, details TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX tracker_owner ON trackers(user_id,kind);
