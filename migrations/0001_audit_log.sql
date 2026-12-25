-- Journal d'audit : une ligne par action qui modifie quelque chose (AGENTS.md, principe 5).
-- On n'y écrit jamais de secret ni de valeur de variable d'environnement.
CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actor_id    TEXT    NOT NULL,                       -- identifiant Discord du membre
  via_agent   TEXT,                                   -- nom du client MCP si l'action vient d'un agent
  action      TEXT    NOT NULL,                       -- par exemple « project.deploy »
  project_id  TEXT,
  outcome     TEXT    NOT NULL CHECK (outcome IN ('ok', 'refused', 'failed')),
  detail      TEXT                                    -- JSON sans donnée sensible
) STRICT;

CREATE INDEX audit_log_at ON audit_log (at);
CREATE INDEX audit_log_project ON audit_log (project_id, at);
CREATE INDEX audit_log_actor ON audit_log (actor_id, at);
