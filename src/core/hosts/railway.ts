import { sha256 } from "../sessions";
import {
  AccessLost,
  HostBusy,
  HostGone,
  type HostModule,
  HostRefused,
  type LogLine,
  type Place,
  RepositoryDenied,
  type Run,
  type RunStatus,
} from "./contract";

const OAUTH = "https://backboard.railway.com/oauth";
const API = "https://backboard.railway.com/graphql/v2";

/**
 * La personne choisit elle-même les espaces de travail que le site peut utiliser. Railway exige `email` et `profile`
 * pour les lister : l'adresse e-mail n'est jamais gardée, et ne sert qu'à `githubUrl`. Supprimer un projet est réservé aux administrateurs
 * d'un espace : l'accès demandé est celui-là.
 */
const SCOPE = "openid email profile offline_access workspace:admin";

const LABEL_MAX = 60;

async function read(step: string, response: Response): Promise<Record<string, unknown>> {
  if (!response.ok) throw new Error(`railway_${step}_${response.status}`);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null) throw new Error(`railway_${step}_shape`);
  return body as Record<string, unknown>;
}

const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

/** Une demande à Railway. Un refus revient avec un statut 200 et un message : on en tire la raison, sans le journaliser. */
async function ask<T>(access: string, step: string, query: string, variables: object = {}): Promise<T> {
  const response = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${access}` },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(12_000),
  });
  if (response.status === 429) throw new HostBusy(`railway_${step}_429`);
  const { data, errors } = (await read(step, response)) as { data?: T | null; errors?: { message?: unknown }[] };
  if (errors?.length) {
    const message = String(errors[0]?.message);
    if (/access to the repo|can't read|repo(sitory)? not found/i.test(message))
      throw new RepositoryDenied(`railway_${step}_repository`);
    if (/not authorized|not found/i.test(message)) throw new HostGone(`railway_${step}_gone`);
    if (/rate limit|too many/i.test(message)) throw new HostBusy(`railway_${step}_busy`);
    throw new HostRefused(`railway_${step}_refused`);
  }
  if (!data) throw new Error(`railway_${step}_shape`);
  return data;
}

/** Les espaces de travail que la personne a ouverts au site : c'est là que ses projets sont créés. */
async function workspacesOf(access: string): Promise<{ id: string; name: string }[]> {
  const { me } = await ask<{ me?: { workspaces?: unknown } }>(
    access,
    "workspaces",
    "query { me { workspaces { id name } } }",
  );
  if (!Array.isArray(me?.workspaces)) throw new Error("railway_workspaces_shape");
  return me.workspaces.flatMap(({ id, name }: { id?: unknown; name?: unknown }) =>
    typeof name === "string" && name.trim() ? [{ id: String(id), name: name.trim() }] : [],
  );
}

const STATUSES: Record<string, RunStatus> = {
  BUILDING: "building",
  DEPLOYING: "deploying",
  SUCCESS: "ok",
  SLEEPING: "ok",
  FAILED: "failed",
  CRASHED: "failed",
  REMOVED: "removed",
  REMOVING: "removed",
  SKIPPED: "removed",
};

interface RawRun {
  id: string;
  status: string;
  createdAt: string;
  /** Vrai aussi pendant un démarrage : ne dit quelque chose que d'une version en ligne. */
  deploymentStopped?: boolean | null;
  meta?: { commitHash?: unknown; commitMessage?: unknown } | null;
}

const isPaused = ({ status, deploymentStopped }: RawRun) => status === "SUCCESS" && deploymentStopped === true;
const toRun = (raw: RawRun): Run => ({
  id: raw.id,
  status: isPaused(raw) ? "removed" : (STATUSES[raw.status] ?? "waiting"),
  paused: isPaused(raw),
  commit: typeof raw.meta?.commitHash === "string" ? raw.meta.commitHash : null,
  message: typeof raw.meta?.commitMessage === "string" ? raw.meta.commitMessage : null,
  at: Date.parse(raw.createdAt),
});

const RUNS = 5;
const LOG_LINES = 500;
const VARIABLES = 500;

const target = ({ project, environment }: Place, service: string) => ({
  projectId: project,
  environmentId: environment,
  serviceId: service,
});

export const railway: HostModule = {
  name: "Railway",
  installUrl: "https://github.com/apps/railway-app/installations/new",

  /**
   * Le départ que Railway utilise sur son propre site, sans le documenter : il relie GitHub, puis ouvre le choix des
   * dépôts. Partir de GitHub sans ce lien échoue au retour (« Invalid GitHub OAuth callback »). `connect` désigne le
   * compte Railway : sans lui, Railway pourrait en ouvrir un autre.
   */
  async githubUrl(access) {
    const { me } = await ask<{ me?: { email?: unknown } }>(access, "github", "query { me { email } }");
    if (!isText(me?.email, 320)) throw new Error("railway_github_shape");
    const state = btoa(new URLSearchParams({ connect: me.email }).toString());
    return `https://backboard.railway.com/login/github?${new URLSearchParams({ state, install: "1" })}`;
  },

  async authorizeUrl(app, { redirectUri, state, verifier }) {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: app.clientId,
      redirect_uri: redirectUri,
      scope: SCOPE,
      state,
      code_challenge: await sha256(verifier),
      code_challenge_method: "S256",
      // Sans cet écran, Railway ne donne pas d'accès durable.
      prompt: "consent",
    });
    return `${OAUTH}/auth?${query}`;
  },

  async openAccount(app, { redirectUri, verifier }, code) {
    const exchange = await fetch(`${OAUTH}/token`, {
      method: "POST",
      headers: { Accept: "application/json", Authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}` },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const { access_token: access, refresh_token: token } = await read("token", exchange);
    if (!isText(access, 10_000) || !isText(token, 10_000)) throw new Error("railway_token_shape");

    const profile = await fetch(`${OAUTH}/me`, {
      headers: { Accept: "application/json", Authorization: `Bearer ${access}` },
      signal: AbortSignal.timeout(8000),
    });
    const { sub, name } = await read("profile", profile);
    if (!isText(sub, 200)) throw new Error("railway_profile_shape");
    // Le nom des espaces dit où iront les projets. Le nom de la personne est souvent vide chez Railway.
    const places = (await workspacesOf(access)).map((workspace) => workspace.name).join(", ");
    const label = (places || (typeof name === "string" ? name.trim() : "")).slice(0, LABEL_MAX);
    return { externalId: sub, label: label || "Compte Railway", token };
  },

  async renew(app, token) {
    const exchange = await fetch(`${OAUTH}/token`, {
      method: "POST",
      headers: { Accept: "application/json", Authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}` },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: token }),
      signal: AbortSignal.timeout(8000),
    });
    if (exchange.status === 400) {
      // Seul ce refus est définitif. Une panne ou un secret du site refusé ne font pas perdre le compte.
      const refusal = (await exchange.json().catch(() => null)) as { error?: unknown } | null;
      if (refusal?.error === "invalid_grant") throw new AccessLost("railway_renew_refused");
      throw new Error("railway_renew_400");
    }
    const { access_token: access, refresh_token: next, expires_in: lifetime } = await read("renew", exchange);
    if (!isText(access, 10_000) || !isText(next, 10_000)) throw new Error("railway_renew_shape");
    return { access, token: next, lifetime: typeof lifetime === "number" && lifetime > 0 ? lifetime : 3600 };
  },
  async createPlace(access, name) {
    const [workspace] = await workspacesOf(access);
    if (!workspace) throw new HostRefused("railway_no_workspace");
    const { projectCreate: made } = await ask<{
      projectCreate: { id: string; environments: { edges: { node: { id: string } }[] } };
    }>(
      access,
      "project_create",
      `mutation ($input: ProjectCreateInput!) {
        projectCreate(input: $input) { id environments { edges { node { id } } } }
      }`,
      { input: { name, workspaceId: workspace.id } },
    );
    const environment = made.environments.edges[0]?.node.id;
    if (!environment) throw new Error("railway_project_create_shape");
    return { project: made.id, environment };
  },

  async createService(access, place, name) {
    const { serviceCreate: made } = await ask<{ serviceCreate: { id: string } }>(
      access,
      "service_create",
      "mutation ($input: ServiceCreateInput!) { serviceCreate(input: $input) { id } }",
      { input: { projectId: place.project, name } },
    );
    return made.id;
  },

  async configure(access, place, service, plan) {
    await ask(
      access,
      "configure",
      `mutation ($service: String!, $environment: String!, $input: ServiceInstanceUpdateInput!) {
        serviceInstanceUpdate(serviceId: $service, environmentId: $environment, input: $input)
      }`,
      {
        service,
        environment: place.environment,
        input: { rootDirectory: plan.folder, dockerfilePath: plan.dockerfile, buildCommand: plan.buildCommand },
      },
    );
  },

  async expose(access, place, service) {
    const { serviceDomainCreate: made } = await ask<{ serviceDomainCreate: { domain: string } }>(
      access,
      "expose",
      "mutation ($input: ServiceDomainCreateInput!) { serviceDomainCreate(input: $input) { domain } }",
      { input: { serviceId: service, environmentId: place.environment } },
    );
    // Cette adresse devient un lien sur le site : rien d'autre qu'un nom de domaine n'est accepté.
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(made.domain)) throw new Error("railway_expose_shape");
    return made.domain;
  },

  async connect(access, place, service, plan) {
    await ask(
      access,
      "connect",
      "mutation ($id: String!, $input: ServiceConnectInput!) { serviceConnect(id: $id, input: $input) { id } }",
      { id: service, input: { repo: plan.repository, branch: plan.branch } },
    );
    // Brancher un dépôt fait aussi déployer Railway à chaque push : c'est le site qui décide quand déployer.
    await ask(
      access,
      "auto_deploy",
      `mutation ($input: ServiceInstanceAutoDeployUpdateInput!) {
        serviceInstanceAutoDeployUpdate(input: $input) { enabled }
      }`,
      { input: { ...target(place, service), enabled: false } },
    );
  },

  async launch(access, place, service, commit) {
    const { serviceInstanceDeployV2: id } = await ask<{ serviceInstanceDeployV2: string }>(
      access,
      "launch",
      `mutation ($service: String!, $environment: String!, $commit: String, $auto: ServiceInstanceAutoDeployUpdateInput!) {
        serviceInstanceAutoDeployUpdate(input: $auto) { enabled }
        serviceInstanceDeployV2(serviceId: $service, environmentId: $environment, commitSha: $commit)
      }`,
      { service, environment: place.environment, commit, auto: { ...target(place, service), enabled: false } },
    );
    return id;
  },

  async pause(access, run) {
    await ask(access, "pause", "mutation ($id: String!) { deploymentStop(id: $id) }", { id: run });
  },

  async resume(access, run) {
    await ask(access, "resume", "mutation ($id: String!) { deploymentRestart(id: $id) }", { id: run });
  },

  async removeRun(access, run) {
    await ask(access, "run_remove", "mutation ($id: String!) { deploymentRemove(id: $id) }", { id: run });
  },

  async readRuns(access, place, services) {
    const names = services.map((_, index) => `s${index}`);
    const found = await ask<Record<string, { edges: { node: RawRun }[] }>>(
      access,
      "runs",
      `query (${names.map((name) => `$${name}: DeploymentListInput!`).join(", ")}) {
        ${names
          .map(
            (name) =>
              `${name}: deployments(input: $${name}, first: ${RUNS}) { edges { node { id status createdAt deploymentStopped meta } } }`,
          )
          .join("\n")}
      }`,
      Object.fromEntries(
        services.map((serviceId, index) => [
          `s${index}`,
          { projectId: place.project, environmentId: place.environment, serviceId },
        ]),
      ),
    );
    return new Map(
      services.map((service, index) => [
        service,
        (found[`s${index}`]?.edges ?? []).map(({ node }) => toRun(node)).sort((a, b) => a.at - b.at),
      ]),
    );
  },

  async readLogs(access, run, source) {
    const { lines } = await ask<{ lines: { timestamp: string; severity: string | null; message: string }[] }>(
      access,
      "logs",
      `query ($id: String!) {
        lines: ${source === "build" ? "buildLogs" : "deploymentLogs"}(deploymentId: $id, limit: ${LOG_LINES}) {
          timestamp severity message
        }
      }`,
      { id: run },
    );
    return lines.map(
      ({ timestamp, severity, message }): LogLine => ({
        at: Date.parse(timestamp),
        text: message,
        error: /^(err|error|fatal|critical)$/i.test(severity ?? ""),
      }),
    );
  },

  async readVariables(access, place, service) {
    // La demande `variables` de Railway rend les valeurs. Celle-ci ne donne que les noms : elle seule est permise ici.
    const { environment } = await ask<{
      environment: { variables: { edges: { node: { name: string; serviceId: string | null; updatedAt: string } }[] } };
    }>(
      access,
      "variables",
      `query ($id: String!) {
        environment(id: $id) { variables(first: ${VARIABLES}) { edges { node { name serviceId updatedAt } } } }
      }`,
      { id: place.environment },
    );
    return environment.variables.edges
      .filter(({ node }) => node.serviceId === service)
      .map(({ node }) => ({ name: node.name, at: Date.parse(node.updatedAt) }));
  },

  async setVariable(access, place, service, name, value) {
    await ask(access, "variable_set", "mutation ($input: VariableUpsertInput!) { variableUpsert(input: $input) }", {
      input: { ...target(place, service), name, value, skipDeploys: true },
    });
  },

  async removeVariable(access, place, service, name) {
    await ask(access, "variable_delete", "mutation ($input: VariableDeleteInput!) { variableDelete(input: $input) }", {
      input: { ...target(place, service), name },
    });
  },

  async removeService(access, service) {
    await ask(access, "service_delete", "mutation ($id: String!) { serviceDelete(id: $id) }", { id: service });
  },

  async removePlace(access, place) {
    await ask(access, "project_delete", "mutation ($id: String!) { projectDelete(id: $id) }", { id: place.project });
  },
};
