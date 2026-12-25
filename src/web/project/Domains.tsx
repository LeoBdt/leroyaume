import { type FormEvent, useState } from "react";
import { updateService } from "../api";
import { addressOf, DOMAIN } from "../labels";
import { SUBDOMAIN_MAX, subdomainMessage, suggestSubdomain } from "../subdomain";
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

export function ReleaseAddress({
  details: { project },
  service,
  act,
  onClose,
}: Pick<Context, "act" | "details" | "service"> & { onClose: () => void }) {
  const address = addressOf(service);
  return (
    <Confirm
      title={`Retirer ${address} ?`}
      action="Retirer"
      danger
      onConfirm={() => {
        onClose();
        act(() => updateService(project.id, service.id, { subdomain: null }), `${address} est libérée`);
      }}
      onClose={onClose}
    >
      <p>
        L'adresse cessera de répondre et redeviendra disponible pour un autre projet.{" "}
        {project.services.length > 1 ? service.name : project.name} restera sans adresse publique.
      </p>
    </Confirm>
  );
}

function AddressForm(context: Context) {
  const { details, service, projects, busy, act } = context;
  const { project } = details;
  const named = project.services.length > 1 ? `${project.name}-${service.name}` : project.name;
  const [value, setValue] = useState(service.subdomain ?? suggestSubdomain(named));
  const [removing, setRemoving] = useState(false);
  const locked = busy || !project.access.manage;
  const problem = value ? subdomainMessage(value, projects, service.id) : "Indique un sous-domaine.";
  const current = value === service.subdomain;
  const hint = current
    ? "L'ancienne adresse cessera de répondre dès l'enregistrement."
    : `${value}.${DOMAIN} est disponible.`;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (problem || current) return;
    act(() => updateService(project.id, service.id, { subdomain: value }), `${value}.${DOMAIN} est à ${project.name}`);
  };
  return (
    <section className="card" aria-labelledby="change-title">
      <CardHead id="change-title" title={service.subdomain ? "Changer de sous-domaine" : "Attribuer un sous-domaine"} />
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Sous-domaine" hint={hint} error={problem}>
          {(field) => (
            <div className="addon">
              <input
                {...field}
                className="inp mono"
                value={value}
                maxLength={SUBDOMAIN_MAX}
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
            {service.subdomain ? "Changer l'adresse" : "Attribuer"}
          </button>
          {service.subdomain && (
            <button type="button" className="btn danger" disabled={locked} onClick={() => setRemoving(true)}>
              Retirer l'adresse
            </button>
          )}
        </div>
      </form>
      {removing && <ReleaseAddress {...context} onClose={() => setRemoving(false)} />}
    </section>
  );
}

export function Domains(context: Context) {
  const { details, settings, service, busy } = context;
  const { project } = details;
  const [wanted, setWanted] = useState(service.kind !== "bot");
  const address = addressOf(service);
  const locked = busy || !project.access.manage;

  if (!address && !wanted) {
    return (
      <div className="cols half">
        <section className="card" aria-labelledby="address-title">
          <CardHead id="address-title" title="Adresse publique">
            <Pill tone="off">Pas nécessaire</Pill>
          </CardHead>
          <p className="para">
            {service.alwaysOn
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
            <div className={service.kind === "site" ? undefined : "between"}>
              <p className={service.kind === "site" ? "address trunc para" : "address trunc"}>https://{address}</p>
              <div className="flex wrap">
                <CopyButton text={`https://${address}`} small />
                {service.kind === "site" && (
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
              {service.kind === "site" ? (
                <>
                  <dt>Aperçus de branches</dt>
                  <dd className={settings.previews ? "mono" : undefined}>
                    {settings.previews ? `${service.subdomain}-<branche>.${DOMAIN}` : "Désactivés"}
                  </dd>
                </>
              ) : (
                <>
                  <dt>Sert à</dt>
                  <dd>
                    {service.kind === "api"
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
        <AddressForm key={service.subdomain} {...context} />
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
