CREATE TABLE entries (
  r2_key TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  type TEXT,
  organization TEXT,
  position TEXT,
  created_at TEXT,
  updated_at TEXT,
  metadata TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata)),
  content_hash TEXT NOT NULL
);
CREATE INDEX idx_created_at ON entries(created_at);
CREATE INDEX idx_type_created_at ON entries(type, created_at);
CREATE INDEX idx_organization ON entries(organization);
