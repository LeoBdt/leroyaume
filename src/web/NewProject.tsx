import { useEffect, useRef, useState } from "react";
import {
  connectHost,
  createProject,
  type Host,
  inspectRepository,
  type Member,
  type Project,
  type Repository,
  setIcon,
} from "./api";
import { readResult } from "./HostAccounts";
import { ICON_SCREEN } from "./IconPicker";
import { toPng } from "./icon";
import { DOMAIN, KIND_LABELS } from "./labels";
import {
  type Draft,
  emptyDraft,
  keptServices,
  ofRepository,
  problemsOf,
  servicesReady,
  toInput,
  withDetection,
} from "./new-project/draft";
import { firstChoice, HostLine, useHostAccounts } from "./new-project/Hosts";
import {
  COMING,
  Coming,
  HostStep,
  KindStep,
  NameStep,
  RecapStep,
  RepositoryStep,
  SERVICE_SCREEN,
  ServicesStep,
} from "./new-project/Steps";
import { BottomBar, TopActions, usePhone, useTop } from "./phone";
import { askDeploy } from "./project/deploying";
import { useGithub } from "./Repository";
import { Link, navigate, useScreen } from "./router";
import { AgentCard, CardHead, Icon, PageHead } from "./ui";

const STEPS = ["Dépôt", "Type", "Hébergeur", "Nom et adresse", "Récapitulatif"];
/** Avec plusieurs services, chacun choisit son adresse à la deuxième étape. */
const STEPS_FOR_SEVERAL = ["Dépôt", "Services", "Hébergeur", "Nom", "Récapitulatif"];
const LAST = STEPS.length - 1;

function Stepper({ steps, step, onGo }: { steps: string[]; step: number; onGo: (step: number) => void }) {
  return (
    <ol className="stepper" aria-label="Étapes">
      {steps.map((name, index) => (
        <li key={name} className={index < step ? "done" : undefined} aria-current={index === step ? "step" : undefined}>
          {index < step ? (
            <button type="button" aria-label={`Revenir à : ${name}`} onClick={() => onGo(index)}>
              <i>
                <Icon name="check" />
              </i>
              <span className="step-name">{name}</span>
            </button>
          ) : (
            <>
              <i>{index + 1}</i>
              <span className="step-name">{name}</span>
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

/** La saisie, gardée le temps d'aller relier un compte chez l'hébergeur : la page est rechargée au retour. */
const KEPT = "nouveau-projet";

function keep(draft: Draft, step: number): void {
  // Une image envoyée ne se range pas : au retour, le projet reprend l'icône de son dépôt ou ses initiales.
  const icon = draft.icon?.from === "repository" ? draft.icon : null;
  try {
    sessionStorage.setItem(KEPT, JSON.stringify({ draft: { ...draft, icon, host: undefined }, step }));
  } catch {
    // Sans rangement, la création reprend au début.
  }
}

function kept(): { draft: Draft; step: number } | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as { draft: Draft; step: number } | null;
    return saved?.draft.repository && saved.draft.services.length > 0 ? saved : null;
  } catch {
    return null;
  }
}

/** La même demande, à écrire à un agent. */
function agentRequest({ repository, services }: Draft, named: boolean): string {
  const [{ reachable, subdomain }] = services;
  const address =
    named && services.length === 1 && reachable && subdomain ? `, à l'adresse ${subdomain}.${DOMAIN}` : "";
  return `Crée un projet dans le Royaume avec mon dépôt ${repository?.name ?? "toi/ton-depot"}${address}.`;
}

function Side({ draft, step, owner, quota }: { draft: Draft; step: number; owner: string; quota: string | null }) {
  const { repository } = draft;
  const kept = keptServices(draft);
  const several = draft.services.length > 1;
  const main = kept.find(({ reachable }) => reachable);
  const named = several ? step > 0 : step > 2;
  const address = !repository
    ? "—"
    : !main
      ? "Aucune, pas nécessaire"
      : named && main.subdomain
        ? `${main.subdomain}.${DOMAIN}`
        : "—";
  // Le récapitulatif dit déjà tout du projet : à côté, il reste à dire ce que sa création va faire.
  if (step === LAST) {
    return (
      <div className="col">
        <section className="card grow" aria-labelledby="side-title">
          <CardHead id="side-title" title={COMING} />
          <Coming draft={draft} />
        </section>
        <AgentCard>{agentRequest(draft, true)}</AgentCard>
      </div>
    );
  }
  return (
    <div className="col follow">
      <section className="card" aria-labelledby="side-title">
        <CardHead id="side-title" title="Ton projet" />
        <dl className="kv">
          <dt>Dépôt</dt>
          <dd className="mono">{repository?.name ?? "—"}</dd>
          <dt>{several ? "Services" : "Type"}</dt>
          <dd>
            {!repository
              ? "—"
              : several
                ? kept.map(({ name }) => name).join(", ") || "—"
                : KIND_LABELS[draft.services[0].kind].name}
          </dd>
          <dt>Hébergeur</dt>
          <dd>{repository && draft.host ? <HostLine choice={draft.host} /> : "—"}</dd>
          <dt>Nom</dt>
          <dd>{(step > 2 && draft.name.trim()) || "—"}</dd>
          <dt>Adresse</dt>
          <dd className={address.includes(DOMAIN) ? "mono" : undefined}>{address}</dd>
          <dt>Branche</dt>
          <dd className="mono">{repository?.defaultBranch ?? "—"}</dd>
          <dt>Responsable</dt>
          <dd>{owner}</dd>
          {quota && (
            <>
              <dt>Tes projets</dt>
              <dd>{quota}</dd>
            </>
          )}
        </dl>
      </section>
      <AgentCard>{agentRequest(draft, step > 2)}</AgentCard>
    </div>
  );
}

export function NewProject({
  projects,
  me,
  onChanged,
}: {
  projects: Project[];
  me: Member;
  onChanged: () => Promise<void>;
}) {
  const source = useGithub();
  const phone = usePhone();
  // Chaque étape est dans l'historique : le bouton retour du navigateur revient à la précédente.
  const [reached, advance] = useScreen("etape");
  const [service] = useScreen(SERVICE_SCREEN);
  const [icon] = useScreen(ICON_SCREEN);
  const [draft, setDraft] = useState<Draft>(() => kept()?.draft ?? emptyDraft());
  const hosts = useHostAccounts();
  // Une page rechargée a perdu sa saisie : elle reprend au début.
  const step = draft.repository ? Math.min(Number(reached ?? 0), LAST) : 0;
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(readResult);
  const content = useRef<HTMLDivElement>(null);
  const latest = useRef<number | null>(null);

  const several = draft.services.length > 1;
  const problems = problemsOf(draft, projects);
  const owned = projects.filter((project) => project.ownerId === me.id).length;
  const full = !me.founder && owned >= me.projectLimit;
  const blocked =
    full ||
    busy ||
    (step === 0 && (!draft.repository || reading)) ||
    (step === 1 && several && !servicesReady(draft, problems)) ||
    (step === 3 && (Boolean(problems.name || problems.description) || !servicesReady(draft, problems)));

  const go = (next: number) => {
    setError(null);
    if (next > step) advance(String(next));
    else if (next < step) history.go(next - step);
  };
  // Au retour de l'hébergeur, la création reprend à l'étape quittée.
  const resumed = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: une seule fois, à l'arrivée.
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const saved = kept();
    sessionStorage.removeItem(KEPT);
    if (location.search) history.replaceState(history.state, "", location.pathname);
    if (saved && saved.step > 0) advance(String(Math.min(saved.step, LAST)));
  }, []);
  // Tant que la personne n'a rien choisi, le site propose son compte.
  useEffect(() => {
    if (hosts && draft.host === undefined) setDraft((current) => ({ ...current, host: firstChoice(hosts) }));
  }, [hosts, draft.host]);
  const link = (host: Host["id"]) => {
    keep(draft, step);
    connectHost(host, false).catch((failure: Error) => setError(failure.message));
  };
  const steps = several ? STEPS_FOR_SEVERAL : STEPS;
  // Sur téléphone, un service ou l'icône à régler prend tout l'écran, avec son propre titre.
  const aside = phone && step > 0 && Boolean(service || icon);
  useTop(phone && !aside ? { title: steps[step] ?? "", back: step > 0 ? true : "/projets" } : null);
  // Le clavier et le lecteur d'écran suivent le changement d'étape.
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: l'effet suit l'étape affichée.
  useEffect(() => {
    if (!first.current) {
      content.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    first.current = false;
  }, [step]);

  const pick = async (repository: Repository) => {
    latest.current = repository.id;
    setDraft(ofRepository(repository));
    setReading(true);
    setError(null);
    try {
      const detection = await inspectRepository(repository.id);
      // Un autre dépôt a pu être choisi pendant la lecture.
      if (latest.current !== repository.id) return;
      const [icon] = detection.icons;
      setDraft((current) => ({
        ...withDetection(current, detection),
        icons: detection.icons,
        icon: icon ? { from: "repository", repository: repository.id, path: icon } : null,
      }));
    } catch (failure) {
      if (latest.current !== repository.id) return;
      setError(`${(failure as Error).message} Tu peux continuer et choisir le type toi-même.`);
    }
    setReading(false);
  };
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const project = await createProject(toInput(draft));
      // Le projet existe déjà : sans son icône, il garde ses initiales, et elle se choisit dans Réglages.
      if (draft.icon)
        await toPng(draft.icon)
          .then(
            (image) => setIcon(project.id, image),
            () => {},
          )
          .catch(() => {});
      await onChanged();
      if (project.host) askDeploy(project.id);
      navigate(`/projets/${project.id}`, true);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  const props = {
    draft,
    problems,
    reading,
    onChange: (next: Partial<Draft>) => setDraft({ ...draft, ...next }),
    hosting: { hosts, onLink: link },
  };
  const banner = full && (
    <p className="banner">
      Tu as atteint ta limite de projets. Efface un projet de la corbeille, ou demande une place de plus à un Fullonce.
    </p>
  );
  const body = (
    <div className="step-body" ref={content} tabIndex={-1}>
      {step === 0 && <RepositoryStep {...props} projects={projects} source={source} onPick={pick} />}
      {step === 1 && (several ? <ServicesStep {...props} /> : <KindStep {...props} />)}
      {step === 2 && <HostStep {...props} />}
      {step === 3 && <NameStep {...props} />}
      {step === LAST && <RecapStep {...props} owner={me.displayName} />}
    </div>
  );
  const failure = error && (
    <p className="status bad below" role="alert">
      {error}
    </p>
  );
  const next =
    step < LAST ? (
      <button type="button" className="btn pri" disabled={blocked} onClick={() => go(step + 1)}>
        Continuer
        {!phone && <Icon name="chevron" />}
      </button>
    ) : (
      <button type="button" className="btn gold" disabled={blocked} onClick={create}>
        <Icon name="plus" />
        {draft.host ? "Créer et déployer" : "Créer le projet"}
      </button>
    );

  if (phone) {
    return (
      <>
        {!aside && (
          <>
            <TopActions>
              <span className="soft nowrap">
                {step + 1} sur {steps.length}
              </span>
            </TopActions>
            <ol className="progress" aria-label="Étapes">
              {steps.map((name, index) => (
                <li
                  key={name}
                  className={index < step ? "done" : undefined}
                  aria-current={index === step ? "step" : undefined}
                >
                  <span className="sr">{name}</span>
                </li>
              ))}
            </ol>
            {banner}
          </>
        )}
        <section className="wizard" aria-label={steps[step]}>
          {body}
          {failure}
        </section>
        {!aside && <BottomBar>{next}</BottomBar>}
      </>
    );
  }
  return (
    <>
      <PageHead title="Nouveau projet" sub="Moins d'une minute. Rien n'est créé avant la dernière étape." />
      {banner}
      <Stepper steps={steps} step={step} onGo={go} />
      <div className="cols">
        <section className="card wizard" aria-labelledby="step-title">
          {body}
          {failure}
          <div className="between wizard-foot">
            <Link className="btn ghost" href="/projets">
              Annuler
            </Link>
            <div className="flex">
              {step > 0 && (
                <button type="button" className="btn" disabled={busy} onClick={() => go(step - 1)}>
                  <Icon name="back" />
                  Retour
                </button>
              )}
              {next}
            </div>
          </div>
        </section>
        <Side
          draft={draft}
          step={step}
          owner={me.displayName}
          quota={me.founder ? null : `${owned} sur ${me.projectLimit}`}
        />
      </div>
    </>
  );
}
