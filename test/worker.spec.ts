import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { withSecurityHeaders } from "../src/http/security";

const ORIGIN = "https://royaume.test";
const call = (path: string, init?: RequestInit) => exports.default.fetch(new Request(ORIGIN + path, init));

describe("état du site", () => {
  it("répond que le site et la base fonctionnent", async () => {
    const response = await call("/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      environment: "test",
      version: env.VERSION.id,
      migrations: env.TEST_MIGRATIONS.length,
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("ne révèle rien sans connexion, pas même quelles routes existent", async () => {
    for (const path of ["/api/inconnu", "/api/me", "/api/members", "/api/activity"]) {
      const response = await call(path);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "unauthenticated" });
    }
  });
});

describe("en-têtes de sécurité", () => {
  it("sont posés sur toute réponse, erreurs comprises", async () => {
    for (const path of ["/api/health", "/api/inconnu", "/confidentialite"]) {
      const headers = (await call(path)).headers;
      expect(headers.get("Content-Security-Policy")).toContain("default-src 'self'");
      expect(headers.get("Content-Security-Policy")).not.toContain("unsafe-inline");
      expect(headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
      expect(headers.get("Strict-Transport-Security")).toContain("max-age=63072000");
      expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(headers.get("X-Frame-Options")).toBe("DENY");
      expect(headers.get("Referrer-Policy")).toBe("same-origin");
      expect(headers.get("X-Robots-Tag")).toBe("noindex");
    }
  });
});

describe("politique de contenu", () => {
  const csp = (environment: string) =>
    withSecurityHeaders(new Response("ok"), environment).headers.get("Content-Security-Policy");

  it("n'est assouplie qu'en développement local", () => {
    expect(csp("development")).toContain("unsafe-inline");
    for (const environment of ["production", "preprod", "test", "", "Development"]) {
      expect(csp(environment)).not.toContain("unsafe-inline");
      expect(csp(environment)).not.toContain("ws:");
    }
  });
});

describe("HTTPS obligatoire", () => {
  const plain = (url: string, init?: RequestInit) =>
    exports.default.fetch(new Request(url, { redirect: "manual", ...init }));

  it("redirige toute requête en clair, chemin et paramètres compris", async () => {
    for (const method of ["GET", "POST"]) {
      const response = await plain("http://royaume.test/api/health?a=1", { method });
      expect(response.status).toBe(308);
      expect(response.headers.get("Location")).toBe("https://royaume.test/api/health?a=1");
      expect(await response.text()).toBe("");
    }
  });

  it("laisse le développement local en HTTP", async () => {
    expect((await plain("http://localhost:5173/api/health")).status).toBe(200);
  });
});

describe("contrôle de l'origine", () => {
  const cases: [string, Record<string, string>][] = [
    ["sans en-tête Origin", {}],
    ["depuis un autre site", { Origin: "https://ailleurs.example" }],
    ["depuis le sous-domaine d'un projet membre", { Origin: "https://gazette.royaume.test" }],
    ["depuis le même hôte en http", { Origin: "http://royaume.test" }],
    ["avec une origine opaque", { Origin: "null" }],
  ];
  for (const [label, headers] of cases) {
    it(`refuse une modification ${label}`, async () => {
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
        const response = await call("/api/health", { method, headers });
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: "origin_refused" });
      }
    });
  }

  it("laisse passer une modification venue du site lui-même", async () => {
    const response = await call("/api/inconnu", { method: "POST", headers: { Origin: ORIGIN } });
    expect(response.status).toBe(401);
  });
});

describe("journal d'audit", () => {
  it("existe et refuse un résultat hors liste", async () => {
    await env.DB.prepare("INSERT INTO audit_log (actor_id, action, outcome) VALUES ('1', 'test.run', 'ok')").run();
    const row = await env.DB.prepare("SELECT actor_id, outcome, at FROM audit_log").first();
    expect(row).toMatchObject({ actor_id: "1", outcome: "ok" });
    await expect(
      env.DB.prepare("INSERT INTO audit_log (actor_id, action, outcome) VALUES ('1', 'test.run', 'peut-être')").run(),
    ).rejects.toThrow();
  });
});
