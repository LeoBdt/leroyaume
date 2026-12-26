import { describe, expect, it } from "vitest";
import { isProduction, versionLabel } from "../src/web/environment";

describe("couleur du logo", () => {
  it("n'est celle du vrai site que sur le vrai site", () => {
    expect(isProduction("leroyaume.fun")).toBe(true);
    for (const hostname of ["preprod.leroyaume.fun", "localhost", "leroyaume.fun.example"]) {
      expect(isProduction(hostname)).toBe(false);
    }
  });
});

it("montre la version seule sur le vrai site, avec le commit ailleurs", () => {
  expect(versionLabel("leroyaume.fun", "0.1.0", "abc1234")).toBe("0.1.0");
  expect(versionLabel("preprod.leroyaume.fun", "0.1.0", "abc1234")).toBe("0.1.0 · abc1234");
});
