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

export interface HostModule {
  name: string;
  /** Page de l'hébergeur où la personne se connecte et choisit ce qu'elle autorise. */
  authorizeUrl(app: HostApp, departure: Departure): Promise<string>;
  /** Échange le code reçu au retour contre un accès au compte. */
  openAccount(app: HostApp, departure: Omit<Departure, "state">, code: string): Promise<OpenedAccount>;
}
