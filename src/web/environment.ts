import { DOMAIN } from "./labels";

/** Tout ce qui n'est pas le vrai site s'annonce comme tel : en cas de doute, on prévient. */
export function environmentNotice(hostname: string): { name: string; text: string } | null {
  if (hostname === DOMAIN) return null;
  if (hostname === `preprod.${DOMAIN}`) {
    return { name: "Préprod", text: "Site d'essai : rien de ce que tu fais ici ne touche le vrai site." };
  }
  return { name: "Local", text: "Site lancé sur ta machine, avec des données d'essai." };
}

/** L'icône de l'onglet change aussi, pour ne pas confondre deux onglets ouverts côte à côte. */
export function markIcons(): void {
  for (const link of document.querySelectorAll<HTMLLinkElement>("link[rel~=icon], link[rel=apple-touch-icon]")) {
    link.href = link.href.replace("/icon.", "/icon-preprod.");
  }
}
