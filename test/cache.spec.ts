import { describe, expect, it } from "vitest";
import { arrive, lastKnown, refresh } from "../src/web/cache";

const later = () => {
  let answer: (value: string) => void = () => {};
  let fail: (error: Error) => void = () => {};
  const promise = new Promise<string>((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { read: () => promise, answer, fail };
};

describe("dernières réponses", () => {
  it("garde la dernière réponse et ne demande qu'une fois la même chose", async () => {
    const first = later();
    const reads = [arrive("a", first.read), arrive("a", () => Promise.reject(new Error("deuxième demande")))];
    expect(lastKnown("a")).toBeNull();
    first.answer("un");
    expect(await Promise.all(reads)).toEqual(["un", "un"]);
    expect(lastKnown("a")).toBe("un");
  });

  it("une réponse en retard ne remplace pas une plus récente", async () => {
    const [old, recent] = [later(), later()];
    const [before, after] = [refresh("b", old.read), refresh("b", recent.read)];
    recent.answer("nouveau");
    expect(await after).toBe("nouveau");
    old.answer("ancien");
    expect(await before).toBe("nouveau");
    expect(lastKnown("b")).toBe("nouveau");
  });

  it("une panne laisse la réponse précédente et permet de recommencer", async () => {
    await refresh("c", async () => "un");
    await expect(refresh("c", () => Promise.reject(new Error("panne")))).rejects.toThrow("panne");
    expect(lastKnown("c")).toBe("un");
    expect(await arrive("c", async () => "deux")).toBe("deux");
  });
});
