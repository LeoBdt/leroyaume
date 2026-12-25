-- Où lire la photo Discord d'un membre, relevé à sa connexion. Vide : pas de photo, ou pas encore reconnecté.
ALTER TABLE members ADD COLUMN avatar TEXT;

-- Icône d'un projet, à part : la liste des projets se lit sans charger les images.
CREATE TABLE project_icons (
  project_id  TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  version     TEXT NOT NULL,                             -- change avec l'image : le navigateur garde l'ancienne sinon
  image       BLOB NOT NULL                              -- PNG carré, redessiné par le navigateur
) STRICT;
