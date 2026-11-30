// @module-tag user-visible
import { expect, it, vi } from "vitest";
import { createReposCache } from "../src/repos-cache.ts";

const res = (n: number) => ({ repos: [{ path: `/p${n}`, rel: "", kind: "main" as const }] });

it("a key is served from the cache for 10 s, then loaded again", async () => {
  let t = 0;
  const c = createReposCache({ now: () => t });
  const load = vi.fn(async () => res(1));
  await c.get("k", load, false);
  t = 9_999;
  await c.get("k", load, false);
  expect(load).toHaveBeenCalledTimes(1);
  t = 10_000;
  await c.get("k", load, false);
  expect(load).toHaveBeenCalledTimes(2);
});
