import { describe, expect, it } from "vitest";
import { environmentNotice } from "../src/web/environment";

describe("bandeau d'environnement", () => {
  it("n'apparaît que sur les sites qui ne sont pas le vrai", () => {
    expect(environmentNotice("leroyaume.fun")).toBeNull();
    expect(environmentNotice("preprod.leroyaume.fun")?.name).toBe("Préprod");
    for (const hostname of ["localhost", "autre.leroyaume.fun", "leroyaume.fun.example"]) {
      expect(environmentNotice(hostname)?.name).toBe("Local");
    }
  });
});
