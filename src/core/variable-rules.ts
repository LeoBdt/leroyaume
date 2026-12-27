/** Règles d'une variable d'environnement, communes au serveur et à l'interface. */

export const VARIABLE_MAX = 8_000;

/** Pourquoi ce nom est refusé, ou `null`. */
export function variableProblem(name: string): string | null {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(name))
    return "Lettres, chiffres et tirets bas, sans commencer par un chiffre.";
  // L'hébergeur remplit celles-là lui-même.
  if (/^RAILWAY_/i.test(name)) return "Les noms en RAILWAY_ sont réservés.";
  return null;
}
