/** Le sens d'un déplacement dans le site, sans rien savoir de l'écran ni de l'animation. */

export interface Place {
  path: string;
  /** Rang dans l'historique : il baisse quand on revient. */
  at: number;
  /** Les écrans ouverts sans changer d'adresse : une étape, un service à régler. */
  screens: string;
}

export type Move = "forward" | "back" | "fade";

const isTop = (path: string) => path.split("/").filter(Boolean).length < 2;

/** Comment passer d'un endroit à l'autre, ou `null` s'il n'y a rien à montrer. */
export function moveBetween(from: Place, to: Place): Move | null {
  const inOrder = to.at < from.at ? "back" : "forward";
  if (from.path === to.path) return from.screens === to.screens ? null : inOrder;
  // Un écran remplacé au premier niveau est une redirection.
  if (from.at === to.at && isTop(from.path)) return null;
  // Un détail est toujours à droite de sa liste, quel que soit le chemin pour y arriver.
  if (to.path.startsWith(`${from.path}/`)) return "forward";
  if (from.path.startsWith(`${to.path}/`)) return "back";
  return isTop(from.path) && isTop(to.path) ? "fade" : inOrder;
}
