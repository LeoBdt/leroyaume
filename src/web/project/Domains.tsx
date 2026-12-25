import { type FormEvent, useState } from "react";
import { type Project, updateProject } from "../api";
import { addressOf, DOMAIN } from "../labels";
import { subdomainMessage } from "../ProjectForm";
import { normalize } from "../search";
import { CardHead, Confirm, CopyButton, Empty, Field, Icon, Pill } from "../ui";
import type { Context } from "./context";

const USES = [
  ["Interactions HTTP", "Discord appelle ton bot à chaque commande, au lieu d'attendre qu'il reste connecté."],
  [
    "Webhooks",
    "Un autre service (GitHub, une boutique, un formulaire) doit prévenir le projet quand il se passe quelque chose.",
  ],
  ["Tableau de bord", "Une page de réglages ou de statistiques à ouvrir dans un navigateur."],
];

const suggested = (name: string) =>
  normalize(name)
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 32)
    .replace(/^-+|-+$/g, "");

export function ReleaseAddress({
  project,
  act,
  onClose,
}: Pick<Context, "act"> & { project: Project; onClose: () => void }) {
  const address = addressOf(project);
  return (
    <Confirm
      title={`Retirer ${address} ?`}
      action="Retirer"
      danger
      onConfirm={() => {
        onClose();
        act(() => updateProject(project.id, { subdomain: null }), `${address} est libérée`);
      }}
      onClose={onClose}
    >
      <p>
        L'adresse cessera de répondre et redeviendra disponible pour un autre projet. {project.name} restera sans
        adresse publique.
      </p>
    </Confirm>
  );
}

function AddressForm({ details: { project }, projects, busy, act }: Context) {
  const [value, setValue] = useState(project.subdomain ?? suggested(project.name));
  const [removing, setRemoving] = useState(false);
  const locked = busy || !project.access.manage;
  const problem = value ? subdomainMessage(value, projects, project.id) : "Indique un sous-domaine.";
  const current = value === project.subdomain;
  const hint = current
    ? "L'ancienne adresse cessera de répondre dès l'enregistrement."
    : `${value}.${DOMAIN} est disponible.`;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (problem || current) return;
    act(() => updateProject(project.id, { subdomain: value }), `${value}.${DOMAIN} est à ${project.name}`);
  };
  return (
    <section className="card" aria-labelledby="change-title">
      <CardHead id="change-title" title={project.subdomain ? "Changer de sous-domaine" : "Attribuer un sous-domaine"} />
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Sous-domaine" hint={hint} error={problem}>
          {(field) => (
            <div className="addon">
              <input
                {...field}
                className="inp mono"
                value={value}
                maxLength={32}
                disabled={locked}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(event) => setValue(event.target.value.toLowerCase().trim())}
              />
              <span>.{DOMAIN}</span>
            </div>
          )}
        </Field>
        <div className="flex wrap">
          <button type="submit" className="btn pri" disabled={locked || Boolean(problem) || current}>
            {project.subdomain ? "Changer l'adresse" : "Attribuer"}
          </button>
          {project.subdomain && (
            <button type="button" className="btn danger" disabled={locked} onClick={() => setRemoving(true)}>
              Retirer l'adresse
            </button>
          )}
        </div>
      </form>
      {removing && <ReleaseAddress project={project} act={act} onClose={() => setRemoving(false)} />}
    </section>
  );
}

export function Domains(context: Context) {
  const { details, settings, busy } = context;
  const { project } = details;
  const [wanted, setWanted] = useState(project.kind !== "bot");
  const address = addressOf(project);
  const locked = busy || !project.access.manage;

  if (!address && !wanted) {
    return (
      <div className="cols half">
        <section className="card" aria-labelledby="address-title">
          <CardHead id="address-title" title="Adresse publique">
            <Pill tone="off">Pas nécessaire</Pill>
          </CardHead>
          <p className="para">
            {settings.alwaysOn
              ? "Le projet tourne en continu et ouvre lui-même ses connexions, vers Discord par exemple. Personne n'a besoin de l'appeler depuis Internet."
              : "Ce projet n'est joignable par personne depuis Internet. Active une adresse si quelqu'un doit pouvoir l'ouvrir ou l'appeler."}
          </p>
          <button type="button" className="btn pri" disabled={locked} onClick={() => setWanted(true)}>
            <Icon name="globe" />
            Activer une adresse publique
          </button>
          <p className="hint below">
            Tu choisiras le sous-domaine juste après. Rien ne change tant qu'il n'est pas enregistré.
          </p>
        </section>
        <section className="card" aria-labelledby="uses-title">
          <CardHead id="uses-title" title="Quand en activer une" />
          <div className="stack">
            {USES.map(([title, text]) => (
              <div key={title}>
                <strong>{title}</strong>
                <p className="hint">{text}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <>
      <div className="cols half">
        {address ? (
          <section className="card" aria-labelledby="address-title">
            <CardHead id="address-title" title="Adresse publique">
              <Pill tone="off">Jamais déployé</Pill>
            </CardHead>
            <div className={project.kind === "site" ? undefined : "between"}>
              <p className={project.kind === "site" ? "address trunc para" : "address trunc"}>https://{address}</p>
              <div className="flex wrap">
                <CopyButton text={`https://${address}`} small />
                {project.kind === "site" && (
                  <button type="button" className="btn sm" disabled>
                    <Icon name="ext" />
                    Voir le site
                  </button>
                )}
              </div>
            </div>
            <dl className="kv split">
              <dt>Pointe vers</dt>
              <dd className="mono">—</dd>
              <dt>Certificat</dt>
              <dd>Créé à la première mise en ligne</dd>
              {project.kind === "site" ? (
                <>
                  <dt>Aperçus de branches</dt>
                  <dd className={settings.previews ? "mono" : undefined}>
                    {settings.previews ? `${project.subdomain}-<branche>.${DOMAIN}` : "Désactivés"}
                  </dd>
                </>
              ) : (
                <>
                  <dt>Sert à</dt>
                  <dd>
                    {project.kind === "api"
                      ? "Recevoir les appels des autres programmes"
                      : "Recevoir les interactions, les webhooks ou afficher un tableau de bord"}
                  </dd>
                </>
              )}
            </dl>
          </section>
        ) : (
          <section className="card" aria-label="Adresse publique">
            <Empty icon="globe" title="Pas encore d'adresse">
              Choisis un sous-domaine : l'enregistrement DNS et le certificat sont créés pour toi.
              <button type="button" className="btn" disabled={locked} onClick={() => setWanted(false)}>
                Finalement, pas d'adresse
              </button>
            </Empty>
          </section>
        )}
        <AddressForm key={project.subdomain} {...context} />
      </div>
      {address && (
        <section className="card flush" aria-labelledby="dns-title">
          <CardHead id="dns-title" title="Enregistrement DNS créé pour toi">
            <button type="button" className="btn sm ghost" disabled>
              Toute la zone
            </button>
          </CardHead>
          <Empty icon="globe" title="Aucun enregistrement">
            Il sera créé à la première mise en ligne.
          </Empty>
        </section>
      )}
    </>
  );
}
