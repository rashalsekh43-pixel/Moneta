CREATE TABLE plans (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('goal','bill')),
  title TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  saved_cents INTEGER NOT NULL DEFAULT 0 CHECK(saved_cents >= 0),
  category TEXT,
  start_date TEXT,
  next_date TEXT
);
CREATE INDEX plans_owner ON plans(user_id, next_date);
