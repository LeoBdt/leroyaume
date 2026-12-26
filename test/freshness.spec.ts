import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { isOutdated, noteVersion } from "../src/web/freshness";

const online = (commit?: string) => new Response(null, { headers: commit ? { "X-Site-Commit": commit } : {} });

it("dit dans chaque réponse quelle version est en ligne", async () => {
  for (const path of ["/", "/api/health", "/api/me"]) {
    const response = await exports.default.fetch(new Request(`https://royaume.test${path}`));
    expect(response.headers.get("X-Site-Commit")).toBe("abc1234");
  }
});

it("repère qu'une autre version est en ligne", () => {
  noteVersion(online("abc1234"), "abc1234");
  expect(isOutdated()).toBe(false);
  noteVersion(online(), "abc1234");
  expect(isOutdated()).toBe(false);
  noteVersion(online("def5678"), "abc1234");
  expect(isOutdated()).toBe(true);
  // La version d'avant a été remise en ligne.
  noteVersion(online("abc1234"), "abc1234");
  expect(isOutdated()).toBe(false);
});
