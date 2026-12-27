import { useState } from "react";
import { chooseHost, connectHost, leaveHost } from "../api";
import { deploymentOf, PROVIDERS } from "../deployment";
import { Hosts, useHostAccounts } from "../new-project/Hosts";
import { ProviderTag } from "../ProjectCard";
import { CardHead, Confirm, Field, Icon } from "../ui";
import type { Context } from "./context";

type Choice = Pick<NonNullable<Context["details"]["project"]["host"]>, "id" | "shared">;

function Choosing({ context, onClose }: { context: Context; onClose: () => void }) {
  const { details, act } = context;
  const { project } = details;
  const hosts = useHostAccounts();
  const [choice, setChoice] = useState<Choice | null>(project.host);
  return (
    <Confirm
      title="Où le faire tourner ?"
      action="Choisir"
      disabled={!choice}
      onConfirm={() => {
        onClose();
        if (choice) {
          const { id, shared } = choice;
          act(() => chooseHost(project.id, { id, shared }), `Hébergeur : ${PROVIDERS[id]}`);
        }
      }}
      onClose={onClose}
    >
      <Hosts
        hosts={hosts}
        choice={choice}
        onChoose={setChoice}
        onLink={(host) => act(() => connectHost(host, false))}
        alwaysOn={project.services.some(({ alwaysOn }) => alwaysOn)}
        suggested={null}
      />
    </Confirm>
  );
}

/** Où le projet tourne. Une fois créé chez un hébergeur, il faut l'en retirer pour en changer. */
export function HostCard(context: Context) {
  const { details, me, busy, act } = context;
  const { project } = details;
  const [asking, setAsking] = useState<"choose" | "leave" | null>(null);
  const [typed, setTyped] = useState("");
  const { provider } = deploymentOf(project);
  const name = provider && PROVIDERS[provider];
  const account = project.host?.shared
    ? "le compte du Royaume"
    : project.ownerId === me.id
      ? "ton compte"
      : `le compte de ${project.ownerName}`;
  const close = () => {
    setAsking(null);
    setTyped("");
  };
  const leave = () => {
    close();
    act(async () => {
      const { left } = await leaveHost(project.id, typed);
      return left && `Retiré du site. Le compte n'est plus relié : supprime-le aussi chez ${name}.`;
    }, `Le projet n'est plus chez ${name}`);
  };
  return (
    <section className="card" aria-labelledby="host-title">
      <CardHead id="host-title" title="Hébergeur">
        <ProviderTag provider={provider} />
      </CardHead>
      <p className="soft para">
        {!name
          ? "Le projet ne tourne encore nulle part."
          : project.hosted
            ? `Il tourne sur ${account}.`
            : `Il tournera sur ${account}.`}
      </p>
      {project.hosted ? (
        <button
          type="button"
          className="btn danger"
          disabled={busy || !project.access.own}
          onClick={() => setAsking("leave")}
        >
          <Icon name="trash" />
          Retirer de {name}
        </button>
      ) : (
        <button
          type="button"
          className="btn"
          disabled={busy || project.ownerId !== me.id}
          onClick={() => setAsking("choose")}
        >
          <Icon name="refresh" />
          {name ? "Changer d'hébergeur" : "Choisir un hébergeur"}
        </button>
      )}
      {asking === "choose" && <Choosing context={context} onClose={close} />}
      {asking === "leave" && (
        <Confirm
          title={`Retirer ${project.name} de ${name} ?`}
          action={`Retirer de ${name}`}
          danger
          disabled={typed !== project.name}
          onConfirm={leave}
          onClose={close}
        >
          <p>
            Il s'arrête, et tout ce qu'il a chez {name} est supprimé : ses variables, ses données et son adresse. Sa
            fiche et son équipe restent ici.
          </p>
          <Field label={`Écris « ${project.name} » pour confirmer`}>
            {(field) => (
              <input
                {...field}
                className="inp"
                value={typed}
                autoComplete="off"
                onChange={(event) => setTyped(event.target.value)}
              />
            )}
          </Field>
        </Confirm>
      )}
    </section>
  );
}
