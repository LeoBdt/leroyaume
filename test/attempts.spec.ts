import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insist, watchPause } from "../src/web/project/attempts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("retour de GitHub", () => {
  it("essaie aussitôt, puis trois fois de plus en plus tard, et le dit quand il abandonne", async () => {
    const [attempt, giveUp] = [vi.fn(async () => false), vi.fn()];
    insist(attempt, giveUp);
    for (const [after, times] of [
      [0, 1],
      [2_999, 1],
      [1, 2],
      [8_000, 3],
      [20_000, 4],
    ] as const) {
      await vi.advanceTimersByTimeAsync(after);
      expect(attempt).toHaveBeenCalledTimes(times);
    }
    expect(giveUp).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(attempt).toHaveBeenCalledTimes(4);
  });

  it("s'arrête dès que ça marche, ou quand on le lui demande", async () => {
    const [attempt, giveUp] = [vi.fn(async () => true), vi.fn()];
    insist(attempt, giveUp);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(attempt).toHaveBeenCalledOnce();
    const refused = vi.fn(async () => false);
    const stop = insist(refused, giveUp);
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refused).toHaveBeenCalledOnce();
    expect(giveUp).not.toHaveBeenCalled();
  });
});

it("relit souvent au début d'un déploiement, rarement quand rien ne bouge", () => {
  expect([watchPause(true, 10_000), watchPause(true, 90_000), watchPause(false, 0)]).toEqual([5_000, 10_000, 60_000]);
});
