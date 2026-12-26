import { createContext, type ReactNode, useContext, useLayoutEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/** Ce qui change sur un téléphone : la disposition des écrans. Les données et les règles restent communes. */

/** La même largeur que dans `styles.css`. */
const NARROW = matchMedia("(max-width: 820px)");

export function usePhone(): boolean {
  return useSyncExternalStore(
    (listener) => {
      NARROW.addEventListener("change", listener);
      return () => NARROW.removeEventListener("change", listener);
    },
    () => NARROW.matches,
  );
}

/** Le haut de l'écran : son titre, et où mène la flèche. `true` revient à l'écran d'avant. */
export interface Top {
  title: string;
  back?: string | true;
}

interface Frame {
  actions: HTMLElement | null;
  bar: HTMLElement | null;
  setTop: (top: Top | null) => void;
}

/** Les emplacements que la coquille du téléphone prête à la page affichée. */
export const FrameContext = createContext<Frame>({ actions: null, bar: null, setTop: () => {} });

/** Remplace le titre et la flèche de la coquille tant que l'écran est affiché. */
export function useTop(top: Top | null): void {
  const { setTop } = useContext(FrameContext);
  const title = top?.title;
  const back = top?.back;
  useLayoutEffect(() => {
    if (title === undefined) return;
    setTop(back === undefined ? { title } : { title, back });
    return () => setTop(null);
  }, [title, back, setTop]);
}

/** Les boutons en haut à droite de l'écran. */
export function TopActions({ children }: { children: ReactNode }) {
  const { actions } = useContext(FrameContext);
  return actions && createPortal(children, actions);
}

/** La barre collée en bas de l'écran, sous le pouce. */
export function BottomBar({ children }: { children: ReactNode }) {
  const { bar } = useContext(FrameContext);
  return bar && createPortal(<div className="pbar">{children}</div>, bar);
}
