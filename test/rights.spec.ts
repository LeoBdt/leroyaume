import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { findMember, type Member, updateMember } from "../src/core/members";
import { PERMISSIONS } from "../src/core/permissions";
import { call, errorOf, FOUNDERS, ORIGIN, signIn } from "./helpers";

const [FOUNDER = "", OTHER_FOUNDER = ""] = FOUNDERS;
const memberOf = async (response: Response) => ((await response.json()) as { member: Member }).member;

describe("droits par défaut", () => {
  it("une nouvelle personne est Utilisateur, avec 5 projets et aucun droit sur les autres", async () => {
    const someone = await signIn();
    const member = await memberOf(await someone.get("/api/me"));
    expect(member).toMatchObject({ role: "utilisateur", projectLimit: 5, founder: false });
    expect(member.permissions).toEqual(["projects.create"]);
  });

  it("un fondateur a tous les droits, même si la base dit le contraire", async () => {
    const founder = await signIn("utilisateur", FOUNDER);
    await env.DB.prepare("INSERT INTO member_permissions VALUES (?, 'rights.manage', 0)").bind(FOUNDER).run();
    await env.DB.prepare("UPDATE members SET suspended_at = 1 WHERE id = ?").bind(FOUNDER).run();
    const member = await memberOf(await founder.get("/api/me"));
    expect(member.permissions).toEqual([...PERMISSIONS]);
    expect(member).toMatchObject({ role: "fullonce", founder: true, suspended: false });
  });
});

describe("gestion des droits", () => {
  it("un Fullonce change le rôle, ajoute et retire des droits", async () => {
    const [chief, target] = [await signIn("fullonce"), await signIn()];
    let member = await memberOf(await chief.change(target.id, { permissions: { "activity.view": true } }));
    expect(member.permissions).toEqual(["projects.create", "activity.view"]);
    expect((await target.get("/api/activity")).status).toBe(200);

    member = await memberOf(
      await chief.change(target.id, { role: "admonce", permissions: { "members.suspend": false }, projectLimit: 9 }),
    );
    expect(member).toMatchObject({ role: "admonce", projectLimit: 9, overrides: { "members.suspend": false } });
    expect(member.permissions).not.toContain("members.suspend");

    member = await memberOf(await chief.change(target.id, { permissions: { "members.suspend": null } }));
    expect(member.permissions).toContain("members.suspend");
    expect(member.overrides).toEqual({});
  });

  it("ni un Utilisateur ni un Admonce ne peut toucher aux droits, y compris les siens", async () => {
    const target = await signIn();
    for (const actor of [await signIn(), await signIn("admonce")]) {
      for (const id of [target.id, actor.id]) {
        for (const body of [{ role: "fullonce" }, { permissions: { "rights.manage": true } }, { projectLimit: 100 }]) {
          const response = await actor.change(id, body);
          expect(response.status).toBe(403);
          expect(await errorOf(response)).toBe("forbidden");
        }
      }
    }
  });

  it("personne ne change ses propres droits", async () => {
    const chief = await signIn("fullonce");
    expect(await errorOf(await chief.change(chief.id, { projectLimit: 50 }))).toBe("own_rights");
  });

  it("personne ne touche à un fondateur, pas même l'autre fondateur", async () => {
    await signIn("fullonce", FOUNDER);
    for (const actor of [await signIn("fullonce"), await signIn("fullonce", OTHER_FOUNDER)]) {
      for (const body of [{ role: "utilisateur" }, { suspended: true }, { permissions: { "rights.manage": false } }]) {
        expect(await errorOf(await actor.change(FOUNDER, body))).toBe("founder_protected");
      }
    }
  });

  it("on ne donne pas un droit qu'on n'a pas, et on n'agit pas sur plus gradé que soi", async () => {
    const [chief, delegate, target, full] = [
      await signIn("fullonce"),
      await signIn(),
      await signIn(),
      await signIn("fullonce"),
    ];
    await chief.change(delegate.id, { permissions: { "rights.manage": true } });
    expect(await errorOf(await delegate.change(target.id, { permissions: { "settings.manage": true } }))).toBe(
      "cannot_grant",
    );
    expect(await errorOf(await delegate.change(target.id, { role: "admonce" }))).toBe("cannot_grant");
    expect(await errorOf(await delegate.change(full.id, { role: "utilisateur" }))).toBe("outranked");
    expect((await delegate.change(target.id, { projectLimit: 2 })).status).toBe(200);
  });

  it("refuse toute demande mal formée", async () => {
    const [chief, target] = [await signIn("fullonce"), await signIn()];
    const bodies = [
      {},
      [],
      null,
      { role: "roi" },
      { founder: true },
      { projectLimit: -1 },
      { projectLimit: 1.5 },
      { projectLimit: "9" },
      { suspended: 1 },
      { permissions: { inconnu: true } },
      { permissions: { "rights.manage": "oui" } },
      { permissions: [] },
      { role: "admonce", id: FOUNDER },
      { role: "x".repeat(20_000) },
    ];
    expect(bodies.length).toBeLessThan(20); // sous le frein des modifications
    for (const body of bodies) expect((await chief.change(target.id, body)).status).toBe(400);
    expect((await chief.change("999999999999999999", { projectLimit: 1 })).status).toBe(404);
  });
});

describe("désigner et protéger", () => {
  it("seul quelqu'un qui a tous les droits désigne une personne de plus pour les gérer", async () => {
    const [chief, delegate, target] = [await signIn("fullonce"), await signIn(), await signIn()];
    await chief.change(delegate.id, { permissions: { "rights.manage": true } });
    const wish = { permissions: { "rights.manage": true } };
    expect(await errorOf(await delegate.change(target.id, wish))).toBe("cannot_grant");
    expect((await chief.change(target.id, wish)).status).toBe(200);
  });

  it("un rôle vidé de ses droits ne peut pas servir de bouclier", async () => {
    const [chief, delegate, target] = [await signIn("fullonce"), await signIn(), await signIn()];
    await chief.change(delegate.id, { permissions: { "rights.manage": true } });
    const permissions = Object.fromEntries(PERMISSIONS.map((permission) => [permission, false]));
    for (const role of ["admonce", "fullonce"]) {
      expect(await errorOf(await delegate.change(target.id, { role, permissions }))).toBe("cannot_grant");
    }
  });
});

describe("demandes simultanées", () => {
  /** Base qui laisse passer un autre changement juste avant la première écriture. */
  const interrupted = (meanwhile: () => Promise<unknown>) =>
    new Proxy(env.DB, {
      get(db, key) {
        if (key === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            await meanwhile();
            return db.batch(statements);
          };
        }
        const value = Reflect.get(db, key);
        return typeof value === "function" ? value.bind(db) : value;
      },
    });
  const load = async (id: string) => {
    const member = await findMember(env.DB, FOUNDERS, id);
    if (!member) throw new Error("membre absent");
    return member;
  };
  const lastEntry = () => env.DB.prepare("SELECT detail FROM audit_log ORDER BY id DESC LIMIT 1").first();

  it("n'annule pas une suspension posée entre-temps, et ne raconte pas un changement qui n'a pas eu lieu", async () => {
    const [chief, delegate, target] = [await signIn("fullonce"), await signIn("fullonce"), await signIn()];
    const [chiefMember, delegateMember] = [await load(chief.id), await load(delegate.id)];
    const db = interrupted(() => updateMember(env.DB, FOUNDERS, chiefMember, target.id, { suspended: true }));
    const change = { projectLimit: 6, permissions: { "activity.view": true } } as const;
    await expect(updateMember(db, FOUNDERS, delegateMember, target.id, change)).rejects.toThrow("conflict");
    expect(await load(target.id)).toMatchObject({ suspended: true, projectLimit: 5, overrides: {} });
    expect(String((await lastEntry())?.detail)).toContain("suspended");
  });

  it("refuse le changement de quelqu'un qui vient de perdre ses droits", async () => {
    const [chief, delegate, target] = [await signIn("fullonce"), await signIn("fullonce"), await signIn()];
    const [chiefMember, delegateMember] = [await load(chief.id), await load(delegate.id)];
    const db = interrupted(() => updateMember(env.DB, FOUNDERS, chiefMember, delegate.id, { role: "utilisateur" }));
    await expect(updateMember(db, FOUNDERS, delegateMember, target.id, { role: "fullonce" })).rejects.toThrow(
      "conflict",
    );
    expect((await load(target.id)).role).toBe("utilisateur");
  });
});

describe("frein", () => {
  it("arrête quelqu'un qui enchaîne les modifications", async () => {
    const [someone, target] = [await signIn(), await signIn()];
    const statuses = [];
    // Le compteur repart de zéro à chaque minute : 41 demandes dépassent la limite même à cheval sur deux minutes.
    for (let i = 0; i < 41; i++) statuses.push((await someone.change(target.id, { projectLimit: 1 })).status);
    expect(statuses.slice(0, 5)).toEqual([403, 403, 403, 403, 403]);
    expect(statuses).toContain(429);
  });
});

describe("suspension", () => {
  it("coupe l'accès tout de suite, et peut être levée", async () => {
    const [admin, target] = [await signIn("admonce"), await signIn()];
    expect((await admin.change(target.id, { suspended: true })).status).toBe(200);
    expect((await target.get("/api/me")).status).toBe(401);
    expect((await admin.change(target.id, { suspended: false })).status).toBe(200);
    expect((await target.get("/api/me")).status).toBe(401); // l'ancienne session ne revient pas
  });

  it("bloque aussi une session restée ouverte", async () => {
    const target = await signIn();
    await env.DB.prepare("UPDATE members SET suspended_at = 1 WHERE id = ?").bind(target.id).run();
    expect((await target.get("/api/me")).status).toBe(401);
  });

  it("un Admonce ne lève pas la suspension posée par quelqu'un d'autre", async () => {
    const [chief, admin, target] = [await signIn("fullonce"), await signIn("admonce"), await signIn()];
    await chief.change(target.id, { suspended: true });
    expect(await errorOf(await admin.change(target.id, { suspended: false }))).toBe("outranked");
    expect(await errorOf(await admin.change(target.id, { suspended: true }))).toBeUndefined();
    expect((await chief.change(target.id, { suspended: false })).status).toBe(200);
  });

  it("un Admonce ne suspend ni un Admonce ni un Fullonce", async () => {
    const admin = await signIn("admonce");
    for (const role of ["admonce", "fullonce"] as const) {
      expect(await errorOf(await admin.change((await signIn(role)).id, { suspended: true }))).toBe("outranked");
    }
  });
});

describe("ce que chacun voit", () => {
  it("le détail des droits des autres est réservé à qui les gère", async () => {
    const [someone, chief] = [await signIn(), await signIn("fullonce")];
    const list = async (who: typeof someone) =>
      ((await (await who.get("/api/members")).json()) as { members: Partial<Member>[] }).members;
    const seen = (await list(someone)).find((member) => member.id === chief.id);
    expect(seen).toBeDefined();
    expect(seen).not.toHaveProperty("permissions");
    expect(seen).not.toHaveProperty("overrides");
    expect((await list(chief)).find((member) => member.id === someone.id)).toHaveProperty("permissions");
  });

  it("le journal est réservé, et garde les changements comme les refus", async () => {
    const [chief, someone] = [await signIn("fullonce"), await signIn()];
    expect((await someone.get("/api/activity")).status).toBe(403);
    await chief.change(someone.id, { projectLimit: 7 });
    await someone.change(chief.id, { role: "utilisateur" });
    const { activity } = (await (await chief.get("/api/activity")).json()) as { activity: Record<string, unknown>[] };
    expect(activity[0]).toMatchObject({ actorId: someone.id, outcome: "refused", detail: { reason: "forbidden" } });
    expect(activity[1]).toMatchObject({ actorId: chief.id, outcome: "ok", detail: { projectLimit: 7 } });
  });
});

describe("journal", () => {
  it("cache les droits des autres à qui ne les gère pas", async () => {
    const [chief, admin, target] = [await signIn("fullonce"), await signIn("admonce"), await signIn()];
    await chief.change(target.id, { projectLimit: 9, permissions: { "activity.view": true } });
    const latest = async (who: typeof chief) =>
      ((await (await who.get("/api/activity")).json()) as { activity: { detail: unknown }[] }).activity[0]?.detail;
    expect(await latest(admin)).toEqual({ member: target.id, hidden: true });
    expect(await latest(chief)).toMatchObject({ projectLimit: 9 });
  });

  it("se filtre et se lit page par page", async () => {
    const chief = await signIn("fullonce");
    const insert = env.DB.prepare("INSERT INTO audit_log (actor_id, action, outcome) VALUES ('1', 'test', ?)");
    await env.DB.batch(Array.from({ length: 120 }, (_, i) => insert.bind(i % 2 ? "ok" : "refused")));
    const read = async (query: string) =>
      ((await (await chief.get(`/api/activity?${query}`)).json()) as { activity: { id: number; outcome: string }[] })
        .activity;
    const first = await read("outcome=refused");
    const second = await read(`outcome=refused&before=${first.at(-1)?.id}`);
    expect(first).toHaveLength(50);
    expect([...first, ...second].every((entry) => entry.outcome === "refused")).toBe(true);
    expect(second[0]?.id).toBeLessThan(first.at(-1)?.id ?? 0);
    for (const query of ["outcome=x", "before=-1", "before=1;"]) {
      expect((await chief.get(`/api/activity?${query}`)).status).toBe(400);
    }
  });
});

describe("protection des modifications", () => {
  it("refuse sans jeton anti-falsification, avec un faux, ou avec celui d'un autre", async () => {
    const [chief, other, target] = [await signIn("fullonce"), await signIn("fullonce"), await signIn()];
    const body = JSON.stringify({ projectLimit: 1 });
    const send = (headers: Record<string, string>) =>
      call(`/api/members/${target.id}`, { method: "PATCH", body, headers });
    const base = { Cookie: chief.cookie, Origin: ORIGIN };
    for (const token of [undefined, "", "faux", other.headers["X-CSRF-Token"]]) {
      const response = await send(token === undefined ? base : { ...base, "X-CSRF-Token": token });
      expect(response.status).toBe(403);
      expect(await errorOf(response)).toBe("csrf_refused");
    }
    expect((await send({ ...chief.headers, Origin: "https://gazette.royaume.test" })).status).toBe(403);
    expect((await send(chief.headers)).status).toBe(200);
  });
});
