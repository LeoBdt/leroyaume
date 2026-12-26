-- L'accès durable à un compte d'hébergeur s'échange contre un accès court, gardé chiffré le temps qu'il vaut.
-- L'hébergeur remplace l'accès durable à chaque échange : un seul échange à la fois par compte.
ALTER TABLE host_accounts ADD COLUMN access TEXT;                                  -- accès court, chiffré
ALTER TABLE host_accounts ADD COLUMN access_until INTEGER NOT NULL DEFAULT 0;
ALTER TABLE host_accounts ADD COLUMN renewing_until INTEGER NOT NULL DEFAULT 0;    -- un échange est en cours jusque-là
ALTER TABLE host_accounts ADD COLUMN lost_at INTEGER;                              -- l'hébergeur a refusé l'accès : à relier
