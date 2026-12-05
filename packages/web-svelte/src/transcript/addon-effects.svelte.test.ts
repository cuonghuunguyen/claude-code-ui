// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonEffect, AddonInfo } from "@claude-ui/protocol";
import type { AddonApi, AddonsState } from "@web/addons.ts";
import Host from "./addon-effects-host.svelte";

const BASE = `/addon/${"a".repeat(32)}/fx/`;
const addon = (effects: AddonEffect[], approved = ["ui.effect"]): AddonInfo =>
  ({ name: "fx", source: { kind: "local", path: "/x" }, approved, state: "enabled", base: BASE, manifest: { name: "fx", version: "1", description: "", capabilities: ["ui.effect"], themes: [], views: [], commands: [], renderers: [], effects } }) as AddonInfo;
const aura: AddonEffect = { id: "aura", target: "prompt-box", entry: "fx/aura.html", layer: "above", bleed: 24, when: { "focus-within": true } };

let app: object | undefined;
let api: AddonApi;
let props: { state: AddonsState; api: AddonApi };
const frame = () => document.querySelector<HTMLIFrameElement>('[data-effect="fx:aura"]');
const tick = async () => {
  await new Promise((res) => setTimeout(res, 40));
  flushSync();
};
const show = async (a: AddonInfo[]) => {
  if (!app) {
    const p = $state({ state: { addons: a, picks: {} } as AddonsState, api });
    props = p;
    app = mount(Host, { target: document.body, props: p });
  } else props.state = { addons: a, picks: {} };
  flushSync();
  await tick();
};
const fromFrame = async (data: object) => {
  window.dispatchEvent(new MessageEvent("message", { data: { v: 1, ...data }, source: frame()!.contentWindow }));
  await tick();
};
beforeEach(() => {
  api = { insert: vi.fn(), status: vi.fn(), toast: vi.fn(), refused: vi.fn(), log: vi.fn() };
});
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("addon effects host", () => {
  it("mounts no frame while the target does not match, a sandboxed frame out of the pointer's and keyboard's way while it does, and none once the addon is disabled", async () => {
    await show([addon([aura])]);
    expect(document.querySelectorAll("iframe")).toHaveLength(0);
    document.querySelector<HTMLTextAreaElement>('[data-testid="input"]')!.focus();
    await tick();
    const f = frame()!;
    expect(f.getAttribute("src")).toBe(`${BASE}fx/aura.html`);
    expect(f.getAttribute("sandbox")).toBe("allow-scripts");
    expect([f.getAttribute("aria-hidden"), f.tabIndex, f.style.pointerEvents, f.hasAttribute("inert")]).toEqual(["true", -1, "none", true]);
    expect((f.parentElement as HTMLElement).style.pointerEvents).toBe("none");
    await show([{ ...addon([aura]), state: "disabled" }]);
    expect(document.querySelectorAll("iframe")).toHaveLength(0);
  });

  it("needs ui.effect approved", async () => {
    await show([addon([{ ...aura, when: undefined }], [])]);
    expect(document.querySelectorAll("iframe")).toHaveLength(0);
  });

  it("refuses every bridge request of an effect frame", async () => {
    await show([addon([{ ...aura, when: undefined }])]);
    const reply = vi.spyOn(frame()!.contentWindow!, "postMessage");
    await fromFrame({ id: "r1", type: "session.read" });
    expect(reply).toHaveBeenCalledWith({ v: 1, id: "r1", ok: false, error: { code: "refused", message: "session.read is not available in an effect" } }, "*");
    expect(api.refused).toHaveBeenCalledWith("fx", "session.read", "session.read is not available in an effect");
  });

  it("fades out a frame whose when turned false and removes it on effect.done", async () => {
    await show([addon([aura])]);
    const input = document.querySelector<HTMLTextAreaElement>('[data-testid="input"]')!;
    input.focus();
    await tick();
    const post = vi.spyOn(frame()!.contentWindow!, "postMessage");
    // Loaded: the host sends init on load.
    frame()!.dispatchEvent(new Event("load"));
    await tick();
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "effect.init", bleed: 24, motion: true }), "*");
    input.blur();
    await tick();
    expect(post).toHaveBeenCalledWith({ v: 1, type: "effect.fade" }, "*");
    expect(frame()).not.toBeNull();
    await fromFrame({ type: "effect.done" });
    expect(frame()).toBeNull();
  });

  it("removes an effect that stays over budget for 10 s and shows one toast", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    await show([addon([{ ...aura, when: undefined }])]);
    for (let i = 0; i < 5; i++) {
      now = i * 2000;
      await fromFrame({ type: "effect.frameCost", ms: 12 });
    }
    expect(frame()).toBeNull();
    expect(api.toast).toHaveBeenCalledTimes(1);
    expect(api.toast).toHaveBeenCalledWith("fx", expect.stringContaining("aura"));
  });
});
