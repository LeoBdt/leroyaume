import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useDialog } from "./motion";
import { normalize } from "./search";
import { Icon, type IconName } from "./ui";

export interface Command {
  id: string;
  label: string;
  kind: "action" | "page" | "projet" | "membre";
  icon: IconName;
  run: () => void;
}

const SHOWN = 12;

/** Recherche rapide : tout ce qu'on peut ouvrir ou lancer, au clavier. */
export function Palette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const dialog = useDialog();
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: le choix courant change avec l'index
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const wanted = normalize(query.trim());
  const shown = commands.filter((command) => normalize(command.label).includes(wanted)).slice(0, SHOWN);
  const run = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };
  const onKey = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && shown.length > 0) {
      event.preventDefault();
      setIndex((index + step + shown.length) % shown.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(shown[index]);
    }
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Échap ferme déjà la fenêtre
    <dialog
      ref={dialog}
      className="pal"
      aria-label="Recherche rapide"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => event.target === dialog.current && onClose()}
    >
      <input
        type="text"
        role="combobox"
        placeholder="Chercher un projet, un membre, une action…"
        aria-label="Chercher ou lancer"
        aria-expanded="true"
        aria-controls={id}
        aria-activedescendant={shown[index] ? `${id}-${index}` : undefined}
        autoComplete="off"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setIndex(0);
        }}
        onKeyDown={onKey}
      />
      <div className="list" id={id} ref={list} role="listbox" aria-label="Résultats">
        {shown.map((command, position) => (
          <button
            type="button"
            role="option"
            className="mi"
            key={command.id}
            id={`${id}-${position}`}
            tabIndex={-1}
            aria-selected={position === index}
            onClick={() => run(command)}
          >
            <Icon name={command.icon} />
            <span className="trunc">{command.label}</span>
            <span className="tag">{command.kind}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 && (
        <p className="none" role="status">
          Aucun résultat
        </p>
      )}
      <div className="keys" aria-hidden="true">
        <span>
          <kbd>↑</kbd> <kbd>↓</kbd> naviguer
        </span>
        <span>
          <kbd>↵</kbd> lancer
        </span>
        <span>
          <kbd>Échap</kbd> fermer
        </span>
      </div>
    </dialog>
  );
}
