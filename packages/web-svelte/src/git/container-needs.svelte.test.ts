// @module-tag user-visible
import type { SideCheck, SideInfo } from "@claude-ui/protocol";
import { needsOf } from "@web/container-needs-items.ts";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import ContainerNeeds from "./container-needs.svelte";
import SidePanel from "./side-panel.svelte";

let app: ReturnType<typeof mount> | undefined;
const props = (p: Record<string, unknown>) => {
  if (app) unmount(app);
  document.body.innerHTML = "";
  return p;
};
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});
const show = (C: typeof ContainerNeeds | typeof SidePanel, p: Record<string, unknown>) => {
  app = mount(C as never, { target: document.body, props: props(p) as never });
  flushSync();
};
const noop = { onRun: () => {}, onCheck: () => {} };
const texts = (id: string) => [...document.querySelectorAll(`[data-testid="${id}"]`)].map((x) => x.textContent!.replace(/\s+/g, " ").trim());
const needRows = () => [...document.querySelectorAll('[data-testid="needs-row"]')].map((r) => `${r.getAttribute("data-ok")} ${r.textContent!.replace(/\s+/g, " ").trim().replace(/^(not )?found:/i, "").trim()}`);

const bundleCheck: SideCheck = {
  verdict: "install",
  key: "k",
  facts: { reachable: true, running: true, installed: "none", writable: ["/tmp"], buildTools: { make: false, python3: false, cxx: false }, target: { arch: "x86_64", libc: "glibc", glibc: "2.36" }, install: { method: "bundle" }, tools: { tar: true, gzip: true, npm: false, git: false, cxxRuntime: true }, network: false },
};
const muslCheck: SideCheck = {
  verdict: "blocked",
  reason: "node_missing",
  key: "k",
  facts: { reachable: true, running: true, installed: "none", writable: ["/tmp"], buildTools: { make: false, python3: false, cxx: false }, target: { arch: "x86_64", libc: "musl" }, install: { method: "npm", reason: "the container uses musl (for example Alpine); the bundle needs glibc" }, tools: { tar: true, gzip: true, npm: false, git: true, cxxRuntime: false }, network: true },
};

describe("What this container needs", () => {
  it("without a check: the bundle path, no marks", () => {
    const n = needsOf();
    expect(n.method).toBe("bundle");
    expect(n.needed.every((i) => i.ok === undefined)).toBe(true);
  });

  it("collapsed at first; lists the needed items with a mark each after a check; no path sentence (bundle path)", () => {
    show(ContainerNeeds, { check: bundleCheck });
    const d = document.querySelector<HTMLDetailsElement>('[data-testid="container-needs"]')!;
    expect(d.open).toBe(false);
    expect(d.querySelector("summary")!.textContent).toBe("What this container needs");
    expect(needRows()).toEqual([
      "true sh, tar and gzip",
      "true Linux on x86_64 or arm64 with glibc 2.28+ and libstdc++",
      "false Node.js 22 or newer (used when present, not required)",
      "true A writable /tmp, /dev/shm or home folder",
      "false git, for the Git panel (optional)",
    ]);
    expect(document.querySelector('[data-testid="needs-path"]')).toBeNull();
  });

  it("npm path (musl): rows match the npm install and the reason shows", () => {
    show(ContainerNeeds, { check: muslCheck });
    expect(needRows()[0]).toBe("false Node.js 22 or newer");
    expect(needRows()).toContain("true Network access to the npm registry");
    expect(document.querySelector('[data-testid="needs-path"]')!.textContent!.trim()).toBe("Claude UI installs with npm inside this container because the container uses musl (for example Alpine); the bundle needs glibc.");
  });
});

describe("side panel", () => {
  const docker = (o: Partial<SideInfo> = {}): SideInfo => ({ id: "docker:dev", label: "Docker: dev", state: "off", ...o });
  const wsl = (o: Partial<SideInfo> = {}): SideInfo => ({ id: "wsl:U", label: "WSL: U", state: "off", ...o });
  const rowTexts = () => [...document.querySelectorAll('[data-testid="side-check-row"]')].map((x) => x.textContent!.replace(/\s+/g, ""));

  it("Docker bundle check: reachable, container target, install button, the needs guide; WSL has no guide", () => {
    show(SidePanel, { side: docker(), state: { check: bundleCheck }, ...noop });
    expect(rowTexts()).toEqual(["ReachableYes,running", "Containerx86_64,glibc2.36:bundle", "claude-uiforthisbuildNotinstalled"]);
    expect(document.querySelector('[data-testid="side-install"]')!.textContent!.trim()).toBe("Install");
    expect(document.querySelector('[data-testid="container-needs"]')).not.toBeNull();
    show(SidePanel, { side: wsl(), state: { check: bundleCheck }, ...noop });
    expect(document.querySelector('[data-testid="container-needs"]')).toBeNull();
    expect(rowTexts()).toContain("Distrox86_64,glibc2.36:bundle");
  });

  it("a running compatible Hub: ok row, its text and no Install button", () => {
    const hub: SideCheck = { verdict: "installed", key: "k", facts: { reachable: true, running: true, installed: "none", buildTools: { make: false, python3: false, cxx: false }, hub: { version: "1.2.1" } } };
    show(SidePanel, { side: docker(), state: { check: hub }, ...noop });
    expect(rowTexts()).toEqual(["ReachableYes,running", "claude-uiforthisbuildClaudeUI1.2.1isrunning"]);
    expect(document.body.textContent).toContain("Claude UI 1.2.1 runs here. It is used as it is.");
    expect(document.querySelector('[data-testid="side-install"]')).toBeNull();
  });

  it("progress: preparing, downloading, unpacking for a bundle, the npm fallback reason", () => {
    const busy = { busy: { mode: "needed" } };
    show(SidePanel, { side: wsl({ state: "starting" }), state: busy, ...noop });
    expect(texts("side-progress")[0]).toMatch(/^Preparing claude-ui…/);
    show(SidePanel, { side: wsl({ state: "starting", phase: "downloading", bundle: true }), state: busy, ...noop });
    expect(texts("side-progress")[0]).toMatch(/^Downloading Node\.js and Claude Code…/);
    show(SidePanel, { side: wsl({ state: "starting", phase: "installing", bundle: true }), state: busy, ...noop });
    expect(texts("side-progress")[0]).toMatch(/^Unpacking claude-ui in the distro…/);
    show(SidePanel, { side: docker({ state: "starting", phase: "installing", fallback: "the container uses musl" }), state: busy, ...noop });
    expect(texts("side-progress")[0]).toMatch(/^Installing \(npm, can take minutes\)…/);
    expect(texts("side-fallback")[0]).toBe("Installing with npm in the container because the container uses musl.");
  });

  it("a failed run shows the error and Retry takes the focus; Retry sends the failed mode", () => {
    const runs: unknown[] = [];
    show(SidePanel, { side: wsl(), state: { error: "boom", failed: "needed", check: { ...bundleCheck } }, onRun: (m: unknown) => runs.push(m), onCheck: () => {} });
    expect(texts("side-error")[0]).toBe("boom");
    const buttons = [...document.querySelectorAll<HTMLElement>("button")].map((b) => b.dataset.testid);
    expect(buttons).toEqual(["side-retry", "side-check-again"]);
    document.querySelector<HTMLElement>('[data-testid="side-retry"]')!.click();
    expect(runs).toEqual(["needed"]);
  });
});
