import { describe, expect, it } from "vitest";
import { isProduction } from "../src/web/environment";

describe("couleur du logo", () => {
  it("n'est celle du vrai site que sur le vrai site", () => {
    expect(isProduction("leroyaume.fun")).toBe(true);
    for (const hostname of ["preprod.leroyaume.fun", "localhost", "leroyaume.fun.example"]) {
      expect(isProduction(hostname)).toBe(false);
    }
  });
});
