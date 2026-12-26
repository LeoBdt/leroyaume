import {
  createContext,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useSyncExternalStore,
} from "react";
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

/** Réserve sous le contenu la place de ce qui est fixé en bas de l'écran. */
export function useFoot(foot: HTMLElement | null): void {
  useEffect(() => {
    if (!foot) return;
    const root = document.documentElement;
    const size = new ResizeObserver(() => root.style.setProperty("--foot", `${foot.offsetHeight}px`));
    size.observe(foot);
    return () => {
      size.disconnect();
      root.style.removeProperty("--foot");
    };
  }, [foot]);
}

/** Le haut de l'écran : son titre, et où mène la flèche. `true` revient à l'écran d'avant. */
export interface Top {
  title: string;
  back?: string | true;
}

interface Frame {
  head: HTMLElement | null;
  actions: HTMLElement | null;
  bar: HTMLElement | null;
  setTop: (top: Top | null) => void;
}

/** Les emplacements que la coquille du téléphone prête à la page affichée. */
export const FrameContext = createContext<Frame>({ head: null, actions: null, bar: null, setTop: () => {} });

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

/** La personne ou le projet affiché, à la place du titre : il reste visible quand la page défile. */
export function TopIdentity({ children }: { children: ReactNode }) {
  const { head } = useContext(FrameContext);
  return head && createPortal(<div className="who-top">{children}</div>, head);
}

/** Les boutons en haut à droite de l'écran. */
export function TopActions({ children }: { children: ReactNode }) {
  const { actions } = useContext(FrameContext);
  return actions && createPortal(children, actions);
}

/** Appuyer sur la barre ne quitte pas le champ : sinon elle bougerait sous le doigt avant de recevoir l'appui. */
const keepField = (event: MouseEvent) => event.preventDefault();

/** L'appui reçu, on quitte le champ pour fermer le clavier et laisser voir le résultat. */
const leaveField = () => (document.activeElement as HTMLElement | null)?.blur();

/** La barre collée en bas de l'écran, sous le pouce. Pendant la saisie, elle suit le contenu (`styles.css`). */
export function BottomBar({ children }: { children: ReactNode }) {
  const { bar } = useContext(FrameContext);
  return (
    bar &&
    createPortal(
      // biome-ignore lint/a11y/noStaticElementInteractions: les boutons restent les seules commandes.
      <div className="pbar" role="presentation" onMouseDown={keepField} onClickCapture={leaveField}>
        {children}
      </div>,
      bar,
    )
  );
}
