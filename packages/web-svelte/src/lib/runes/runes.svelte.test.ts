// @module-tag contract
import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocalePref } from "@web/i18n.ts";
import { HOLD_MS } from "@web/lifecycle.ts";
import { external } from "../external.svelte.ts";
import { hold } from "./lifecycle.svelte.ts";
import { locale, t } from "./i18n.svelte.ts";

afterEach(() => {
  vi.useRealTimers();
  setLocalePref("system");
});

describe("runes", () => {
  it("an external-store rune follows its store", () => {
    let v = 1;
    const subs = new Set<() => void>();
    const e = external(
      (l) => (subs.add(l), () => void subs.delete(l)),
      () => v,
    );
    const seen: number[] = [];
    const stop = $effect.root(() => {
      $effect(() => void seen.push(e.current));
    });
    flushSync();
    v = 2;
    subs.forEach((l) => l());
    flushSync();
    stop();
    expect(seen).toEqual([1, 2]);
  });

  it("i18n t and locale follow setLocalePref", async () => {
    setLocalePref("en");
    const loc = locale();
    const out: string[] = [];
    const stop = $effect.root(() => {
      $effect(() => void out.push(`${loc.locale}:${loc.pref}:${t("awake.reasonHttps")}`));
    });
    flushSync();
    await setLocalePref("vi");
    flushSync();
    stop();
    expect(out).toHaveLength(3); // en, the pick (texts still English), the language
    expect(out[1]).toBe(out[0].replace("en:en", "en:vi"));
    expect(out[0]).toMatch(/^en:en:/);
    expect(out[2]).toMatch(/^vi:vi:/);
    expect(out[2]).not.toBe(out[0].replace(/^en:en/, "vi:vi"));
  });

  it("hold is true for HOLD_MS after the stamp changes", () => {
    vi.useFakeTimers();
    let stamp = $state(0);
    let h!: ReturnType<typeof hold>;
    const stop = $effect.root(() => {
      h = hold(() => stamp);
    });
    flushSync();
    expect(h.current).toBe(false);
    stamp = 5;
    flushSync();
    expect(h.current).toBe(true);
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(h.current).toBe(true);
    vi.advanceTimersByTime(1);
    expect(h.current).toBe(false);
    stop();
  });
});
