ALTER TABLE transactions ADD COLUMN wallet TEXT NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN payment TEXT NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN clock TEXT NOT NULL DEFAULT '';
CREATE TABLE wallets (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL, kind TEXT NOT NULL, opening INTEGER NOT NULL, color TEXT NOT NULL,
 archived INTEGER NOT NULL DEFAULT 0, UNIQUE(user_id,name)
);
CREATE TABLE transfers (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source TEXT NOT NULL, destination TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents>0), day TEXT NOT NULL
);
CREATE INDEX transfer_owner ON transfers(user_id,day);
CREATE TABLE goal_history (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 goal TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
 delta INTEGER NOT NULL, recorded INTEGER NOT NULL
);
CREATE TRIGGER record_progress AFTER UPDATE OF saved_cents ON plans
WHEN NEW.saved_cents != OLD.saved_cents BEGIN
 INSERT INTO goal_history VALUES(NEW.user_id,NEW.id,NEW.saved_cents-OLD.saved_cents,unixepoch());
END;
