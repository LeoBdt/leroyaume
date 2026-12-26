/** Ce que chaque hébergeur sait faire. Le cœur ne passe que par ici et n'en connaît aucun par son nom. */

/** L'application du site chez l'hébergeur. */
export interface HostApp {
  clientId: string;
  clientSecret: string;
}

export interface Departure {
  redirectUri: string;
  state: string;
  verifier: string;
}

/** Le compte d'une personne, tel que l'hébergeur le décrit. */
export interface OpenedAccount {
  externalId: string;
  label: string;
  /** De quoi agir plus tard sur ce compte. Toujours chiffré avant d'être gardé. */
  token: string;
}

/** Un accès court, et l'accès durable qui remplace celui qu'on vient d'utiliser. */
export interface RenewedAccess {
  access: string;
  /** Durée de l'accès court, en secondes. */
  lifetime: number;
  token: string;
}

/** L'hébergeur ne veut plus de cet accès : la personne doit relier son compte de nouveau. */
export class AccessLost extends Error {}

export interface HostModule {
  name: string;
  /** Page de l'hébergeur où la personne se connecte et choisit ce qu'elle autorise. */
  authorizeUrl(app: HostApp, departure: Departure): Promise<string>;
  /** Échange le code reçu au retour contre un accès au compte. */
  openAccount(app: HostApp, departure: Omit<Departure, "state">, code: string): Promise<OpenedAccount>;
  /** Échange l'accès durable contre un accès court. Lève `AccessLost` si l'hébergeur le refuse pour de bon. */
  renew(app: HostApp, token: string): Promise<RenewedAccess>;
}
