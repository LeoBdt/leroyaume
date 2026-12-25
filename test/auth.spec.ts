import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256 } from "../src/core/sessions";
import { call, FOUNDERS, ORIGIN, signIn } from "./helpers";

afterEach(() => vi.restoreAllMocks());

const TOKEN = "jeton-discord-de-test";

/** Faux Discord : répond comme l'API et note ce qu'on lui envoie. */
function fakeDiscord({ member = {}, memberStatus = 200, tokenStatus = 200 } = {}) {
  const requests: { url: string; body: string; authorization: string | null }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init as RequestInit);
    const body = await request.text();
    requests.push({ url: request.url, body, authorization: request.headers.get("Authorization") });
    if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: TOKEN }, { status: tokenStatus });
    if (request.url.endsWith("/revoke")) return Response.json({});
    return Response.json(
      { nick: null, user: { id: "300000000000000001", username: "tomtom", global_name: "Tom" }, ...member },
      { status: memberStatus },
    );
  });
  return requests;
}

let address = 0;
/** Chaque connexion de test vient d'une adresse différente, sauf quand on teste le frein. */
const nextAddress = () => ({ "CF-Connecting-IP": `192.0.2.${++address}` });

async function begin() {
  const response = await call("/api/auth/login", { headers: nextAddress() });
  const location = new URL(response.headers.get("Location") ?? "");
  const setCookie = response.headers.get("Set-Cookie") ?? "";
  return { response, query: location.searchParams, location, setCookie, cookie: setCookie.split(";")[0] ?? "" };
}

async function finish(cookie: string, query: string) {
  const response = await call(`/api/auth/callback?${query}`, { headers: { Cookie: cookie, ...nextAddress() } });
  const cookies = response.headers.getSetCookie();
  return { response, location: response.headers.get("Location"), cookies };
}

const sessionIn = (cookies: string[]) => cookies.find((cookie) => cookie.startsWith("__Host-session="));

describe("départ vers Discord", () => {
  it("demande le minimum et protège l'échange", async () => {
    const { response, location, query, setCookie } = await begin();
    expect(response.status).toBe(302);
    expect(location.origin + location.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(query.get("scope")).toBe("identify guilds.members.read");
    expect(query.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/callback`);
    expect(query.get("code_challenge_method")).toBe("S256");
    expect(location.href).not.toContain("secret-de-test");
    const [state, verifier = ""] = (setCookie.split(";")[0] ?? "").replace("__Host-login=", "").split(".");
    expect(query.get("state")).toBe(state);
    expect(query.get("code_challenge")).toBe(await sha256(verifier));
    for (const flag of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) expect(setCookie).toContain(flag);
    expect(setCookie).not.toContain("Domain");
  });
});

describe("retour de Discord", () => {
  it("connecte un membre du serveur et révoque aussitôt le jeton Discord", async () => {
    const requests = fakeDiscord();
    const { cookie, query } = await begin();
    const { location, cookies } = await finish(cookie, `code=abc&state=${query.get("state")}`);
    expect(location).toBe("/");
    const session = sessionIn(cookies) ?? "";
    for (const flag of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) expect(session).toContain(flag);
    expect(session).not.toContain("Domain");

    const me = await call("/api/me", { headers: { Cookie: session.split(";")[0] ?? "" } });
    expect(await me.json()).toMatchObject({ member: { displayName: "Tom", role: "utilisateur" } });
    expect(requests.map((request) => new URL(request.url).pathname)).toEqual([
      "/api/v10/oauth2/token",
      `/api/v10/users/@me/guilds/${env.DISCORD_GUILD_ID}/member`,
      "/api/v10/oauth2/token/revoke",
    ]);
    expect(requests[2]?.body).toContain(TOKEN);
    const exchange = new URLSearchParams(requests[0]?.body);
    expect(exchange.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/callback`);
    expect(await sha256(exchange.get("code_verifier") ?? "")).toBe(query.get("code_challenge"));

    // Ni le jeton de session ni celui de Discord ne se retrouvent en clair dans la base.
    const stored = JSON.stringify((await env.DB.prepare("SELECT * FROM sessions").all()).results);
    expect(stored).not.toContain((session.split(";")[0] ?? "").replace("__Host-session=", ""));
    expect(stored).not.toContain(TOKEN);
  });

  it("refuse quelqu'un qui n'est pas sur le serveur, sans rien enregistrer", async () => {
    fakeDiscord({ memberStatus: 404, member: { user: { id: "300000000000000099", username: "x" } } });
    const { cookie, query } = await begin();
    const { location, cookies } = await finish(cookie, `code=abc&state=${query.get("state")}`);
    expect(location).toBe("/?erreur=hors-serveur");
    expect(sessionIn(cookies)).toBeUndefined();
    expect(await env.DB.prepare("SELECT 1 FROM members WHERE id = '300000000000000099'").first()).toBeNull();
  });

  it("refuse une demande qui ne vient pas de ce navigateur, sans contacter Discord", async () => {
    const requests = fakeDiscord();
    const { cookie, query } = await begin();
    const state = query.get("state");
    for (const [jar, search] of [
      ["", `code=abc&state=${state}`],
      [cookie, "code=abc&state=autre"],
      [cookie, "code=abc"],
      ["__Host-login=.", "code=abc&state="],
      ["__Host-login=undefined", "code=abc&state=undefined"],
    ] as const) {
      const { location, cookies } = await finish(jar, search);
      expect(location).toBe("/?erreur=expiree");
      expect(sessionIn(cookies)).toBeUndefined();
    }
    expect(requests).toHaveLength(0);
  });

  it("gère l'annulation, une panne de Discord et une réponse inattendue", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const attempt = async (search: string) => {
      const { cookie, query } = await begin();
      return (await finish(cookie, `${search}&state=${query.get("state")}`)).location;
    };
    expect(await attempt("error=access_denied")).toBe("/?erreur=annulee");
    for (const fault of [{ tokenStatus: 500 }, { memberStatus: 500 }, { member: { user: { id: "a'; --" } } }]) {
      fakeDiscord(fault);
      expect(await attempt("code=abc")).toBe("/?erreur=discord");
      vi.mocked(globalThis.fetch).mockRestore();
    }
  });

  it("refuse une personne suspendue, mais jamais un fondateur", async () => {
    for (const [id, expected] of [
      ["300000000000000005", "/?erreur=suspendu"],
      [FOUNDERS[0], "/"],
    ] as const) {
      await signIn("utilisateur", id);
      await env.DB.prepare("UPDATE members SET suspended_at = 1 WHERE id = ?").bind(id).run();
      fakeDiscord({ member: { user: { id, username: "retour" } } });
      const { cookie, query } = await begin();
      expect((await finish(cookie, `code=abc&state=${query.get("state")}`)).location).toBe(expected);
      vi.mocked(globalThis.fetch).mockRestore();
    }
  });

  it("se reconnecter ne change ni le rôle ni les droits", async () => {
    await signIn("admonce", "300000000000000007");
    fakeDiscord({ member: { nick: "Nouveau nom", user: { id: "300000000000000007", username: "n" } } });
    const { cookie, query } = await begin();
    await finish(cookie, `code=abc&state=${query.get("state")}`);
    const row = await env.DB.prepare("SELECT role, display_name FROM members WHERE id = '300000000000000007'").first();
    expect(row).toEqual({ role: "admonce", display_name: "Nouveau nom" });
  });
});

describe("frein des connexions", () => {
  it("arrête une adresse qui insiste, avant de contacter Discord", async () => {
    const requests = fakeDiscord();
    const headers = { "CF-Connecting-IP": "198.51.100.1", Cookie: "__Host-login=a.b" };
    let last = "";
    for (let i = 0; i < 40; i++) {
      last = (await call("/api/auth/callback?code=x&state=a", { headers })).headers.get("Location") ?? "";
    }
    expect(last).toBe("/?erreur=trop");
    expect(requests.length).toBeLessThan(40 * 3);
    const other = await call("/api/auth/login", { headers: nextAddress() });
    expect(other.headers.get("Location")).toContain("discord.com");
  });
});

describe("session", () => {
  it("expire, et la déconnexion la ferme pour de bon", async () => {
    const someone = await signIn();
    expect((await call("/api/auth/logout", { method: "POST", headers: someone.headers })).status).toBe(200);
    expect((await someone.get("/api/me")).status).toBe(401);

    const other = await signIn();
    await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE member_id = ?").bind(Date.now(), other.id).run();
    expect((await other.get("/api/me")).status).toBe(401);
  });

  it("un jeton inventé ou une empreinte volée ne connecte pas", async () => {
    const someone = await signIn();
    const row = await env.DB.prepare("SELECT token_hash FROM sessions WHERE member_id = ?")
      .bind(someone.id)
      .first<{ token_hash: string }>();
    for (const token of ["", "faux", row?.token_hash]) {
      expect((await call("/api/me", { headers: { Cookie: `__Host-session=${token}` } })).status).toBe(401);
    }
  });
});
