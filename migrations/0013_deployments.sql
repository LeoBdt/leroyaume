-- Ce qui tourne chez un hébergeur, et l'historique des déploiements. Aucune ligne de journal n'est gardée ici.

-- Le projet créé chez l'hébergeur. Il reste sur le compte où il a été créé.
CREATE TABLE hostings (
  project_id   TEXT    PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  host         TEXT    NOT NULL,
  member_id    TEXT,                               -- le compte qui le fait tourner ; vide : le compte commun du Royaume
  external_id  TEXT,                               -- vide tant que rien n'est créé chez l'hébergeur
  environment  TEXT,
  busy_until   INTEGER NOT NULL DEFAULT 0,         -- un lancement est en cours jusque-là
  checked_at   INTEGER NOT NULL DEFAULT 0          -- dernière lecture de l'état chez l'hébergeur
) STRICT;

ALTER TABLE services ADD COLUMN host_id TEXT;      -- le service chez l'hébergeur
ALTER TABLE services ADD COLUMN host_source TEXT;  -- dépôt et branche qui y sont branchés
ALTER TABLE services ADD COLUMN host_url TEXT;     -- son adresse chez l'hébergeur

CREATE TABLE deployments (
  id              TEXT    PRIMARY KEY,
  project_id      TEXT    NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  service_id      TEXT    NOT NULL REFERENCES services (id) ON DELETE CASCADE,
  external_id     TEXT    UNIQUE,                  -- vide tant que l'hébergeur ne l'a pas annoncé
  status          TEXT    NOT NULL CHECK (status IN ('waiting', 'building', 'deploying', 'ok', 'failed', 'removed')),
  actor_id        TEXT,                            -- vide : lancé chez l'hébergeur
  commit_id       TEXT,
  commit_message  TEXT,
  created_at      INTEGER NOT NULL,
  finished_at     INTEGER
) STRICT;

CREATE INDEX deployments_service ON deployments (service_id, created_at);
CREATE INDEX deployments_project ON deployments (project_id, created_at);
CREATE INDEX deployments_active ON deployments (status) WHERE status IN ('waiting', 'building', 'deploying');
