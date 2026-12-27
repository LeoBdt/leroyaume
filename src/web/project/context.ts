import type { ProjectSettings } from "../../core/projects";
import type { Member, MemberSummary, Project, ProjectDetails, Service } from "../api";

/** Ce que reçoit chaque onglet d'un projet. */
export interface Context {
  details: ProjectDetails;
  /** Les réglages, que seule l'équipe reçoit. */
  settings: ProjectSettings;
  /** Le service affiché dans les onglets qui n'en montrent qu'un. */
  service: Service;
  onService: (id: string) => void;
  me: Member;
  members: MemberSummary[];
  projects: Project[];
  busy: boolean;
  /** Exécute une action puis relit le projet. Un texte rendu par l'action est un avertissement, montré à la place de `done`. */
  act: (action: () => Promise<unknown>, done?: string) => Promise<boolean>;
}

export const NOUNS = {
  site: { the: "le site", The: "Le site" },
  api: { the: "l'API", The: "L'API" },
  bot: { the: "le bot", The: "Le bot" },
} as const;
