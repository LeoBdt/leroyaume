-- Où tourne un projet : son hébergeur, et le compte qui s'en charge (celui du propriétaire, ou le compte commun).
ALTER TABLE projects ADD COLUMN host TEXT;                                -- vide : pas encore d'hébergeur
ALTER TABLE projects ADD COLUMN host_shared INTEGER NOT NULL DEFAULT 0;   -- 1 : sur le compte commun du Royaume
