-- Déploiement à chaque push : ce que GitHub a annoncé et que le site n'a pas encore déployé.

ALTER TABLE projects ADD COLUMN wait_ci INTEGER NOT NULL DEFAULT 1 CHECK (wait_ci IN (0, 1));
ALTER TABLE services ADD COLUMN watch TEXT NOT NULL DEFAULT '';           -- dossiers surveillés, séparés par une virgule ; vide : tout le dépôt
ALTER TABLE deployments ADD COLUMN pushed INTEGER NOT NULL DEFAULT 0 CHECK (pushed IN (0, 1));

-- Une ligne par projet : un nouveau push remplace celui qui attendait.
CREATE TABLE pushes (
  project_id       TEXT    PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  installation_id  INTEGER NOT NULL,
  commit_id        TEXT    NOT NULL,
  pushed_at        INTEGER NOT NULL,
  state            TEXT    NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'blocked')),
  reason           TEXT,                                    -- ce qu'on attend, ou ce qui a bloqué
  next_at          INTEGER NOT NULL DEFAULT 0               -- pas de nouvel essai avant
) STRICT;

CREATE INDEX pushes_due ON pushes (next_at) WHERE state = 'waiting';
CREATE INDEX projects_repository ON projects (repository_id) WHERE repository_id IS NOT NULL;
