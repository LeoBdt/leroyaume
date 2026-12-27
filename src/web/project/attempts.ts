/**
 * L'hébergeur ne prévient pas quand un dépôt lui est ouvert. Au retour de la personne, on réessaie donc aussitôt, puis
 * de moins en moins souvent, et on s'arrête.
 */
export const PAUSES = [0, 3_000, 8_000, 20_000];

/** `attempt` renvoie `true` quand il n'y a plus rien à attendre. Renvoie de quoi tout arrêter. */
export function insist(attempt: () => Promise<boolean>, onGiveUp: () => void, pauses = PAUSES): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = (index: number) => {
    const pause = pauses[index];
    if (pause === undefined) {
      onGiveUp();
      return;
    }
    timer = setTimeout(async () => {
      const done = await attempt();
      if (!done && !stopped) run(index + 1);
    }, pause);
  };
  run(0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

const MINUTE = 60_000;
/** Attente avant de relire l'état : court au début d'un déploiement, long quand rien ne bouge. */
export function watchPause(active: boolean, since: number): number {
  if (!active) return MINUTE;
  return since < MINUTE ? 5_000 : 10_000;
}
