-- Membres, réglage fin de leurs droits et sessions. Les dates sont en millisecondes depuis 1970.
CREATE TABLE members (
  id             TEXT    PRIMARY KEY,                  -- identifiant Discord
  username       TEXT    NOT NULL,
  display_name   TEXT    NOT NULL,
  role           TEXT    NOT NULL DEFAULT 'utilisateur' CHECK (role IN ('utilisateur', 'admonce', 'fullonce')),
  project_limit  INTEGER NOT NULL DEFAULT 5 CHECK (project_limit BETWEEN 0 AND 100),
  suspended_at   INTEGER,
  suspended_by   TEXT,                                 -- qui a coupé l'accès
  revision       TEXT    NOT NULL,                     -- change à chaque modification : détecte deux demandes simultanées
  created_at     INTEGER NOT NULL,
  last_login_at  INTEGER NOT NULL
) STRICT;

-- Écarts par rapport au rôle : 1 = droit ajouté, 0 = droit retiré. Sans ligne, le rôle décide.
CREATE TABLE member_permissions (
  member_id   TEXT    NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  permission  TEXT    NOT NULL,
  granted     INTEGER NOT NULL CHECK (granted IN (0, 1)),
  PRIMARY KEY (member_id, permission)
) STRICT;

-- Seule l'empreinte du jeton est gardée : une copie de la base ne permet pas de se connecter.
CREATE TABLE sessions (
  token_hash  TEXT    PRIMARY KEY,
  member_id   TEXT    NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  csrf_token  TEXT    NOT NULL,
  expires_at  INTEGER NOT NULL
) STRICT;

CREATE INDEX sessions_member ON sessions (member_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);
