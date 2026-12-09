-- Reprise des données de l'ancienne version (kolis_web.db).
-- Chaque ligne source est archivée telle quelle (champs secrets masqués), avec le
-- résultat de la reprise et l'entité créée le cas échéant. La contrainte d'unicité
-- (source, table, identifiant) rend l'import idempotent. Archive immuable.
CREATE TABLE legacy_records (
  id              TEXT PRIMARY KEY,
  source          TEXT NOT NULL,
  source_table    TEXT NOT NULL,
  source_id       TEXT NOT NULL,
  payload         TEXT NOT NULL,
  payload_sha256  TEXT NOT NULL,
  outcome         TEXT NOT NULL CHECK (outcome IN ('IMPORTED','ARCHIVED_ONLY','SKIPPED')),
  target_type     TEXT,
  target_id       TEXT,
  note            TEXT,
  imported_at     TEXT NOT NULL,
  UNIQUE (source, source_table, source_id)
);
CREATE INDEX idx_legacy_records_target ON legacy_records(target_type, target_id);
CREATE TRIGGER legacy_records_no_update BEFORE UPDATE ON legacy_records BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_LEGACY_RECORD'); END;
CREATE TRIGGER legacy_records_no_delete BEFORE DELETE ON legacy_records BEGIN SELECT RAISE(ABORT, 'IMMUTABLE_LEGACY_RECORD'); END;
