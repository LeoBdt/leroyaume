-- L'accès demandé à Railway permet maintenant de supprimer un projet. Un compte relié avant ne l'a pas : il est à
-- relier de nouveau.
UPDATE host_accounts SET lost_at = unixepoch() * 1000, access = NULL, access_until = 0 WHERE lost_at IS NULL;
