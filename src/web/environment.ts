import { DOMAIN } from "./labels";

/** Le logo et l'icône de l'onglet sont bleus sur le vrai site, rouges partout ailleurs. */
export const isProduction = (hostname: string) => hostname === DOMAIN;

export const LOGO_BACKGROUND = isProduction(globalThis.location?.hostname) ? "#4a90e2" : "#bf3529";

export function markIcons(): void {
  if (isProduction(location.hostname)) return;
  for (const link of document.querySelectorAll<HTMLLinkElement>(
    "link[rel~=icon], link[rel=apple-touch-icon], link[rel=manifest]",
  )) {
    link.href = link.href.replace(/\/(icon|manifest)\./, "/$1-preprod.");
  }
}
