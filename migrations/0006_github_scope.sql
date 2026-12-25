-- 1 : l'application GitHub a été autorisée sur tous les dépôts d'un compte, et pas seulement sur certains.
ALTER TABLE github_accounts ADD COLUMN all_repositories INTEGER NOT NULL DEFAULT 0 CHECK (all_repositories IN (0, 1));
