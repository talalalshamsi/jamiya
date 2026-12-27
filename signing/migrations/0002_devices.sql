-- Same dedicated Jamiya database only. One row per linked owner device.
-- Holds a hash of the device token and a short owner-chosen label; no member data.
CREATE TABLE IF NOT EXISTS jamiya_devices (
  id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);
