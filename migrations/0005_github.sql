-- Compte GitHub relié par un membre, et dépôts qu'il peut mettre en ligne. Aucun jeton n'est gardé : la liste
-- est une copie, refaite à chaque actualisation.
CREATE TABLE github_accounts (
  member_id  TEXT    PRIMARY KEY REFERENCES members (id) ON DELETE CASCADE,
  github_id  INTEGER NOT NULL,
  login      TEXT    NOT NULL,
  complete   INTEGER NOT NULL CHECK (complete IN (0, 1)),   -- 0 : trop de dépôts, la liste est coupée
  synced_at  INTEGER NOT NULL
) STRICT;

CREATE TABLE github_repositories (
  member_id        TEXT    NOT NULL REFERENCES github_accounts (member_id) ON DELETE CASCADE,
  repository_id    INTEGER NOT NULL,                        -- ne change pas quand le dépôt est renommé
  installation_id  INTEGER NOT NULL,
  name             TEXT    NOT NULL COLLATE NOCASE,         -- « compte/dépôt »
  private          INTEGER NOT NULL CHECK (private IN (0, 1)),
  default_branch   TEXT    NOT NULL,
  PRIMARY KEY (member_id, repository_id)
) STRICT;

-- Vides : le dépôt a été saisi à la main, personne n'a prouvé y avoir accès.
ALTER TABLE projects ADD COLUMN repository_id INTEGER;
ALTER TABLE projects ADD COLUMN installation_id INTEGER;
