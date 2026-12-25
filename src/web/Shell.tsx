import { type ReactNode, useEffect, useState } from "react";
import type { Permission } from "../core/permissions";
import { logout, type Member, type MemberSummary, type Project } from "./api";
import { type Command, Palette } from "./Palette";
import { Popover } from "./Popover";
import { Link, navigate } from "./router";
import { currentTheme, toggleTheme } from "./theme";
import { Avatar, Icon, type IconName, Logo } from "./ui";

type Section = "projets" | "membres" | "journal";

const PAGES: { section: Section; label: string; icon: IconName; permission?: Permission }[] = [
  { section: "projets", label: "Projets", icon: "box" },
  { section: "membres", label: "Membres", icon: "users" },
  { section: "journal", label: "Journal", icon: "clock", permission: "activity.view" },
];

const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘ K" : "Ctrl K";

interface Props {
  me: Member;
  section: Section | null;
  crumbs: { label: string; href?: string }[];
  projects: Project[];
  members: MemberSummary[];
  children: ReactNode;
}

export function Shell({ me, section, crumbs, projects, members, children }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [theme, setTheme] = useState(currentTheme);
  const close = () => setMenuOpen(false);
  const live = projects.filter((project) => project.deletedAt === null);
  const counts: Partial<Record<Section, number>> = { projets: live.length, membres: members.length };
  const pages = PAGES.filter(({ permission }) => !permission || me.permissions.includes(permission));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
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

  const leave = async () => {
    await logout().catch(() => {});
    location.assign("/");
  };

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

  return (
    <div className="app">
      <a className="skip" href="#contenu">
        Aller au contenu
      </a>
      <aside className={menuOpen ? "side open" : "side"}>
        <div className="brand">
          <Logo />
          Le Royaume
        </div>
        <nav aria-label="Navigation principale">
          {pages.map((entry) => (
            <Link
              key={entry.section}
              className="nav"
              href={`/${entry.section}`}
              aria-current={section === entry.section ? "page" : undefined}
              onClickCapture={close}
            >
              <Icon name={entry.icon} />
              {entry.label}
              {counts[entry.section] !== undefined && <span className="count">{counts[entry.section]}</span>}
            </Link>
          ))}
        </nav>
      </aside>
      {menuOpen && <button type="button" className="scrim" aria-label="Fermer le menu" onClick={close} />}
      <div className="main">
        <div className="top">
          <button
            type="button"
            className="btn icon ghost menu-toggle"
            aria-label="Ouvrir le menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <Icon name="menu" />
          </button>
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
        <main className="page" id="contenu" tabIndex={-1}>
          {children}
        </main>
      </div>
      {searching && <Palette commands={commands} onClose={() => setSearching(false)} />}
    </div>
  );
}
