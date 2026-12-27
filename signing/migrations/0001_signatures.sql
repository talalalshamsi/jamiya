-- Dedicated database; never bind production INCIRA/HUB/MY HOME data here.
CREATE TABLE IF NOT EXISTS jamiya_signatures (
  id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL,
  invite_cipher TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  response_cipher TEXT,
  signed_at INTEGER,
  revoked_at INTEGER,
  CHECK ((response_cipher IS NULL AND signed_at IS NULL) OR (response_cipher IS NOT NULL AND signed_at IS NOT NULL)),
  CHECK (signed_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX IF NOT EXISTS jamiya_signatures_expiry ON jamiya_signatures(expires_at);
