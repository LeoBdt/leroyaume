import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openHostAccess } from "../src/core/host-access";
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
  renewal,
}: {
  token?: object;
  profile?: object;
  workspaces?: string[];
  status?: number;
  /** Réponse à un renouvellement, ou ce qu'il attend avant de répondre. */
  renewal?: Response | Promise<unknown>;
} = {}) {
  const requests: { url: string; body: string; authorization: string | null }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init as RequestInit);
    const { url } = request;
    requests.push({ url, body: await request.text(), authorization: request.headers.get("Authorization") });
    if (url.endsWith("/oauth/token") && requests.at(-1)?.body.includes("grant_type=refresh_token")) {
      if (renewal instanceof Response) return renewal.clone();
      await renewal;
      const turn = requests.filter(({ body }) => body.includes("grant_type=refresh_token")).length;
      return Response.json({
        access_token: `acces-court-${turn}`,
        refresh_token: `${TOKEN}-${turn}`,
        expires_in: 3600,
      });
    }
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
  mine: { label: string; lost: boolean } | null;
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
    expect(url.searchParams.get("scope")?.split(" ")).toContain("workspace:admin");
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

describe("renouvellement de l'accès", () => {
  const ACCESS = {
    apps: { railway: { clientId: "client-de-test", clientSecret: "secret-railway-de-test" } },
    key: env.HOST_TOKENS_KEY,
  };
  const open = (who: Person, memberId: string | null = who.id, pause: Promise<unknown> = Promise.resolve()) =>
    openHostAccess(env.DB, ACCESS, { host: "railway", memberId, actorId: who.id }, () => pause);
  const renewals = <Sent extends { body: string }>(requests: Sent[]) =>
    requests.filter(({ body }) => body.includes("grant_type=refresh_token"));
  const stored = (who: Person) =>
    env.DB.prepare("SELECT * FROM host_accounts WHERE member_id = ?").bind(who.id).first<Record<string, unknown>>();

  it("échange l'accès durable une fois, puis réutilise l'accès court", async () => {
    const who = await signIn();
    const requests = fakeRailway();
    await link(who);
    expect(await open(who)).toBe("acces-court-1");
    expect(await open(who)).toBe("acces-court-1");
    expect(renewals(requests)).toHaveLength(1);
    expect(renewals(requests)[0]?.body).toContain(`refresh_token=${TOKEN}`);
    expect(renewals(requests)[0]?.authorization).toMatch(/^Basic /);
    // L'accès durable remplacé et l'accès court sont gardés chiffrés.
    const row = await stored(who);
    expect(await unseal(env.HOST_TOKENS_KEY, sealPlace("railway", who.id), String(row?.token))).toBe(`${TOKEN}-1`);
    expect(JSON.stringify(row)).not.toContain("acces-court");
    expect(JSON.stringify(row)).not.toContain(TOKEN);
  });

  it("ne présente jamais deux fois le même accès durable, même pour des demandes simultanées", async () => {
    const who = await signIn();
    let release = () => {};
    const answered = new Promise<void>((resolve) => (release = resolve));
    const requests = fakeRailway({ renewal: answered });
    await link(who);
    // Les demandes qui trouvent l'échange réservé patientent jusqu'à la réponse de l'hébergeur.
    const all = Promise.all([1, 2, 3].map(() => open(who, who.id, answered)));
    await vi.waitFor(() => expect(renewals(requests)).toHaveLength(1));
    release();
    expect(await all).toEqual(["acces-court-1", "acces-court-1", "acces-court-1"]);
    expect(renewals(requests)).toHaveLength(1);
  });

  it("renouvelle quand l'accès court arrive à sa fin, avec le nouvel accès durable", async () => {
    const who = await signIn();
    const requests = fakeRailway();
    await link(who);
    await open(who);
    await env.DB.prepare("UPDATE host_accounts SET access_until = ? WHERE member_id = ?")
      .bind(Date.now() + 30_000, who.id)
      .run();
    expect(await open(who)).toBe("acces-court-2");
    expect(renewals(requests)[1]?.body).toContain(`refresh_token=${TOKEN}-1`);
  });

  it("marque le compte à relier quand l'hébergeur refuse l'accès, sans le redemander", async () => {
    const who = await signIn();
    const requests = fakeRailway({ renewal: Response.json({ error: "invalid_grant" }, { status: 400 }) });
    await link(who);
    await expect(open(who)).rejects.toMatchObject({ code: "host_relink" });
    await expect(open(who)).rejects.toMatchObject({ code: "host_relink" });
    expect(renewals(requests)).toHaveLength(1);
    expect((await read(who)).mine).toMatchObject({ lost: true });
    expect(await rows("audit_log")).toContain("host.lost");
    // Relier de nouveau répare le compte.
    vi.restoreAllMocks();
    fakeRailway();
    await link(who);
    expect((await read(who)).mine).toMatchObject({ lost: false });
    expect(await open(who)).toBe("acces-court-1");
  });

  it("garde le compte quand l'hébergeur est en panne ou refuse le secret du site", async () => {
    const who = await signIn();
    for (const renewal of [
      Response.json({ error: "server_error" }, { status: 503 }),
      Response.json({ error: "invalid_client" }, { status: 401 }),
      Response.json({ error: "invalid_request" }, { status: 400 }),
      new Response("<html>", { status: 200 }),
    ]) {
      vi.restoreAllMocks();
      fakeRailway({ renewal });
      await link(who);
      await expect(open(who)).rejects.toMatchObject({ code: "host_down" });
      expect(await stored(who)).toMatchObject({ lost_at: null, renewing_until: 0 });
    }
    vi.restoreAllMocks();
    fakeRailway();
    expect(await open(who)).toBe("acces-court-1");
  });

  it("refuse sans compte relié, et pour un membre suspendu", async () => {
    const [who, chief] = [await signIn(), await signIn("fullonce")];
    const requests = fakeRailway();
    await expect(open(who)).rejects.toMatchObject({ code: "host_missing" });
    await expect(open(chief, null)).rejects.toMatchObject({ code: "host_missing" });
    await link(who);
    await env.DB.prepare("UPDATE members SET suspended_at = ? WHERE id = ?").bind(Date.now(), who.id).run();
    await expect(open(who)).rejects.toMatchObject({ code: "host_missing" });
    expect(renewals(requests)).toHaveLength(0);
    await link(chief, true);
    expect(await open(chief, null)).toBe("acces-court-1");
  });
});

describe("hébergeur d'un projet", () => {
  const SERVICE = { name: "site", kind: "site", subdomain: null };
  let count = 0;
  const create = (who: Person, host: unknown) =>
    call("/api/projects", {
      method: "POST",
      headers: who.headers,
      body: JSON.stringify({ name: `Projet ${++count}`, services: [SERVICE], ...(host !== undefined && { host }) }),
    });
  const hostOf = async (response: Response) => ((await response.json()) as { project: { host: unknown } }).project.host;

  it("se crée sans hébergeur, ou sur le compte relié de la personne", async () => {
    const who = await signIn();
    fakeRailway();
    expect(await hostOf(await create(who, undefined))).toBeNull();
    const refused = await create(who, { id: "railway", shared: false });
    expect([refused.status, await errorOf(refused)]).toEqual([409, "host_missing"]);
    await link(who);
    const created = await create(who, { id: "railway", shared: false });
    expect(created.status).toBe(201);
    expect(await hostOf(created)).toEqual({ id: "railway", shared: false });
    // Les autres membres voient où il tourne, pas le compte de qui.
    const seen = (await (await (await signIn()).get("/api/projects")).json()) as { projects: { host: unknown }[] };
    expect(seen.projects.map(({ host }) => host)).toContainEqual({ id: "railway", shared: false });
    expect(await rows("audit_log")).toContain("host_missing");
  });

  it("refuse le compte d'un autre, un compte à relier et un choix mal formé", async () => {
    const [who, other] = [await signIn(), await signIn()];
    fakeRailway();
    await link(other);
    expect(await errorOf(await create(who, { id: "railway", shared: false }))).toBe("host_missing");
    await link(who);
    await env.DB.prepare("UPDATE host_accounts SET lost_at = 1 WHERE member_id = ?").bind(who.id).run();
    expect(await errorOf(await create(who, { id: "railway", shared: false }))).toBe("host_relink");
    for (const host of [
      { id: "ailleurs", shared: false },
      { id: "railway" },
      { id: "railway", shared: 1 },
      "railway",
    ]) {
      expect(await errorOf(await create(who, host))).toBe("invalid");
    }
    expect(await errorOf(await create(who, { id: "railway", shared: false, memberId: other.id }))).toBe("invalid");
  });

  it("réserve le compte commun à qui en a le droit", async () => {
    const [who, admonce, chief] = [await signIn(), await signIn("admonce"), await signIn("fullonce")];
    fakeRailway();
    const shared = { id: "railway", shared: true };
    await unlink(chief, true);
    expect(await errorOf(await create(admonce, shared))).toBe("host_missing");
    await link(chief, true);
    const refused = await create(who, shared);
    expect([refused.status, await errorOf(refused)]).toEqual([403, "forbidden"]);
    expect(await hostOf(await create(admonce, shared))).toEqual(shared);
    expect(await hostOf(await create(chief, shared))).toEqual(shared);
  });
});
