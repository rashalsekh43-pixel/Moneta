ALTER TABLE users ADD COLUMN verified_at INTEGER;
CREATE TABLE email_actions(
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 purpose TEXT NOT NULL CHECK(purpose IN ('reset','verify')),
 digest TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL,
 PRIMARY KEY(user_id,purpose)
);
CREATE TRIGGER email_changed AFTER UPDATE OF email ON users
WHEN OLD.email != NEW.email BEGIN
 DELETE FROM email_actions WHERE user_id=NEW.id;
 UPDATE users SET verified_at=NULL WHERE id=NEW.id;
END;
CREATE TRIGGER invalidate_reset AFTER UPDATE OF password_hash ON users BEGIN
 DELETE FROM email_actions WHERE user_id=NEW.id AND purpose='reset';
END;
