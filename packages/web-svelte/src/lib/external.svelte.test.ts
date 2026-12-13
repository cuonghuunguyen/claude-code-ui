// @module-tag contract
import { flushSync } from "svelte";
import { describe, expect, it } from "vitest";
import { external } from "./external.svelte.ts";

function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(v: T) {
      value = v;
      for (const l of [...listeners]) l();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    size: () => listeners.size,
  };
}

describe("external()", () => {
  it("subscribes with the first reactive reader and unsubscribes with the last", () => {
    const s = store(1);
    const e = external(s.subscribe, s.get);
    expect(s.size()).toBe(0);
    const stop = $effect.root(() => {
      $effect(() => void e.current);
    });
    flushSync();
    expect(s.size()).toBe(1);
    stop();
    // createSubscriber stops on a microtask after the last reader leaves.
    return Promise.resolve().then(() => expect(s.size()).toBe(0));
  });

  it("re-runs readers on a changed snapshot, not on an equal one", () => {
    const s = store(1);
    const e = external(s.subscribe, s.get);
    const seen: number[] = [];
    const stop = $effect.root(() => {
      $effect(() => void seen.push(e.current));
    });
    flushSync();
    s.set(1);
    flushSync();
    expect(seen).toEqual([1]);
    s.set(2);
    flushSync();
    expect(seen).toEqual([1, 2]);
    stop();
  });
});
