import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Permission } from "../core/permissions";
import { logout, type Member, type MemberSummary, type Project } from "./api";
import { VERSION } from "./environment";
import { useIndicator, useScreenMotion } from "./motion";
import { type Command, Palette } from "./Palette";
import { Popover } from "./Popover";
import { FrameContext, type Top, useFoot, usePhone } from "./phone";
import { Link, navigate } from "./router";
import { currentTheme, toggleTheme } from "./theme";
import { Avatar, Icon, type IconName, Logo } from "./ui";

type Section = "projets" | "membres" | "journal" | "integrations" | "moi";

const PAGES: { section: Exclude<Section, "moi">; label: string; icon: IconName; permission?: Permission }[] = [
  { section: "projets", label: "Projets", icon: "box" },
  { section: "membres", label: "Membres", icon: "users" },
  { section: "journal", label: "Journal", icon: "clock", permission: "activity.view" },
  { section: "integrations", label: "Intégrations", icon: "plug", permission: "settings.manage" },
];

const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘ K" : "Ctrl K";

interface Props {
  me: Member;
  section: Section | null;
  crumbs: { label: string; href?: string }[];
  /** Sur téléphone, le titre est dans la page : le haut de l'écran ne le répète pas. */
  bare?: boolean;
  projects: Project[];
  members: MemberSummary[];
  children: ReactNode;
}

export const leave = async () => {
  await logout().catch(() => {});
  location.assign("/");
};

export function Shell({ me, section, crumbs, bare, projects, members, children }: Props) {
  const phone = usePhone();
  const [searching, setSearching] = useState(false);
  const [theme, setTheme] = useState(currentTheme);
  const [head, setHead] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [top, setTop] = useState<Top | null>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  useFoot(foot);
  const main = useRef<HTMLElement>(null);
  const side = useRef<HTMLElement>(null);
  const menu = useRef<HTMLElement>(null);
  useScreenMotion(main, phone);
  useIndicator(side);
  useIndicator(menu);
  const frame = useMemo(() => ({ head, actions, bar, setTop }), [head, actions, bar]);
  const live = projects.filter((project) => project.deletedAt === null);
  const counts: Partial<Record<Section, number>> = { projets: live.length, membres: members.length };
  const pages = PAGES.filter(({ permission }) => !permission || me.permissions.includes(permission));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as Element).closest("input, textarea, select, dialog");
      const combo = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      if (!combo && (event.key !== "/" || typing)) return;
      event.preventDefault();
      // Une fenêtre déjà ouverte attend une réponse : la recherche ne passe pas devant.
      if (!document.querySelector("dialog[open]")) setSearching(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const page = crumbs.at(-1)?.label;
  useEffect(() => {
    document.title = page ? `${page} · Le Royaume` : "Le Royaume";
  }, [page]);

  const commands: Command[] = [
    ...(me.permissions.includes("projects.create")
      ? [
          {
            id: "new",
            label: "Nouveau projet",
            kind: "action" as const,
            icon: "plus" as const,
            run: () => navigate("/projets/nouveau"),
          },
        ]
      : []),
    ...pages.map((entry) => ({
      id: entry.section,
      label: `Aller à ${entry.label}`,
      kind: "page" as const,
      icon: entry.icon,
      run: () => navigate(`/${entry.section}`),
    })),
    { id: "me", label: "Ma fiche", kind: "page", icon: "user", run: () => navigate(`/membres/${me.id}`) },
    ...live.map((project) => ({
      id: project.id,
      label: `Ouvrir ${project.name}`,
      kind: "projet" as const,
      icon: "box" as const,
      run: () => navigate(`/projets/${project.id}`),
    })),
    ...members.map((member) => ({
      id: member.id,
      label: `Membre : ${member.displayName}`,
      kind: "membre" as const,
      icon: "user" as const,
      run: () => navigate(`/membres/${member.id}`),
    })),
    { id: "theme", label: "Changer de thème", kind: "action", icon: "moon", run: () => setTheme(toggleTheme()) },
    { id: "logout", label: "Se déconnecter", kind: "action", icon: "logout", run: leave },
  ];

  const title = top?.title ?? (bare ? "" : page);
  // Sur la page d'un projet, son nom reste sous le titre.
  const within = crumbs.length > 2 ? crumbs.at(-2)?.label : null;
  const back = top?.back ?? crumbs.at(-2)?.href;

  return (
    <FrameContext value={frame}>
      <div className={phone ? "app phone" : "app"}>
        <a className="skip" href="#contenu">
          Aller au contenu
        </a>
        {!phone && (
          <aside className="side">
            <div className="brand">
              <Logo />
              Le Royaume
            </div>
            <nav ref={side} aria-label="Navigation principale">
              {pages.map((entry) => (
                <Link
                  key={entry.section}
                  className="nav"
                  href={`/${entry.section}`}
                  aria-current={section === entry.section ? "page" : undefined}
                >
                  <Icon name={entry.icon} />
                  {entry.label}
                  {counts[entry.section] !== undefined && <span className="count">{counts[entry.section]}</span>}
                </Link>
              ))}
            </nav>
            <small className="version">{VERSION}</small>
          </aside>
        )}
        <div className="main">
          {phone ? (
            <header className="ptop">
              {back === true ? (
                <button type="button" className="btn ghost icon" aria-label="Retour" onClick={() => history.back()}>
                  <Icon name="back" />
                </button>
              ) : (
                back && (
                  <Link className="btn ghost icon" href={back} aria-label="Retour">
                    <Icon name="back" />
                  </Link>
                )
              )}
              {title ? (
                <div className="ttl">
                  <h1 className="trunc">{title}</h1>
                  {within && <small className="trunc">{within}</small>}
                </div>
              ) : (
                <div className="ttl" ref={setHead} />
              )}
              <div className="ptop-acts" ref={setActions} />
            </header>
          ) : (
            <div className="top">
              <nav className="crumbs" aria-label="Fil d'Ariane">
                {crumbs.map(({ label, href }, index) => (
                  <span key={label} className="flex">
                    {index > 0 && <Icon name="chevron" />}
                    {href ? <Link href={href}>{label}</Link> : <span aria-current="page">{label}</span>}
                  </span>
                ))}
              </nav>
              <button type="button" className="searchbtn end-start" onClick={() => setSearching(true)}>
                <Icon name="search" />
                <span>Chercher ou lancer…</span>
                <kbd>{SHORTCUT}</kbd>
              </button>
              <button
                type="button"
                className="btn icon ghost"
                aria-label={theme === "dark" ? "Passer en thème clair" : "Passer en thème sombre"}
                onClick={() => setTheme(toggleTheme())}
              >
                <Icon name={theme === "dark" ? "sun" : "moon"} />
              </button>
              <Popover label="Notifications" button={<Icon name="bell" />} wide>
                <strong className="pop-title">Notifications</strong>
                <p className="none">Rien à signaler</p>
              </Popover>
              <Popover
                label={`${me.displayName}, mon compte`}
                className=""
                button={
                  <>
                    <Avatar id={me.id} name={me.displayName} />
                    <span className="who">{me.displayName}</span>
                    <Icon name="down" />
                  </>
                }
              >
                <Link className="mi" href={`/membres/${me.id}`}>
                  <Icon name="user" />
                  Ma fiche
                </Link>
                <button type="button" className="mi" onClick={leave}>
                  <Icon name="logout" />
                  Se déconnecter
                </button>
              </Popover>
            </div>
          )}
          <main ref={main} className="page" id="contenu" tabIndex={-1}>
            {children}
          </main>
        </div>
        {phone && (
          <footer className="pfoot" ref={setFoot}>
            <div ref={setBar} />
            {/* Le menu reste sur les écrans de premier niveau : un écran de détail a sa flèche de retour. */}
            {crumbs.length === 1 && (
              <nav ref={menu} className="pnav" aria-label="Navigation principale">
                {/* Les intégrations s'ouvrent depuis « Moi » : quatre boutons au plus sous le pouce. */}
                {pages
                  .filter((entry) => entry.section !== "integrations")
                  .map((entry) => (
                    <Link
                      key={entry.section}
                      href={`/${entry.section}`}
                      aria-current={section === entry.section ? "page" : undefined}
                    >
                      <Icon name={entry.icon} />
                      {entry.label}
                    </Link>
                  ))}
                <Link href="/moi" aria-current={section === "moi" ? "page" : undefined}>
                  <Avatar id={me.id} name={me.displayName} size="sm" />
                  Moi
                </Link>
              </nav>
            )}
          </footer>
        )}
        {searching && <Palette commands={commands} onClose={() => setSearching(false)} />}
      </div>
    </FrameContext>
  );
}
