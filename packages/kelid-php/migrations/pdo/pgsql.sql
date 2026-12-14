-- Kelid PdoStore schema for PostgreSQL (9.5 or newer). Idempotent.
-- k: key; v: value (counter as decimal text, window as comma separated ascending event times in
-- ms, distinct set as comma separated sha256 hex digests); kind: 0 value/counter, 2 window,
-- 3 distinct set; expires_at: absolute expiry in unix milliseconds (store clock).
CREATE TABLE IF NOT EXISTS kelid_kv (
    k          VARCHAR(255) NOT NULL PRIMARY KEY,
    v          TEXT         NOT NULL,
    kind       SMALLINT     NOT NULL DEFAULT 0,
    expires_at BIGINT       NOT NULL
);
CREATE INDEX IF NOT EXISTS kelid_kv_expires ON kelid_kv (expires_at);
