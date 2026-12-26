import { type ChangeEvent, useState } from "react";
import { repositoryIconUrl } from "./api";
import { type IconChoice, pictureOf } from "./icon";
import { usePhone } from "./phone";
import { Icon, ProjectIcon } from "./ui";

/** Le nom, dans l'historique, de l'écran où l'icône se choisit sur téléphone. */
export const ICON_SCREEN = "icone";

/** Aperçu d'une image préparée ici, pas encore envoyée. */
const Drawing = ({ picture, large = true }: { picture: HTMLCanvasElement; large?: boolean }) => (
  <canvas
    className={large ? "ico lg picture" : "ico picture"}
    width={picture.width}
    height={picture.height}
    ref={(canvas) => canvas?.getContext("2d")?.drawImage(picture, 0, 0)}
  />
);

/** L'icône choisie pour un projet qui n'existe pas encore. */
export function IconPreview({ choice, name }: { choice: IconChoice | null; name: string }) {
  if (choice?.from === "file") return <Drawing key={performance.now()} picture={choice.picture} large={false} />;
  if (choice) return <img className="ico picture" src={repositoryIconUrl(choice.repository, choice.path)} alt="" />;
  return <ProjectIcon id="" name={name || "?"} icon={null} />;
}

/** Choix de l'icône d'un projet : trouvée dans le dépôt, envoyée, ou les initiales. */
export function IconPicker(props: {
  project: { id: string; name: string };
  repository: number | null;
  /** Images trouvées dans le dépôt. */
  found: readonly string[];
  value: IconChoice | null;
  disabled?: boolean;
  onChange: (choice: IconChoice | null) => void;
}) {
  const { project, repository, found, value, disabled, onChange } = props;
  const [broken, setBroken] = useState<readonly string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const phone = usePhone();
  const shown = repository === null ? [] : found.filter((path) => !broken.includes(path));
  const send = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      onChange({ from: "file", picture: await pictureOf(file) });
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  const file = {
    type: "file",
    accept: "image/png,image/jpeg,image/webp",
    disabled,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      send(event.target.files?.[0]);
      // Permet de reprendre le même fichier.
      event.target.value = "";
    },
  };
  return (
    <>
      {phone && shown.length > 0 && <p className="hint caption">Trouvées dans ton dépôt</p>}
      <div className="icons">
        {repository !== null &&
          shown.map((path) => (
            <button
              type="button"
              className="opt"
              key={path}
              title={path}
              disabled={disabled}
              aria-pressed={value?.from === "repository" && value.path === path}
              onClick={() => onChange({ from: "repository", repository, path })}
            >
              <img
                className="ico lg picture"
                src={repositoryIconUrl(repository, path)}
                alt=""
                onError={() => setBroken((known) => [...known, path])}
              />
              <span className="trunc">{path.split("/").at(-1)}</span>
            </button>
          ))}
        {value?.from === "file" && (
          <button type="button" className="opt" aria-pressed disabled={disabled}>
            <Drawing key={performance.now()} picture={value.picture} />
            <span>Ton image</span>
          </button>
        )}
        <button
          type="button"
          className="opt"
          disabled={disabled}
          aria-pressed={value === null}
          onClick={() => onChange(null)}
        >
          <ProjectIcon id={project.id} name={project.name || "?"} icon={null} large />
          <span>Initiales</span>
        </button>
      </div>
      {phone ? (
        <div className="plist">
          <label className={disabled ? "prow file disabled" : "prow file"}>
            <Icon name="up" />
            <span className="t">
              <strong>Envoyer une image</strong>
              <small>Recadrée et allégée avant l'envoi</small>
            </span>
            <input {...file} />
          </label>
        </div>
      ) : (
        <label className={disabled ? "btn sm file disabled" : "btn sm file"}>
          <Icon name="up" />
          Envoyer une image
          <input {...file} />
        </label>
      )}
      {error && (
        <p className="hint bad" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
