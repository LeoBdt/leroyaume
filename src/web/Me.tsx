import { useState } from "react";
import type { Member } from "./api";
import { VERSION } from "./environment";
import { Link } from "./router";
import { leave } from "./Shell";
import { currentTheme, toggleTheme } from "./theme";
import { Avatar, Icon, MemberTags, Switch } from "./ui";

/** « Moi », sur téléphone : ce que le menu du compte et le haut de page offrent sur ordinateur. */
export function Me({ me }: { me: Member }) {
  const [theme, setTheme] = useState(currentTheme);
  return (
    <>
      <div className="hero">
        <Avatar id={me.id} name={me.displayName} size="lg" />
        <div className="t">
          <strong className="trunc">{me.displayName}</strong>
          <span className="flex wrap">
            <span className="mono soft">@{me.username}</span>
            <MemberTags member={me} />
          </span>
        </div>
      </div>
      <div className="plist">
        <Link className="prow" href={`/membres/${me.id}`}>
          <Icon name="user" />
          <strong className="t">Ma fiche</strong>
          <Icon name="chevron" />
        </Link>
        <div className="prow">
          <Icon name="bell" />
          <strong className="t">Notifications</strong>
          <span className="soft">Rien à signaler</span>
        </div>
        <div className="prow">
          <Icon name="moon" />
          <Switch label="Thème sombre" checked={theme === "dark"} onChange={() => setTheme(toggleTheme())} />
        </div>
        {me.permissions.includes("settings.manage") && (
          <Link className="prow" href="/integrations">
            <Icon name="plug" />
            <strong className="t">Intégrations</strong>
            <Icon name="chevron" />
          </Link>
        )}
        <Link className="prow" href="/confidentialite">
          <Icon name="lock" />
          <strong className="t">Confidentialité</strong>
          <Icon name="chevron" />
        </Link>
      </div>
      <div className="plist">
        <button type="button" className="prow" onClick={leave}>
          <Icon name="logout" />
          <strong className="t">Se déconnecter</strong>
        </button>
      </div>
      <small className="version">{VERSION}</small>
    </>
  );
}
