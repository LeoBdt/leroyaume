import { type ReactNode, useEffect, useRef, useState } from "react";
import { logout, type Member } from "./api";
import { Link } from "./router";
import { currentTheme, toggleTheme } from "./theme";
import { Avatar, Icon, Logo } from "./ui";

interface Props {
  me: Member;
  section: "projets" | "membres" | "journal" | null;
  crumbs: { label: string; href?: string }[];
  projectCount: number;
  memberCount: number;
  children: ReactNode;
}

export function Shell({ me, section, crumbs, projectCount, memberCount, children }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState(currentTheme);
  const close = () => setMenuOpen(false);
  const account = useRef<HTMLDetailsElement>(null);

  // Un clic ailleurs, un choix ou Échap referment les menus.
  useEffect(() => {
    const closeAccount = () => account.current?.removeAttribute("open");
    const onPointer = (event: PointerEvent) => {
      if (!account.current?.contains(event.target as Node)) closeAccount();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closeAccount();
      setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const page = crumbs.at(-1)?.label;
  useEffect(() => {
    document.title = page ? `${page} · Le Royaume` : "Le Royaume";
  }, [page]);

  const leave = async () => {
    await logout().catch(() => {});
    location.assign("/");
  };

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
          <Link
            className="nav"
            href="/projets"
            aria-current={section === "projets" ? "page" : undefined}
            onClickCapture={close}
          >
            <Icon name="box" />
            Projets
            <span className="count">{projectCount}</span>
          </Link>
          <Link
            className="nav"
            href="/membres"
            aria-current={section === "membres" ? "page" : undefined}
            onClickCapture={close}
          >
            <Icon name="users" />
            Membres
            <span className="count">{memberCount}</span>
          </Link>
          {me.permissions.includes("activity.view") && (
            <Link
              className="nav"
              href="/journal"
              aria-current={section === "journal" ? "page" : undefined}
              onClickCapture={close}
            >
              <Icon name="clock" />
              Journal
            </Link>
          )}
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
          <button
            type="button"
            className="btn icon ghost end-start"
            aria-label={theme === "dark" ? "Passer en thème clair" : "Passer en thème sombre"}
            onClick={() => setTheme(toggleTheme())}
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} />
          </button>
          <details className="menu" ref={account}>
            <summary className="btn ghost">
              <Avatar name={me.displayName} />
              <span className="who">{me.displayName}</span>
              <Icon name="down" />
            </summary>
            <div className="pop">
              <Link
                className="mi"
                href={`/membres/${me.id}`}
                onClickCapture={() => account.current?.removeAttribute("open")}
              >
                <Icon name="users" />
                Ma fiche
              </Link>
              <button type="button" className="mi" onClick={leave}>
                <Icon name="logout" />
                Se déconnecter
              </button>
            </div>
          </details>
        </div>
        <main className="page" id="contenu" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
