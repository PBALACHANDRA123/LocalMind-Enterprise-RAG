CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  passages INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_owner ON documents(owner_id, created_at DESC);
CREATE TABLE IF NOT EXISTS passages (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS passages_owner ON passages(owner_id, document_id);
CREATE TABLE IF NOT EXISTS searches (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  question TEXT NOT NULL,
  hits INTEGER NOT NULL,
  asked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS searches_owner ON searches(owner_id, asked_at DESC);
