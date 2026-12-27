import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { MemberSummary } from "./api";
import { LOGO_BACKGROUND } from "./environment";
import { ROLE_LABELS } from "./labels";
import { useDialog, useFold, useIndicator, useLeave } from "./motion";
import { usePhone } from "./phone";
import { Link } from "./router";

const ICONS = {
  box: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
  plus: "M12 5v14M5 12h14",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  users: "M12 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0M3 20c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 15c2 .6 3 2.5 3 5",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2",
  chevron: "m9 6 6 6-6 6",
  down: "m6 9 6 6 6-6",
  menu: "M4 6h16M4 12h16M4 18h16",
  logout: "M10 4H5v16h5M14 8l4 4-4 4M18 12H9",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2",
  ext: "M14 5h5v5M19 5l-8 8M11 7H5v12h12v-6",
  edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  refresh: "M20 5v5h-5M4 19v-5h5M19 10a8 8 0 0 0-14-3M5 14a8 8 0 0 0 14 3",
  trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13",
  key: "M12 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0M11 12l9-9M16 7l3 3",
  git: "M8.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M8.5 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M20.5 9a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M6 8.5v7M18 11.5c0 3-6 2-12 4",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  check: "m5 12 5 5 9-10",
  back: "M19 12H5M11 6l-6 6 6 6",
  search: "M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M16.5 16.5 21 21",
  bell: "M6 17v-6a6 6 0 0 1 12 0v6l2 1H4zM10 21h4",
  more: "M5 11h2v2H5zM11 11h2v2h-2zM17 11h2v2h-2z",
  term: "M4 5h16v14H4zM8 10l3 2-3 2M13 15h4",
  copy: "M9 9h11v11H9zM5 15V4h11",
  globe: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
  up: "M12 19V5M6 11l6-6 6 6",
  pause: "M8 5v14M16 5v14",
  play: "M7 5v14l12-7z",
  gear: "M4 7h9M19 7h1M4 17h1M11 17h9M18.5 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M10.5 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21c0-4 4-6 8-6s8 2 8 6",
  plug: "M9 3v5M15 3v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4",
  link: "M8 18H7A6 6 0 0 1 7 6h1M16 6h1a6 6 0 0 1 0 12h-1M9 12h6",
  moon: "M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z",
};

export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

const PALETTE: Record<string, string> = {
  D: "#4a2c06",
  L: "#ffde87",
  G: "#f2b632",
  g: "#b87d19",
  P: "#ffc0d0",
  R: "#ff2e57",
  r: "#b30f33",
  W: "#d6ecff",
  B: "#2e9bff",
  b: "#0d5cc4",
};
const CROWN = [
  ".DD...DD...DD.",
  "DLGD.DLGD.DLGD",
  "DLGD.DLGD.DLGD",
  "DLGGDDLGDDLGGD",
  "DLGGGGGGGGGGGD",
  "DGGGGGGGGGGGGD",
  "DgDDggDDggDDgD",
  "DgPRggWBggPRgD",
  "DgRrggBbggRrgD",
  "DggggggggggggD",
  ".DDDDDDDDDDDD.",
];
const PIXELS = CROWN.flatMap((row, y) =>
  [...row].flatMap((key, x) => (key === "." ? [] : [{ x: x + 3, y: y + 4, fill: PALETTE[key] }])),
);

export function Logo({ bare = false }: { bare?: boolean }) {
  return (
    <svg viewBox={bare ? "3 4 14 11" : "0 0 20 20"} shapeRendering="crispEdges" role="img" aria-label="Logo du Royaume">
      {!bare && <rect width="20" height="20" fill={LOGO_BACKGROUND} />}
      {PIXELS.map(({ x, y, fill }) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1.03" height="1.03" fill={fill} />
      ))}
    </svg>
  );
}

/** Une image, ou ce qui en tient lieu si elle manque. Se remonte avec une clé quand l'adresse change. */
function Picture({ src, className, children }: { src: string; className: string; children: ReactNode }) {
  const [broken, setBroken] = useState(false);
  return broken ? children : <img className={className} src={src} alt="" onError={() => setBroken(true)} />;
}

/** Version de la photo de chaque membre qui en a une. */
export const Faces = createContext<ReadonlyMap<string, string>>(new Map());

/** Photo Discord d'un membre, ou son initiale. */
export function Avatar({ id, name, size = "" }: { id: string; name: string; size?: "" | "sm" | "lg" }) {
  const version = useContext(Faces).get(id);
  const initial = (
    <span className={`av ${size}`} aria-hidden="true">
      {[...name][0]?.toUpperCase()}
    </span>
  );
  if (!version) return initial;
  const src = `/api/members/${id}/avatar?v=${version}`;
  return (
    <Picture key={src} src={src} className={`av ${size}`}>
      {initial}
    </Picture>
  );
}

/** Icône d'un projet, ou ses initiales sur une couleur tirée de son identifiant pour qu'elle ne change jamais. */
export function ProjectIcon(props: { id: string; name: string; icon: string | null; large?: boolean }) {
  const { id, name, icon, large = false } = props;
  const tone = [...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 6;
  const words = name.split(/[\s-]+/).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...name].slice(0, 2);
  const size = large ? " lg" : "";
  const initials = (
    <span className={`ico tone-${tone}${size}`} aria-hidden="true">
      {letters.join("").toUpperCase()}
    </span>
  );
  if (!icon) return initials;
  const src = `/api/projects/${id}/icon?v=${icon}`;
  return (
    <Picture key={src} src={src} className={`ico picture${size}`}>
      {initials}
    </Picture>
  );
}

export const Tag = ({ children }: { children: ReactNode }) => <span className="tag">{children}</span>;
export const Pill = ({ tone, children }: { tone: "ok" | "bad" | "off" | "info"; children: ReactNode }) => (
  <span className={`pill ${tone}`}>{children}</span>
);

export const MemberTags = ({ member }: { member: MemberSummary }) => (
  <span className="flex">
    <Tag>{member.founder ? "Fondateur" : ROLE_LABELS[member.role].name}</Tag>
    {member.suspended && <Pill tone="bad">Suspendu</Pill>}
  </span>
);

/** Pastille carrée d'un état, là où la place manque pour l'écrire. */
export const Dot = ({ tone, label }: { tone: "ok" | "bad" | "off" | "info"; label: string }) => (
  <span className={`dot ${tone}`} role="img" aria-label={label} title={label} />
);

/** Sur téléphone, le titre est en haut de l'écran : la page ne le répète pas. */
export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  if (usePhone()) return null;
  return (
    <header className="head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {children}
    </header>
  );
}

/** Titre d'une carte, avec ce qui se place à sa droite. */
export const CardHead = ({ id, title, children }: { id: string; title: ReactNode; children?: ReactNode }) => (
  <div className="card-head">
    <h2 id={id}>{title}</h2>
    {children}
  </div>
);

export const Empty = ({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) => (
  <div className="empty">
    <Icon name={icon} />
    <strong>{title}</strong>
    {children}
  </div>
);

export const CopyButton = ({
  text,
  label = "Copier",
  small = false,
}: {
  text: string;
  label?: string;
  small?: boolean;
}) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button type="button" className={small ? "btn sm" : "btn"} onClick={copy}>
      <Icon name="copy" />
      <span aria-live="polite">{copied ? "Copié" : label}</span>
    </button>
  );
};

export const Code = ({ children }: { children: string }) => (
  <div className="code">
    <span>{children}</span>
    <CopyButton text={children} small />
  </div>
);

/** Ce qu'on peut aussi demander à son agent. « Copier » attend que les agents puissent se connecter au site. */
export const AgentCard = ({ children }: { children: string }) => (
  <section className="card gold" aria-labelledby="agent-title">
    <CardHead id="agent-title" title="Ou demande à ton agent">
      <button type="button" className="btn sm" disabled>
        <Icon name="copy" />
        Copier
      </button>
    </CardHead>
    <p>« {children} »</p>
  </section>
);

/** N'apparaît qu'après une seconde : une attente courte ne fait rien clignoter. */
export const Loading = () => <p className="loading">Chargement…</p>;

/** `page` : l'avis tient lieu de page entière, son titre est donc celui de la page. */
export const Notice = ({ title, page, children }: { title: string; page?: boolean; children?: ReactNode }) => (
  <div className="card empty">
    {page ? <h1>{title}</h1> : <strong>{title}</strong>}
    {children}
  </div>
);

export function Switch(props: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        role="switch"
        checked={props.checked}
        aria-checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.checked)}
      />
      <i aria-hidden="true" />
      <span>
        <strong>{props.label}</strong>
        {props.hint && <small>{props.hint}</small>}
      </span>
    </label>
  );
}

/** Champ de formulaire : son étiquette, son aide, et l'erreur qui remplace l'aide. */
export function Field(props: {
  label: string;
  hint?: ReactNode;
  error?: string | null | undefined;
  children: (field: { id: string; "aria-describedby": string; "aria-invalid": boolean }) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {props.children({ id, "aria-describedby": `${id}-hint`, "aria-invalid": Boolean(props.error) })}
      <p id={`${id}-hint`} className={props.error ? "hint bad" : "hint"}>
        {props.error || props.hint}
      </p>
    </div>
  );
}

type Options<T extends string> = readonly (readonly [value: T, label: string])[];

/** Choix visibles côte à côte. */
export function Segments<T extends string>(props: {
  label: string;
  value: T;
  options: Options<T>;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const choices = useRef<HTMLFieldSetElement>(null);
  useIndicator(choices);
  return (
    <fieldset ref={choices} className="seg" aria-label={props.label} disabled={props.disabled}>
      {props.options.map(([value, label]) => (
        <button type="button" key={value} aria-pressed={value === props.value} onClick={() => props.onChange(value)}>
          {label}
        </button>
      ))}
    </fieldset>
  );
}

/** Choix en puces sur une rangée qui défile, pour le téléphone. */
export function Chips<T extends string>(props: {
  label: string;
  value: T;
  options: Options<T>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="chips" aria-label={props.label}>
      {props.options.map(([value, label]) => (
        <button
          type="button"
          className="chip"
          key={value}
          aria-pressed={value === props.value}
          onClick={() => props.onChange(value)}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}

/** Le menu déroulant du site : celui du navigateur n'a pas la même hauteur partout. */
export function Choice(props: ComponentProps<"select">) {
  return (
    <span className="select">
      <select className="inp" {...props} />
      <Icon name="down" />
    </span>
  );
}

/** Choix dans un menu déroulant, à la largeur de son texte. */
export function Select<T extends string>(props: {
  label: string;
  value: T;
  options: Options<T>;
  onChange: (value: T) => void;
}) {
  return (
    <Choice aria-label={props.label} value={props.value} onChange={(event) => props.onChange(event.target.value as T)}>
      {props.options.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </Choice>
  );
}

export function Search(props: {
  label: string;
  placeholder: string;
  value: string;
  autoFocus?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <span className="search">
      <Icon name="search" />
      <input
        className="inp"
        type="search"
        enterKeyHint="search"
        // biome-ignore lint/a11y/noAutofocus: le champ vient d'être demandé par son bouton
        autoFocus={props.autoFocus}
        placeholder={props.placeholder}
        aria-label={props.label}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </span>
  );
}

interface Tab {
  href: string;
  label: string;
  active: boolean;
  count?: number;
}

export function Tabs({ label, items }: { label: string; items: Tab[] }) {
  const nav = useRef<HTMLElement>(null);
  useIndicator(nav, "::after");
  const active = items.find((item) => item.active)?.href;
  // Sur un petit écran, la rangée défile : l'onglet ouvert reste visible.
  useEffect(() => {
    const tab = active && nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (nav.current && tab) nav.current.scrollLeft = tab.offsetLeft - nav.current.offsetLeft - 34;
  }, [active]);
  return (
    <nav ref={nav} className="tabs" aria-label={label}>
      {items.map((item) => (
        <Link className="tab" key={item.href} href={item.href} aria-current={item.active ? "page" : undefined}>
          {item.label}
          {item.count !== undefined && <span className="count">{item.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** Fenêtre. S'ouvre à l'affichage, se ferme avec Échap. */
export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useDialog();
  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby="modal-title"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="modal-title">{title}</h2>
      {children}
    </dialog>
  );
}

/** Demande de confirmation. */
export function Confirm(props: {
  title: string;
  children: ReactNode;
  action: string;
  danger?: boolean;
  disabled?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal title={props.title} onClose={props.onClose}>
      <div className="modal-body">{props.children}</div>
      <div className="form-foot">
        <button type="button" className="btn" onClick={props.onClose}>
          Annuler
        </button>
        <button
          type="button"
          className={props.danger ? "btn pri danger" : "btn pri"}
          disabled={props.disabled}
          onClick={props.onConfirm}
        >
          {props.action}
        </button>
      </div>
    </Modal>
  );
}

/** Contenu d'une ligne qui se déplie. `unfold` : il se déplie aussi à son arrivée dans une liste déjà affichée. */
export function Fold(props: { id: string; className: string; open: boolean; unfold: boolean; children: ReactNode }) {
  const { open, unfold } = props;
  const box = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState(open);
  if (open && !kept) setKept(true);
  useFold(box, open, { unfold, onClosed: () => setKept(false) });
  return (
    kept && (
      <div ref={box} inert={!open}>
        <div className={props.className} id={props.id}>
          {props.children}
        </div>
      </div>
    )
  );
}

interface Message {
  bad: boolean;
  text: string;
}

function ToastBox({ bad, text, onClose }: Message & { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useLeave(box);
  return (
    <div ref={box} className={bad ? "toast bad" : "toast"} role={bad ? "alert" : undefined}>
      {text}
      {bad && (
        <button type="button" aria-label="Fermer" onClick={onClose}>
          ✕
        </button>
      )}
    </div>
  );
}

/** Le résultat d'une action, par-dessus la page et hors d'elle : il ne suit pas un écran qui glisse. */
export const Toast = ({ message, onClose }: { message: Message | null; onClose: () => void }) =>
  createPortal(<div aria-live="polite">{message && <ToastBox {...message} onClose={onClose} />}</div>, document.body);
