import { sha256 } from "../sessions";
import { AccessLost, type HostModule } from "./contract";

const OAUTH = "https://backboard.railway.com/oauth";
const API = "https://backboard.railway.com/graphql/v2";

/**
 * La personne choisit elle-même les espaces de travail que le site peut utiliser. Railway exige `email` et `profile`
 * pour les lister : l'adresse e-mail reçue n'est ni lue ni gardée. Supprimer un projet est réservé aux administrateurs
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

/** Les espaces de travail que la personne a ouverts au site : c'est là que ses projets seront créés. */
async function workspaceNames(access: string): Promise<string[]> {
  const response = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${access}` },
    body: JSON.stringify({ query: "query { me { workspaces { id name } } }" }),
    signal: AbortSignal.timeout(8000),
  });
  const body = (await read("workspaces", response)) as { data?: { me?: { workspaces?: unknown } } };
  const workspaces = body.data?.me?.workspaces;
  if (!Array.isArray(workspaces)) throw new Error("railway_workspaces_shape");
  return workspaces.flatMap((workspace: { name?: unknown }) =>
    typeof workspace?.name === "string" && workspace.name.trim() ? [workspace.name.trim()] : [],
  );
}

export const railway: HostModule = {
  name: "Railway",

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
    const places = (await workspaceNames(access)).join(", ");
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
};
