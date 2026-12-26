import { type AnchorHTMLAttributes, type MouseEvent, useSyncExternalStore } from "react";
import { isOutdated } from "./freshness";

/** Navigation sans rechargement, sur les adresses réelles du site. */

const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
/** Safari a déjà fait glisser la page sous le doigt : elle ne glisse pas une deuxième fois. */
let slid = false;
export const movedByBrowser = (): boolean => slid;
window.addEventListener("popstate", (event) => {
  slid = event.hasUAVisualTransition === true;
  notify();
  // Une fois l'écran dessiné : avant, il peut être trop court pour défiler jusque-là.
  queueMicrotask(() => scroller()?.scrollTo(0, places.get(rank()) ?? 0));
});

/** Le rang de l'écran dans l'historique, gardé avec lui, distingue un retour d'un aller. */
const rank = (): number => history.state?.at ?? 0;

/**
 * Sur ordinateur, la page défile dans ce bloc, et le navigateur n'en retient pas la position : on la garde par rang.
 * Sur téléphone, c'est la fenêtre qui défile, et il s'en occupe.
 */
const scroller = () => document.querySelector(".main");
const places = new Map<number, number>();
const keepPlace = () => places.set(rank(), scroller()?.scrollTop ?? 0);

/** Un nouvel écran s'ouvre par le haut. */
const toTop = () => {
  window.scrollTo(0, 0);
  scroller()?.scrollTo(0, 0);
};

export function navigate(path: string, replace = false): void {
  slid = false;
  keepPlace();
  history[replace ? "replaceState" : "pushState"]({ at: rank() + (replace ? 0 : 1) }, "", path);
  // Un remplacement suit une action, dont le message de réussite serait perdu.
  if (isOutdated() && !replace) {
    location.reload();
    return;
  }
  notify();
  toTop();
}

export function usePath(): string {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => location.pathname,
  );
}

/** L'endroit affiché, sous forme de texte pour se comparer : un `Place`. */
export function usePlace(): string {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => {
      const { at: _, ...screens } = history.state ?? {};
      return JSON.stringify({ path: location.pathname, at: rank(), screens: JSON.stringify(screens) });
    },
  );
}

/**
 * Un écran ouvert par-dessus la page sans changer d'adresse : une étape, un service à régler. Il vit dans
 * l'historique, donc le bouton retour du navigateur le referme.
 */
export function useScreen(name: string): [value: string | null, open: (value: string) => void, close: () => void] {
  const value = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (history.state as Record<string, string> | null)?.[name] ?? null,
  );
  const open = (next: string) => {
    slid = false;
    keepPlace();
    history.pushState({ ...history.state, at: rank() + 1, [name]: next }, "");
    notify();
    toTop();
  };
  return [value, open, () => history.back()];
}

export function Link({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const follow = (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={follow} {...rest} />;
}
