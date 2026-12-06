// @module-tag user-visible
// Ported from packages/web/src/addon-effects.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, constant, createRoot, h, settle, type Root } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonEffect, AddonInfo } from "@claude-ui/protocol";
import { type AddonApi } from "@web/addons.ts";
import { AddonApiContext, AddonsContext } from "@/lib/context.ts";
import { capFrames, effectDpr, watchdog, whenMatches, type EffectSpec } from "@web/addon-effects.ts";
import AddonEffects from "./addon-effects.svelte";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const BASE = `/addon/${"a".repeat(32)}/fx/`;
const addon = (effects: AddonEffect[], approved = ["ui.effect"]): AddonInfo =>
  ({ name: "fx", source: { kind: "local", path: "/x" }, approved, state: "enabled", base: BASE, manifest: { name: "fx", version: "1", description: "", capabilities: ["ui.effect"], themes: [], views: [], commands: [], renderers: [], effects } }) as AddonInfo;
const aura: AddonEffect = { id: "aura", target: "prompt-box", entry: "fx/aura.html", layer: "above", bleed: 24, when: { "focus-within": true } };

describe("rules", () => {
  const state = (focus: boolean, attrs: Record<string, string | null> = {}) => ({ "focus-within": focus, hover: false, attrs });
  it.each([
    [undefined, state(false), true],
    [{ "focus-within": true }, state(true), true],
    [{ "focus-within": true }, state(false), false],
    [{ "attr:data-state": "running" }, state(false, { "data-state": "running" }), true],
    [{ "attr:data-state": "running" }, state(false, { "data-state": "idle" }), false],
    [{ "attr:data-just-finished": true }, state(false, { "data-just-finished": "" }), true],
    [{ "attr:data-just-finished": true }, state(false, { "data-just-finished": null }), false],
    [{ "attr:data-just-finished": false }, state(false, {}), true],
    [{ "focus-within": true, "attr:data-state": "running" }, state(true, { "data-state": "idle" }), false],
  ])("when %j over %j matches: %s", (when, s, want) => expect(whenMatches(when, s)).toBe(want));

  it("caps the pixel ratio at 2 and the canvas at 1.2 megapixels", () => {
    expect(effectDpr(300, 100, 3)).toBe(2);
    expect(effectDpr(300, 100, 1)).toBe(1);
    const d = effectDpr(1920, 1080, 2);
    expect(d).toBeLessThan(1);
    expect(1920 * 1080 * d * d).toBeLessThanOrEqual(1_200_000);
  });

  it("mounts one frame per addon and target element, three per addon", () => {
    const spec = (name: string, id: string) => ({ addon: { name } as AddonInfo, effect: { id } as AddonEffect }) as EffectSpec;
    const [e1, e2, e3, e4] = [{}, {}, {}, {}];
    const got = capFrames([
      { spec: spec("a", "x"), el: e1 },
      { spec: spec("a", "y"), el: e1 },
      { spec: spec("b", "x"), el: e1 },
      { spec: spec("a", "x"), el: e2 },
      { spec: spec("a", "x"), el: e3 },
      { spec: spec("a", "x"), el: e4 },
    ]);
    expect(got.map((c) => `${c.spec.addon.name}${c.spec.effect.id}${[e1, e2, e3, e4].indexOf(c.el) + 1}`)).toEqual(["ax1", "bx1", "ax2", "ax3"]);
  });

  it("the watchdog trips only after 10 s of reports over 8 ms", () => {
    const at = (ms: number[]) => ms.map((m, i) => ({ at: i * 2000, ms: m }));
    expect(watchdog(at([9, 9, 9, 9]), 6000).over).toBe(false);
    expect(watchdog(at([9, 9, 9, 9, 9]), 8000).over).toBe(true);
    expect(watchdog(at([9, 9, 7, 9, 9]), 8000).over).toBe(false);
  });
});

