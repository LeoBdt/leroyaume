-- Services d'un projet : chaque programme mis en ligne depuis son dépôt, avec sa propre adresse.
CREATE TABLE services (
  id             TEXT    PRIMARY KEY,
  project_id     TEXT    NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  position       INTEGER NOT NULL,
  name           TEXT    NOT NULL COLLATE NOCASE,
  kind           TEXT    NOT NULL CHECK (kind IN ('site', 'api', 'bot')),
  folder         TEXT    NOT NULL DEFAULT '',             -- vide : la racine du dépôt
  build_command  TEXT,                                    -- commande ou Dockerfile ; vide : détectée automatiquement
  always_on      INTEGER NOT NULL CHECK (always_on IN (0, 1)),
  subdomain      TEXT    UNIQUE,                          -- reste pris tant que le projet est dans la corbeille
  UNIQUE (project_id, name)
) STRICT;

INSERT INTO services (id, project_id, position, name, kind, build_command, always_on, subdomain)
SELECT id, id, 0, kind, kind, build_command, always_on, subdomain FROM projects;

-- Révision du projet pour laquelle ses services sont à jour. Pendant une mise en ligne, la version précédente
-- écrit encore ces réglages dans la table des projets, sans toucher à cette colonne : l'écart se voit, et le
-- site recopie alors ces réglages.
ALTER TABLE projects ADD COLUMN services_revision TEXT;
UPDATE projects SET services_revision = revision;
