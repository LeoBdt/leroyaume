/**
 * Un onglet ouvert garde le code reçu à son ouverture. Chaque réponse du serveur dit quelle version est en ligne :
 * si elle a changé, le prochain changement de page recharge le site. Jamais avant, pour ne pas perdre une saisie.
 */

let outdated = false;
export const isOutdated = (): boolean => outdated;

export function noteVersion(response: Response, current: string = import.meta.env.VITE_COMMIT): void {
  const online = response.headers.get("X-Site-Commit");
  if (online) outdated = online !== current;
}

/** En revenant sur l'onglet, demande la version en ligne : une page déjà chargée n'a rien d'autre à demander. */
export function watchVersion(): void {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || outdated) return;
    // Sans réseau, on garde la version ouverte.
    fetch("/", { method: "HEAD", cache: "no-store" }).then(
      (response) => noteVersion(response),
      () => {},
    );
  });
}
