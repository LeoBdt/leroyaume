import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { moveBetween } from "./moves";
import { movedByBrowser, usePlace } from "./router";

/**
 * Les animations que le CSS ne peut pas faire seul. Durées, distances et courbes sont des variables de `styles.css`.
 * Une durée nulle, comme avec le réglage « réduire les animations », montre tout de suite l'état final.
 */

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const duration = (name: string) => {
  const value = token(name);
  return Number.parseFloat(value) * (value.endsWith("ms") ? 1 : 1000) || 0;
};

function play(element: Element, frames: Keyframe[], options: KeyframeAnimationOptions = {}): Animation | null {
  const time = duration("--motion");
  return time > 0 ? element.animate(frames, { duration: time, easing: token("--motion-ease"), ...options }) : null;
}

/** Ce qui change vraiment à l'écran : le reste ne bouge pas. */
function changing(main: HTMLElement, from: string, to: string): Element[] {
  const project = (path: string) => path.match(/^\/projets\/[0-9a-f]{16}/)?.[0];
  const parts =
    from === to
      ? main.querySelectorAll(":scope > .progress ~ .wizard, .card > .step-body")
      : project(from) === project(to)
        ? main.querySelectorAll(":scope > .tabs ~ *")
        : [];
  return parts.length > 0 ? [...parts] : [main];
}

/** Fait entrer le nouvel écran : il glisse sur téléphone, il apparaît en fondu sur ordinateur. */
export function useScreenMotion(main: RefObject<HTMLElement | null>, phone: boolean): void {
  const place = usePlace();
  const last = useRef(place);
  const running = useRef<(Animation | null)[]>([]);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = place;
    if (!main.current || from === place) return;
    const [before, after] = [JSON.parse(from), JSON.parse(place)];
    const move = moveBetween(before, after);
    if (!move) return;
    for (const animation of running.current) animation?.cancel();
    running.current = [];
    if (movedByBrowser()) return;
    const side = phone ? { forward: "1", back: "-1", fade: "0" }[move] : "0";
    const start = {
      opacity: token("--motion-from"),
      ...(side !== "0" && { transform: `translateX(calc(${token("--motion-slide")} * ${side}))` }),
    };
    running.current = changing(main.current, before.path, after.path).map((part) =>
      play(part, [start, { opacity: 1, ...(side !== "0" && { transform: "none" }) }]),
    );
  }, [place, phone, main]);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
const boxOf = (element: HTMLElement): Box => ({
  x: element.offsetLeft,
  y: element.offsetTop,
  width: element.offsetWidth,
  height: element.offsetHeight,
});

/**
 * Fait glisser la marque du choix courant, dessinée par `pseudo`, depuis le choix d'avant. Un nouveau choix pendant
 * le glissement repart d'où la marque se trouve.
 */
export function useIndicator(list: RefObject<HTMLElement | null>, pseudo: "::before" | "::after" = "::before"): void {
  const last = useRef<{ item: HTMLElement; from: Box; run: Animation | null } | null>(null);
  useLayoutEffect(() => {
    const item = list.current?.querySelector<HTMLElement>('[aria-current], [aria-pressed="true"]') ?? null;
    const before = last.current;
    if (item === (before?.item ?? null)) return;
    if (!item) {
      last.current = null;
      return;
    }
    const to = boxOf(item);
    let from = to;
    if (before?.item.isConnected) {
      const goal = boxOf(before.item);
      const done = before.run?.effect?.getComputedTiming().progress ?? 1;
      before.run?.cancel();
      const between = (key: keyof Box) => before.from[key] + (goal[key] - before.from[key]) * done;
      from = { x: between("x"), y: between("y"), width: between("width"), height: between("height") };
    }
    const shift = `translate(${from.x - to.x}px, ${from.y - to.y}px)`;
    const stretch = `scale(${from.width / to.width}, ${from.height / to.height})`;
    const run =
      from === to
        ? null
        : play(
            item,
            [
              { transform: `${shift} ${stretch}`, transformOrigin: "0 0" },
              { transform: "translate(0, 0) scale(1, 1)", transformOrigin: "0 0" },
            ],
            { pseudoElement: pseudo },
          );
    last.current = { item, from, run };
  });
}

/**
 * Une fenêtre ou un message quitte la page tout de suite et ne bloque plus rien : c'est une copie inerte qui
 * s'efface à sa place.
 */
export function useLeave(shown: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = shown.current;
    return () => {
      const time = duration("--motion-fast");
      const modal = element instanceof HTMLDialogElement;
      if (!element || time === 0 || (modal && !element.open)) return;
      const copy = element.cloneNode(true) as HTMLElement;
      queueMicrotask(() => {
        // Toujours là : React vérifie seulement l'effet, en développement.
        if (element.isConnected) return;
        copy.inert = true;
        copy.classList.add("leaving");
        if (modal) {
          copy.removeAttribute("open");
          copy.popover = "manual";
        }
        document.body.appendChild(copy);
        if (modal) copy.showPopover?.();
        setTimeout(() => copy.remove(), time);
      });
    };
  }, [shown]);
}

/** Une fenêtre ouverte dès son affichage. À la fermeture, le clavier revient où il était. */
export function useDialog(): RefObject<HTMLDialogElement | null> {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  useLeave(dialog);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      opener.current = document.activeElement;
      element.showModal();
    }
    return () => {
      const lost = !element?.isConnected && document.activeElement === document.body;
      if (lost && opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true });
    };
  }, []);
  return dialog;
}

/** Déplie et replie un bloc. `onClosed` arrive quand il n'y a plus rien à voir. */
export function useFold(
  box: RefObject<HTMLElement | null>,
  open: boolean,
  { unfold, onClosed }: { unfold: boolean; onClosed: () => void },
): void {
  const was = useRef(open && !unfold);
  const running = useRef<Animation | null>(null);
  const closed = useRef(onClosed);
  closed.current = onClosed;
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || was.current === open) return;
    was.current = open;
    const current = running.current ? element.offsetHeight : null;
    running.current?.cancel();
    const full = element.offsetHeight;
    const heights = open ? [current ?? 0, full] : [current ?? full, 0];
    element.classList.add("folding");
    const animation = play(
      element,
      heights.map((height) => ({ height: `${height}px` })),
      { fill: open ? "none" : "forwards" },
    );
    running.current = animation;
    const finish = () => {
      if (running.current !== animation) return;
      if (!open) return closed.current();
      running.current = null;
      element.classList.remove("folding");
    };
    if (animation) animation.onfinish = finish;
    else finish();
  }, [open, box]);
}
