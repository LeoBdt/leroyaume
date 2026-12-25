import { type ReactNode, useId, useRef } from "react";

const GAP = 5;

/**
 * Bouton qui ouvre un menu. Le navigateur gère le clavier, Échap et le clic ailleurs, et affiche le menu
 * au-dessus de tout : un tableau qui défile ne le coupe pas.
 */
export function Popover(props: {
  label: string;
  className?: string;
  button: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => panel.current?.hidePopover();

  const place = (open: boolean) => {
    const [from, box] = [trigger.current?.getBoundingClientRect(), panel.current];
    if (!open) return removeEventListener("scroll", close, true);
    if (!from || !box) return;
    const below = from.bottom + GAP;
    const fits = below + box.offsetHeight <= innerHeight;
    box.style.top = `${fits ? below : Math.max(GAP, from.top - GAP - box.offsetHeight)}px`;
    box.style.left = `${Math.max(GAP, from.right - box.offsetWidth)}px`;
    addEventListener("scroll", close, { capture: true, once: true });
  };

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={`btn ghost ${props.className ?? "icon"}`}
        aria-label={props.label}
        popoverTarget={id}
      >
        {props.button}
      </button>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: le clic remonte des liens et des boutons du menu */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: ces liens et boutons répondent déjà au clavier */}
      <div
        id={id}
        ref={panel}
        popover="auto"
        className={props.wide ? "pop wide" : "pop"}
        onToggle={(event) => place(event.newState === "open")}
        onClick={(event) => {
          if ((event.target as Element).closest("a, button")) close();
        }}
      >
        {props.children}
      </div>
    </>
  );
}
