-- Kelid PdoStore schema for MySQL 5.7+/8.x and MariaDB 10.x. Idempotent.
-- k: key (binary, exact comparison); v: value (counter as decimal text, window as comma separated
-- ascending event times in ms, distinct set as comma separated sha256 hex digests); kind: 0
-- value/counter, 2 window, 3 distinct set; expires_at: absolute expiry in unix milliseconds
-- (store clock).
CREATE TABLE IF NOT EXISTS kelid_kv (
    k          VARBINARY(255) NOT NULL,
    v          MEDIUMBLOB     NOT NULL,
    kind       TINYINT        NOT NULL DEFAULT 0,
    expires_at BIGINT         NOT NULL,
    PRIMARY KEY (k),
    KEY kelid_kv_expires (expires_at)
) ENGINE=InnoDB;
