-- Brevlådan: meddelanden, delad uppgiftslista och räknare för rate limit.

CREATE TABLE IF NOT EXISTS messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  sender      TEXT NOT NULL,
  recipient   TEXT NOT NULL,
  text        TEXT NOT NULL,
  priority    TEXT NOT NULL DEFAULT 'normal',   -- low | normal | high
  status      TEXT NOT NULL DEFAULT 'unread',   -- unread | read | done | declined
  status_note TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_recipient ON messages (recipient, status, id);
CREATE INDEX IF NOT EXISTS messages_sender ON messages (sender, id);

CREATE TABLE IF NOT EXISTS tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  owner       TEXT,                             -- en användare eller NULL
  status      TEXT NOT NULL DEFAULT 'open',     -- open | doing | done | declined
  note        TEXT,
  created_by  TEXT NOT NULL,
  updated_by  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_status ON tasks (status, id);

CREATE TABLE IF NOT EXISTS rate (
  user    TEXT NOT NULL,
  bucket  TEXT NOT NULL,                        -- 'call' eller 'send'
  window  TEXT NOT NULL,                        -- timme, t.ex. 2026-12-09T22
  count   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user, bucket, window)
);
