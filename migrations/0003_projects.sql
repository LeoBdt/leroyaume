-- Projets des membres et leur équipe. Les dates sont en millisecondes depuis 1970.
CREATE TABLE projects (
  id           TEXT    PRIMARY KEY,
  name         TEXT    NOT NULL,
  description  TEXT    NOT NULL,
  kind         TEXT    NOT NULL CHECK (kind IN ('site', 'api', 'bot')),
  repository   TEXT,                                   -- « compte/dépôt » sur GitHub
  subdomain    TEXT    UNIQUE,                         -- reste pris tant que le projet est dans la corbeille
  private      INTEGER NOT NULL DEFAULT 0 CHECK (private IN (0, 1)),
  owner_id     TEXT    NOT NULL REFERENCES members (id),
  revision     TEXT    NOT NULL,                       -- change à chaque modification, équipe comprise
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  deleted_at   INTEGER                                 -- mis à la corbeille ; effacé pour de bon 7 jours après
) STRICT;

CREATE INDEX projects_owner ON projects (owner_id);
CREATE INDEX projects_deleted ON projects (deleted_at) WHERE deleted_at IS NOT NULL;

-- Équipe d'un projet, sans son propriétaire, qui est dans la table au-dessus.
CREATE TABLE project_members (
  project_id  TEXT    NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  member_id   TEXT    NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  role        TEXT    NOT NULL CHECK (role IN ('lecteur', 'contributeur', 'gerant')),
  added_at    INTEGER NOT NULL,
  PRIMARY KEY (project_id, member_id)
) STRICT;

CREATE INDEX project_members_member ON project_members (member_id);
