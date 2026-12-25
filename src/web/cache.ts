/**
 * Dernières réponses du serveur, gardées tant que la page est ouverte. Un écran déjà lu s'affiche tout de suite,
 * puis se met à jour. Se déconnecter recharge la page, donc rien ne passe d'une personne à l'autre.
 */
const known = new Map<string, unknown>();
const pending = new Map<string, Promise<unknown>>();

export const lastKnown = <T>(key: string): T | null => (known.get(key) as T | undefined) ?? null;

/** Relit auprès du serveur. Si une lecture plus récente est partie entre-temps, c'est elle qui compte. */
export function refresh<T>(key: string, read: () => Promise<T>): Promise<T> {
  const mine: Promise<T> = read().then(
    (value) => {
      const latest = pending.get(key);
      if (latest !== mine) return (latest as Promise<T> | undefined) ?? lastKnown<T>(key) ?? value;
      pending.delete(key);
      known.set(key, value);
      return value;
    },
    (error) => {
      if (pending.get(key) === mine) pending.delete(key);
      throw error;
    },
  );
  pending.set(key, mine);
  return mine;
}

/** Comme `refresh`, mais se joint à une lecture déjà en route. */
export const arrive = <T>(key: string, read: () => Promise<T>): Promise<T> =>
  (pending.get(key) as Promise<T> | undefined) ?? refresh(key, read);
