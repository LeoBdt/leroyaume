import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sealPlace } from "../src/core/host-accounts";
import { seal, unseal } from "../src/core/seal";
import { sha256 } from "../src/core/sessions";
import { call, errorOf, ORIGIN, signIn } from "./helpers";

type Person = Awaited<ReturnType<typeof signIn>>;

afterEach(() => vi.restoreAllMocks());

const TOKEN = "acces-durable-de-test";

/** Faux Railway : répond comme sa documentation et note ce qu'on lui envoie. */
function fakeRailway({
  token = {},
  profile = {},
  workspaces = [],
  status = 200,
}: {
  token?: object;
  profile?: object;
  workspaces?: string[];
  status?: number;
} = {}) {
  const requests: { url: string; body: string; authorization: string | null }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init as RequestInit);
    const { url } = request;
    requests.push({ url, body: await request.text(), authorization: request.headers.get("Authorization") });
    if (url.endsWith("/oauth/token")) {
      return Response.json({ access_token: "acces-court-de-test", refresh_token: TOKEN, ...token }, { status });
    }
    if (url.endsWith("/graphql/v2")) {
      return Response.json({ data: { me: { workspaces: workspaces.map((name, id) => ({ id: `w${id}`, name })) } } });
    }
    return Response.json({ sub: "user_1", name: "Léo", email: "leo@exemple.test", ...profile });
  });
  return requests;
}

const start = (who: Person, body: unknown, headers: Record<string, string> = who.headers) =>
  call("/api/hosts/railway", { method: "POST", headers, body: JSON.stringify(body) });
const unlink = (who: Person, shared: boolean) =>
  call("/api/hosts/railway", { method: "DELETE", headers: who.headers, body: JSON.stringify({ shared }) });

async function begin(who: Person, shared = false) {
  const response = await start(who, { from: "/membres/1", shared });
  expect(response.status).toBe(200);
  const url = new URL(((await response.json()) as { url: string }).url);
  const setCookie = response.headers.get("Set-Cookie") ?? "";
  return { url, setCookie, cookie: setCookie.split(";")[0] ?? "", state: url.searchParams.get("state") ?? "" };
}

const finish = (who: Person, cookie: string, query: string) =>
  call(`/api/railway/callback?${query}`, { headers: { Cookie: `${who.cookie}; ${cookie}` } });

async function link(who: Person, shared = false) {
  const { cookie, state } = await begin(who, shared);
  return (await finish(who, cookie, `code=abc&state=${state}`)).headers.get("Location");
}

interface Listed {
  ready: boolean;
  mine: { label: string } | null;
  shared?: { label: string } | null;
}
const read = async (who: Person) => ((await (await who.get("/api/hosts")).json()) as { hosts: [Listed] }).hosts[0];

const rows = async (table: string) => JSON.stringify((await env.DB.prepare(`SELECT * FROM ${table}`).all()).results);

describe("chiffrement des accès", () => {
  it("ne se relit qu'avec la bonne clé et à la bonne place", async () => {
    const key = env.HOST_TOKENS_KEY;
    const sealed = await seal(key, "ici", TOKEN);
    expect(sealed).not.toContain(TOKEN);
    expect(await seal(key, "ici", TOKEN)).not.toBe(sealed);
    expect(await unseal(key, "ici", sealed)).toBe(TOKEN);
    await expect(unseal(key, "ailleurs", sealed)).rejects.toThrow();
    await expect(unseal(btoa("a".repeat(32)), "ici", sealed)).rejects.toThrow();
    await expect(seal(btoa("trop court"), "ici", TOKEN)).rejects.toThrow("seal_key_size");
  });
});

describe("départ vers l'hébergeur", () => {
  it("protège l'échange et ne montre aucun secret", async () => {
    const { url, setCookie, state } = await begin(await signIn());
    expect(url.origin + url.pathname).toBe("https://backboard.railway.com/oauth/auth");
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/railway/callback`);
    expect(url.searchParams.get("prompt")).toBe("consent");
    const [stored, verifier = ""] = setCookie.replace("__Host-hebergeur=", "").split(".");
    expect(stored).toBe(state);
    expect(url.searchParams.get("code_challenge")).toBe(await sha256(verifier));
    expect(url.href).not.toContain("secret-railway-de-test");
    expect(url.href).not.toContain(verifier);
    for (const flag of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) expect(setCookie).toContain(flag);
    expect(setCookie).not.toContain("Domain");
  });

  it("exige une session, notre origine et le jeton anti-falsification", async () => {
    const who = await signIn();
    for (const method of ["POST", "DELETE"]) {
      const attempt = async (headers: Record<string, string>) =>
        (await call("/api/hosts/railway", { method, headers, body: '{"from":"/moi","shared":false}' })).status;
      const { Cookie: _cookie, ...anonymous } = who.headers;
      const { "X-CSRF-Token": _token, ...unproven } = who.headers;
      expect(await attempt(anonymous)).toBe(401);
      expect(await attempt(unproven)).toBe(403);
      expect(await attempt({ ...who.headers, Origin: "https://projet.royaume.test" })).toBe(403);
      expect(await attempt(who.headers)).toBe(200);
    }
  });

  it("refuse une page extérieure, un choix flou et un hébergeur inconnu", async () => {
    const who = await signIn();
    for (const body of [
      { from: "//ailleurs.example", shared: false },
      { from: "/moi" },
      { from: "/moi", shared: "oui" },
      null,
    ]) {
      expect((await start(who, body)).status).toBe(400);
    }
    const unknown = await call("/api/hosts/ailleurs", { method: "POST", headers: who.headers, body: "{}" });
    expect(unknown.status).toBe(404);
  });
});

describe("compte personnel", () => {
  it("garde l'accès chiffré et ne le montre nulle part", async () => {
    const who = await signIn();
    const requests = fakeRailway();
    expect(await link(who)).toBe("/membres/1?railway=ok");
    expect(await read(who)).toMatchObject({ ready: true, mine: { label: "Léo" } });
    expect(requests[0]?.body).toContain("code=abc");
    expect(requests[0]?.authorization).toBe(`Basic ${btoa("railway-de-test:secret-railway-de-test")}`);

    const answer = await (await who.get("/api/hosts")).text();
    const stored = await rows("host_accounts");
    for (const text of [answer, stored, await rows("audit_log")]) {
      for (const secret of [TOKEN, "acces-court-de-test", "leo@exemple.test"]) expect(text).not.toContain(secret);
    }
    const row = await env.DB.prepare("SELECT token FROM host_accounts WHERE member_id = ?")
      .bind(who.id)
      .first<{ token: string }>();
    expect(answer).not.toContain(row?.token);
    expect(await unseal(env.HOST_TOKENS_KEY, sealPlace("railway", who.id), row?.token ?? "")).toBe(TOKEN);
  });

  it("ne se montre qu'à la personne, se remplace et s'oublie", async () => {
    const [who, other] = [await signIn(), await signIn("fullonce")];
    fakeRailway();
    await link(who);
    vi.restoreAllMocks();
    fakeRailway({ profile: { sub: "user_2", name: "  " } });
    await link(who);
    expect((await read(who)).mine?.label).toBe("Compte Railway");
    vi.restoreAllMocks();
    // Les espaces de travail ouverts au site disent où iront les projets : ils passent avant le nom.
    fakeRailway({ workspaces: ["Atelier de Léo", " ", "ACME"] });
    await link(who);
    expect((await read(who)).mine?.label).toBe("Atelier de Léo, ACME");
    expect((await read(other)).mine).toBeNull();
    expect((await unlink(other, false)).status).toBe(200);
    expect((await read(who)).mine).not.toBeNull();
    expect((await unlink(who, false)).status).toBe(200);
    expect((await read(who)).mine).toBeNull();
    const kept = await env.DB.prepare("SELECT id FROM host_accounts WHERE member_id = ?").bind(who.id).first();
    expect(kept).toBeNull();
  });

  it("refuse un retour qui ne correspond pas au départ", async () => {
    const [who, other] = [await signIn(), await signIn()];
    fakeRailway();
    const { cookie, state } = await begin(who);
    for (const [person, sent, query] of [
      [who, cookie, "code=abc&state=autre"],
      [who, "", `code=abc&state=${state}`],
      [other, cookie, `code=abc&state=${state}`],
    ] as const) {
      expect((await finish(person, sent, query)).headers.get("Location")).toContain("railway=expiree");
    }
    expect((await finish(who, cookie, `error=access_denied&state=${state}`)).headers.get("Location")).toContain(
      "railway=annulee",
    );
    expect((await call(`/api/railway/callback?code=abc&state=${state}`)).headers.get("Location")).toBe("/");
    expect((await read(who)).mine).toBeNull();
    expect((await read(other)).mine).toBeNull();
  });

  it("ne garde rien quand l'hébergeur refuse ou répond mal", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const who = await signIn();
    for (const answer of [{ status: 400 }, { token: { refresh_token: undefined } }, { profile: { sub: 3 } }]) {
      fakeRailway(answer);
      expect(await link(who)).toContain("railway=panne");
      expect((await read(who)).mine).toBeNull();
    }
  });
});

describe("compte commun", () => {
  it("se relie et se retire seulement avec les paramètres du site", async () => {
    const [chief, admin, user] = [await signIn("fullonce"), await signIn("admonce"), await signIn()];
    fakeRailway({ profile: { name: "Le Royaume" } });
    for (const person of [admin, user]) {
      const refused = await start(person, { from: "/integrations", shared: true });
      expect(refused.status).toBe(403);
      expect(await errorOf(await unlink(person, true))).toBe("forbidden");
    }
    expect(await link(chief, true)).toContain("railway=ok");
    expect(await read(chief)).toMatchObject({ mine: null, shared: { label: "Le Royaume" } });
    // Un Admonce peut s'en servir. Un Utilisateur ne sait même pas s'il existe.
    expect((await read(admin)).shared?.label).toBe("Le Royaume");
    expect(await read(user)).not.toHaveProperty("shared");
    await link(user);
    expect((await unlink(user, false)).status).toBe(200);
    expect((await read(chief)).shared).not.toBeNull();
    expect((await unlink(chief, true)).status).toBe(200);
    expect((await read(chief)).shared).toBeNull();
  });

  it("vérifie encore le droit au retour, et n'accepte pas un choix changé en route", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const chief = await signIn("fullonce");
    fakeRailway();
    const { cookie, state } = await begin(chief, true);
    await env.DB.prepare("UPDATE members SET role = 'utilisateur' WHERE id = ?").bind(chief.id).run();
    expect((await finish(chief, cookie, `code=abc&state=${state}`)).headers.get("Location")).toContain("railway=panne");
    const personal = await begin(chief);
    const forged = personal.cookie.replace(".moi.", ".royaume.");
    const answer = await finish(chief, forged, `code=abc&state=${personal.state}`);
    expect(answer.headers.get("Location")).toContain("railway=panne");
    expect(await env.DB.prepare("SELECT id FROM host_accounts WHERE member_id IS NULL").first()).toBeNull();
  });
});
