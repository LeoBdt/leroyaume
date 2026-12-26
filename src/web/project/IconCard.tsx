import { useState } from "react";
import { fetchGithub, inspectRepository, KEYS, removeIcon, setIcon } from "../api";
import { arrive } from "../cache";
import { ICON_SCREEN, IconPicker } from "../IconPicker";
import { type IconChoice, toPng } from "../icon";
import { BottomBar, usePhone, useTop } from "../phone";
import { useScreen } from "../router";
import { CardHead, Icon, ProjectIcon } from "../ui";
import type { Context } from "./context";

/** L'icône du projet, dans ses réglages. Sur téléphone, la choisir prend tout l'écran. */
export function IconCard({ details: { project }, busy, act }: Context) {
  const phone = usePhone();
  const [screen, show, back] = useScreen(ICON_SCREEN);
  const [choice, setChoice] = useState<IconChoice | null | undefined>(undefined);
  const [source, setSource] = useState<{ repository: number; found: string[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const locked = busy || searching || !project.access.edit;
  const editing = choice !== undefined && (!phone || screen !== null);
  useTop(phone && editing ? { title: "Icône", back: true } : null);
  const edit = (next: IconChoice | null) => {
    setChoice(next);
    if (phone && !screen) show("1");
  };
  const close = () => {
    setChoice(undefined);
    setMessage(null);
    if (phone && screen) back();
  };

  const search = async () => {
    setSearching(true);
    setMessage(null);
    try {
      const { repositories } = await arrive(KEYS.github, fetchGithub);
      const repository = repositories.find(({ name }) => name === project.repository);
      if (!repository) throw new Error("Ce dépôt n'est pas dans ta liste GitHub. Actualise-la, puis recommence.");
      const { icons } = await inspectRepository(repository.id);
      setSource({ repository: repository.id, found: icons });
      const [first] = icons;
      if (first) edit({ from: "repository", repository: repository.id, path: first });
      else setMessage("Aucune icône trouvée. Le site cherche une image nommée logo, icon ou favicon.");
    } catch (failure) {
      setMessage((failure as Error).message);
    }
    setSearching(false);
  };
  const save = async () => {
    const saved = await act(
      async () => (choice ? setIcon(project.id, await toPng(choice)) : removeIcon(project.id)),
      "Icône enregistrée",
    );
    if (saved) close();
  };
  const same = choice === null && project.icon === null;
  const saving = (
    <button type="button" className="btn pri" disabled={locked || same} onClick={save}>
      Enregistrer
    </button>
  );
  return (
    <section className={phone && editing ? "card solo" : "card"} aria-labelledby="icon-title">
      <CardHead id="icon-title" title="Icône">
        {!editing && <ProjectIcon id={project.id} name={project.name} icon={project.icon} />}
      </CardHead>
      {editing && (
        <IconPicker
          project={project}
          repository={source?.repository ?? null}
          found={source?.found ?? []}
          value={choice}
          disabled={locked}
          onChange={setChoice}
        />
      )}
      <div className={editing ? "flex wrap below" : "flex wrap"}>
        {editing ? (
          phone ? (
            <BottomBar>{saving}</BottomBar>
          ) : (
            <>
              {saving}
              <button type="button" className="btn ghost" onClick={close}>
                Annuler
              </button>
            </>
          )
        ) : (
          <button type="button" className="btn" disabled={locked} onClick={() => edit(null)}>
            <Icon name="edit" />
            Changer l'icône
          </button>
        )}
        {project.repository && !source?.found.length && (
          <button type="button" className="btn" disabled={locked} onClick={search}>
            <Icon name="search" />
            {searching ? "Recherche…" : "Chercher dans le dépôt"}
          </button>
        )}
      </div>
      {message && (
        <p className="hint below" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
