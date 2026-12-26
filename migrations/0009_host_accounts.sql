-- Comptes d'hébergeur reliés au site : un par membre, et un en commun. L'accès est chiffré, et sa clé n'est pas
-- dans la base : une copie de la base ne permet pas de s'en servir.
CREATE TABLE host_accounts (
  id           TEXT    PRIMARY KEY,
  host         TEXT    NOT NULL,
  member_id    TEXT    REFERENCES members (id) ON DELETE CASCADE,  -- vide : le compte commun du Royaume
  external_id  TEXT    NOT NULL,                                   -- identifiant chez l'hébergeur
  label        TEXT    NOT NULL,
  token        TEXT    NOT NULL,                                   -- chiffré
  linked_by    TEXT    NOT NULL,
  linked_at    INTEGER NOT NULL
) STRICT;

CREATE UNIQUE INDEX host_accounts_personal ON host_accounts (host, member_id) WHERE member_id IS NOT NULL;
CREATE UNIQUE INDEX host_accounts_shared ON host_accounts (host) WHERE member_id IS NULL;
