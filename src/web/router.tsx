import { type AnchorHTMLAttributes, type MouseEvent, useSyncExternalStore } from "react";

/** Navigation sans rechargement, sur les adresses réelles du site. */

const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
window.addEventListener("popstate", notify);

export function navigate(path: string, replace = false): void {
  history[replace ? "replaceState" : "pushState"](null, "", path);
  notify();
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
    history.pushState({ ...history.state, [name]: next }, "");
    notify();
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
