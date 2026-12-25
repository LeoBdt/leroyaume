-- Réglages de déploiement d'un projet. Chaque colonne a une valeur par défaut : le code déjà en ligne, qui
-- ne les connaît pas, continue de créer des projets.
ALTER TABLE projects ADD COLUMN branch TEXT NOT NULL DEFAULT 'main';
ALTER TABLE projects ADD COLUMN build_command TEXT;                     -- vide : détectée automatiquement
ALTER TABLE projects ADD COLUMN always_on INTEGER NOT NULL DEFAULT 0 CHECK (always_on IN (0, 1));
ALTER TABLE projects ADD COLUMN auto_deploy INTEGER NOT NULL DEFAULT 1 CHECK (auto_deploy IN (0, 1));
ALTER TABLE projects ADD COLUMN previews INTEGER NOT NULL DEFAULT 1 CHECK (previews IN (0, 1));
ALTER TABLE projects ADD COLUMN announce INTEGER NOT NULL DEFAULT 1 CHECK (announce IN (0, 1));

UPDATE projects SET always_on = 1 WHERE kind IN ('api', 'bot');
