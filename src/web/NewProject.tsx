import { useEffect, useRef, useState } from "react";
import { createProject, inspectRepository, type Member, type Project, type Repository } from "./api";
import { DOMAIN } from "./labels";
import { chooseKind, type Draft, EMPTY, ofRepository, problemsOf, toInput } from "./new-project/draft";
import { KindStep, NameStep, RecapStep, RepositoryStep, typeLine } from "./new-project/Steps";
import { useGithub } from "./Repository";
import { Link, navigate } from "./router";
import { CardHead, Icon, PageHead } from "./ui";

const STEPS = ["Dépôt", "Type et hébergeur", "Nom et adresse", "Récapitulatif"];
const LAST = STEPS.length - 1;

function Stepper({ step, onGo }: { step: number; onGo: (step: number) => void }) {
  return (
    <ol className="stepper" aria-label="Étapes">
      {STEPS.map((name, index) => (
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

/** La même demande, à écrire à un agent. */
function agentRequest({ repository, reachable, subdomain }: Draft, named: boolean): string {
  const address = named && reachable && subdomain ? `, à l'adresse ${subdomain}.${DOMAIN}` : "";
  return `Crée un projet dans le Royaume avec mon dépôt ${repository?.name ?? "toi/ton-depot"}${address}.`;
}

function Side({ draft, step, owner, quota }: { draft: Draft; step: number; owner: string; quota: string | null }) {
  const { repository } = draft;
  const named = step > 1;
  const address = !repository
    ? "—"
    : !draft.reachable
      ? "Aucune, pas nécessaire"
      : named && draft.subdomain
        ? `${draft.subdomain}.${DOMAIN}`
        : "—";
  return (
    <div className="col">
      <section className="card grow" aria-labelledby="side-title">
        <CardHead id="side-title" title="Ton projet" />
        <dl className="kv">
          <dt>Dépôt</dt>
          <dd className="mono">{repository?.name ?? "—"}</dd>
          <dt>Type</dt>
          <dd>{repository ? typeLine(draft) : "—"}</dd>
          <dt>Hébergeur</dt>
          <dd>—</dd>
          <dt>Nom</dt>
          <dd>{(named && draft.name.trim()) || "—"}</dd>
          <dt>Adresse</dt>
          <dd className={address.includes(DOMAIN) ? "mono" : undefined}>{address}</dd>
          <dt>Branche</dt>
          <dd className="mono">{repository?.defaultBranch ?? "—"}</dd>
          <dt>Responsable</dt>
          <dd>{owner}</dd>
          <dt>Déploiement</dt>
          <dd>À chaque push</dd>
          {quota && (
            <>
              <dt>Tes projets</dt>
              <dd>{quota}</dd>
            </>
          )}
        </dl>
      </section>
      <section className="card gold" aria-labelledby="agent-title">
        <CardHead id="agent-title" title="Ou demande à ton agent">
          <button type="button" className="btn sm" disabled>
            <Icon name="copy" />
            Copier
          </button>
        </CardHead>
        <p>« {agentRequest(draft, named)} »</p>
      </section>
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
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const latest = useRef<number | null>(null);

  const problems = problemsOf(draft, projects);
  const owned = projects.filter((project) => project.ownerId === me.id).length;
  const full = !me.founder && owned >= me.projectLimit;
  const blocked =
    full ||
    busy ||
    (step === 0 && (!draft.repository || reading)) ||
    (step === 2 && Object.values(problems).some(Boolean));

  const go = (next: number) => {
    setStep(next);
    setError(null);
  };
  // Le clavier et le lecteur d'écran suivent le changement d'étape.
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: l'effet suit l'étape affichée.
  useEffect(() => {
    if (!first.current) {
      body.current?.focus({ preventScroll: true });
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
      setDraft((current) => ({ ...current, detection, ...chooseKind(detection.kind ?? "site", detection) }));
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
      await onChanged();
      navigate(`/projets/${project.id}`, true);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  const props = { draft, problems, reading, onChange: (next: Partial<Draft>) => setDraft({ ...draft, ...next }) };
  return (
    <>
      <PageHead title="Nouveau projet" sub="Quatre étapes, moins d'une minute. Rien n'est créé avant la dernière." />
      {full && (
        <p className="banner">
          Tu as atteint ta limite de projets. Efface un projet de la corbeille, ou demande une place de plus à un
          Fullonce.
        </p>
      )}
      <Stepper step={step} onGo={go} />
      <div className="cols">
        <section className="card wizard" aria-labelledby="step-title">
          <div className="step-body" ref={body} tabIndex={-1}>
            {step === 0 && <RepositoryStep {...props} projects={projects} source={source} onPick={pick} />}
            {step === 1 && <KindStep {...props} />}
            {step === 2 && <NameStep {...props} />}
            {step === LAST && <RecapStep {...props} owner={me.displayName} />}
          </div>
          {error && (
            <p className="status bad below" role="alert">
              {error}
            </p>
          )}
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
              {step < LAST ? (
                <button type="button" className="btn pri" disabled={blocked} onClick={() => go(step + 1)}>
                  Continuer
                  <Icon name="chevron" />
                </button>
              ) : (
                <button type="button" className="btn gold" disabled={blocked} onClick={create}>
                  <Icon name="plus" />
                  Créer le projet
                </button>
              )}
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
