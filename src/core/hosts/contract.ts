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

/** L'hébergeur ne voit pas le dépôt : son application GitHub n'y est pas installée. */
export class RepositoryDenied extends Error {}
/** Trop de demandes sur ce compte : il faut attendre. */
export class HostBusy extends Error {}
/** Ce qu'on vise n'existe plus chez l'hébergeur, ou n'est plus ouvert au site. */
export class HostGone extends Error {}
/** L'hébergeur a compris et dit non : une limite de l'offre, le plus souvent. */
export class HostRefused extends Error {}

/** Le projet créé chez l'hébergeur. */
export interface Place {
  project: string;
  environment: string;
}

/** Ce qu'il faut mettre en ligne. */
export interface Plan {
  repository: string;
  branch: string;
  /** Vide : la racine du dépôt. */
  folder: string;
  /** Chemin d'un Dockerfile depuis `folder`, ou commande de build. Les deux vides : détecté par l'hébergeur. */
  dockerfile: string | null;
  buildCommand: string | null;
}

export type RunStatus = "waiting" | "building" | "deploying" | "ok" | "failed" | "removed";

/** Un déploiement, tel que l'hébergeur le décrit. */
export interface Run {
  id: string;
  status: RunStatus;
  commit: string | null;
  message: string | null;
  at: number;
  /** Éteinte, mais encore là : elle peut être rallumée. */
  paused: boolean;
}

/** Une variable d'environnement, sans sa valeur : aucun module ne la rend. */
export interface Variable {
  name: string;
  /** Dernier changement. */
  at: number;
}

export interface LogLine {
  at: number;
  text: string;
  error: boolean;
}

export type LogSource = "build" | "run";

/** `access` est toujours l'accès court du compte qui fait tourner le projet. */
export interface HostModule {
  name: string;
  /** Page GitHub où ouvrir un dépôt à l'application de l'hébergeur, si GitHub y est déjà relié. */
  installUrl: string;
  /** La même, qui relie aussi GitHub au besoin. Réservée au titulaire du compte : elle peut contenir son adresse. */
  githubUrl(access: string): Promise<string>;
  /** Page de l'hébergeur où la personne se connecte et choisit ce qu'elle autorise. */
  authorizeUrl(app: HostApp, departure: Departure): Promise<string>;
  /** Échange le code reçu au retour contre un accès au compte. */
  openAccount(app: HostApp, departure: Omit<Departure, "state">, code: string): Promise<OpenedAccount>;
  /** Échange l'accès durable contre un accès court. Lève `AccessLost` si l'hébergeur le refuse pour de bon. */
  renew(app: HostApp, token: string): Promise<RenewedAccess>;

  createPlace(access: string, name: string): Promise<Place>;
  createService(access: string, place: Place, name: string): Promise<string>;
  /** Règle la construction. Vient toujours avant `connect` ou `launch`. */
  configure(access: string, place: Place, service: string, plan: Plan): Promise<void>;
  /** Donne une adresse publique au service, et la renvoie sans `https://`. */
  expose(access: string, place: Place, service: string): Promise<string>;
  /** Branche le dépôt, ce qui lance un déploiement. Un push n'en lance pas d'autre. */
  connect(access: string, place: Place, service: string, plan: Plan): Promise<void>;
  /**
   * Déploie ce commit, ou sans commit la dernière version de la branche, et renvoie l'identifiant du déploiement. Coupe
   * d'abord le déploiement automatique de l'hébergeur, que quelqu'un a pu rallumer là-bas : le site est seul à décider.
   */
  launch(access: string, place: Place, service: string, commit: string | null): Promise<string>;
  /** Éteint une version en ligne, sans la perdre : `resume` la rallume telle quelle. L'état suit quelques secondes après. */
  pause(access: string, run: string): Promise<void>;
  resume(access: string, run: string): Promise<void>;
  /** Retire une version pour de bon. Le service, son adresse et ses réglages restent. */
  removeRun(access: string, run: string): Promise<void>;
  /** Les derniers déploiements de chaque service, en une seule demande. */
  readRuns(access: string, place: Place, services: readonly string[]): Promise<Map<string, Run[]>>;
  readLogs(access: string, run: string, source: LogSource): Promise<LogLine[]>;
  readVariables(access: string, place: Place, service: string): Promise<Variable[]>;
  /** Ajoute ou remplace, sans rien déployer. */
  setVariable(access: string, place: Place, service: string, name: string, value: string): Promise<void>;
  removeVariable(access: string, place: Place, service: string, name: string): Promise<void>;
  removeService(access: string, service: string): Promise<void>;
  removePlace(access: string, place: Place): Promise<void>;
}
