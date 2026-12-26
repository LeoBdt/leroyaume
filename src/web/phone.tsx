import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useSyncExternalStore } from "react";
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

/** Une barre d'outils du navigateur est toujours plus petite que ça, un clavier jamais. */
const KEYBOARD_MIN = 120;

/**
 * De combien remonter le bas de l'écran pour passer au-dessus du clavier, ou `null` s'il est fermé. Safari pose le
 * clavier sur la page sans la réduire : `bottom` est le bas de la page, `visible` ce qu'il en reste à voir.
 */
export function keyboardLift(
  bottom: number,
  visible: { height: number; offsetTop: number; scale: number },
): number | null {
  // Un zoom réduit aussi la partie visible.
  if (visible.scale > 1.01 || bottom - visible.height < KEYBOARD_MIN) return null;
  return Math.max(Math.round(bottom - visible.height - visible.offsetTop), 0);
}

/** Garde le bas de l'écran au-dessus du clavier, et réserve sa place sous le contenu. */
export function useFoot(foot: HTMLElement | null): void {
  useEffect(() => {
    if (!foot) return;
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let raised = 0;
    const place = () => {
      // Sans champ actif, la mesure ne compte pas : Safari la garde parfois après la fermeture du clavier.
      const typing = document.activeElement?.matches("input:not([type=checkbox], [type=file]), textarea");
      const lift = typing && viewport ? keyboardLift(foot.getBoundingClientRect().bottom + raised, viewport) : null;
      raised = lift ?? 0;
      root.classList.toggle("typing", lift !== null);
      root.style.setProperty("--keyboard", `${raised}px`);
    };
    // Une barre remontée ne doit pas couvrir le champ qu'on remplit.
    const reveal = () => {
      place();
      const field = document.activeElement?.getBoundingClientRect();
      const covered = field ? field.bottom + 21 - foot.getBoundingClientRect().top : 0;
      if (root.classList.contains("typing") && covered > 0) window.scrollBy(0, covered);
    };
    // Toucher un bouton de la barre quitte le champ : elle ne redescend qu'après, pour ne pas fuir sous le doigt.
    let later = 0;
    const settle = () => {
      clearTimeout(later);
      later = window.setTimeout(reveal, 300);
    };
    const size = new ResizeObserver(() => root.style.setProperty("--foot", `${foot.offsetHeight}px`));
    size.observe(foot);
    viewport?.addEventListener("resize", reveal);
    viewport?.addEventListener("scroll", place);
    document.addEventListener("focusin", settle);
    document.addEventListener("focusout", settle);
    return () => {
      clearTimeout(later);
      size.disconnect();
      viewport?.removeEventListener("resize", reveal);
      viewport?.removeEventListener("scroll", place);
      document.removeEventListener("focusin", settle);
      document.removeEventListener("focusout", settle);
      root.classList.remove("typing");
      root.style.removeProperty("--keyboard");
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

/** La barre collée en bas de l'écran, sous le pouce. */
export function BottomBar({ children }: { children: ReactNode }) {
  const { bar } = useContext(FrameContext);
  return bar && createPortal(<div className="pbar">{children}</div>, bar);
}
