// @module-tag user-visible
// Ported from packages/web/src/container-needs.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { createRoot, h, settle, squash, type Element } from "@/lib/test-root.svelte.ts";
import { afterEach, describe, expect, it } from "vitest";
import type { SideCheck, SideInfo } from "@claude-ui/protocol";
import ContainerNeeds from "./container-needs.svelte";
import { needsOf } from "@web/container-needs-items.ts";
import SidePanel from "./side-panel.svelte";

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => (root?.unmount(), (document.body.innerHTML = "")));
const mount = async (el: Element) => {
  const div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
  root!.render(el); await settle();
};
const rows = (id: string) => [...document.querySelectorAll(`[data-testid="${id}"] [data-testid="needs-row"]`)].map((r) => `${r.getAttribute("data-ok")} ${r.textContent!.replace(/^\s*(not )?found:/, "").trim().replace(/\s+/g, " ")}`);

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
  

  it("collapsed at first; expands to the needed items with a ✓ or ✗ each after a check; no path sentence, no login (bundle path)", async () => {
    await mount(h(ContainerNeeds, { check: bundleCheck }));
    const d = document.querySelector<HTMLDetailsElement>('[data-testid="container-needs"]')!;
    expect(d.open).toBe(false);
    expect(squash(d.querySelector("summary")!.textContent)).toBe(squash("What this container needs"));
    d.querySelector("summary")!.click(); await settle();
    expect(d.open).toBe(true);
    expect(rows("needs-needed")).toEqual([
      "true sh, tar and gzip",
      "true Linux on x86_64 or arm64 with glibc 2.28+ and libstdc++",
      "false Node.js 22 or newer (used when present, not required)",
      "true A writable /tmp, /dev/shm or home folder",
      "false git, for the Git panel (optional)",
    ]);
    expect(document.querySelector('[data-testid="needs-path"]')).toBeNull();
    expect(d.textContent).not.toMatch(/login|not needed/i);
  });

  it("bundle path lists Node.js as optional, ✓ when found", () => {
    const row = (nodeOk?: boolean) => needsOf({ ...bundleCheck, facts: { ...bundleCheck.facts, nodeOk } }).needed.find((i) => i.name.startsWith("Node.js"))!;
    expect(row(true)).toMatchObject({ ok: true, optional: true });
    expect(row(false)).toMatchObject({ ok: false, optional: true });
  });

  
});

describe("side panel, Docker", () => {
  const side = (o: Partial<SideInfo> = {}): SideInfo => ({ id: "docker:dev", label: "Docker: dev", state: "off", ...o });

  it("bundle with parts download says the host must download them; cached or unknown shows the plain bundle", { tags: ["regression"] }, async () => {
    const rowOf = async (parts?: "cached" | "download") => {
      document.body.innerHTML = "";
      await mount(h(SidePanel, { side: side(), state: { check: { ...bundleCheck, facts: { ...bundleCheck.facts, install: { method: "bundle", ...(parts && { parts }) } } } }, onRun: () => {}, onCheck: () => {} }));
      return [...document.querySelectorAll('[data-testid="side-check-row"]')].map((x) => squash(x.textContent))[1];
    };
    expect(await rowOf("download")).toBe(squash("Container x86_64, glibc 2.36: bundle, if the host can download the parts"));
    expect(await rowOf("cached")).toBe("Containerx86_64,glibc2.36:bundle");
    expect(await rowOf()).toBe("Containerx86_64,glibc2.36:bundle");
  });

  it("a macOS target reads as macOS, not as an unknown C library", async () => {
    const mac: SideCheck = { ...bundleCheck, facts: { ...bundleCheck.facts, target: { arch: "arm64", libc: "unknown", os: "Darwin" } } };
    await mount(h(SidePanel, { side: side(), state: { check: mac }, onRun: () => {}, onCheck: () => {} }));
    expect([...document.querySelectorAll('[data-testid="side-check-row"]')].map((x) => squash(x.textContent))[1]).toBe("ContainermacOS,arm64:bundle");
  });

  

  it("bundle check: no Node.js or build tools rows; the guide shows; WSL has no guide", async () => {
    await mount(h(SidePanel, { side: side(), state: { check: bundleCheck }, onRun: () => {}, onCheck: () => {} }));
    const r = [...document.querySelectorAll('[data-testid="side-check-row"]')].map((x) => squash(x.textContent));
    expect(r).toEqual(["ReachableYes,running", "Containerx86_64,glibc2.36:bundle", "claude-uiforthisbuildNotinstalled"]);
    expect(squash(document.querySelector('[data-testid="side-install"]')!.textContent)).toBe("Install");
    expect(document.querySelector('[data-testid="container-needs"]')).not.toBeNull();
    root!.unmount();
    document.body.innerHTML = "";
    await mount(h(SidePanel, { side: { id: "wsl:U", label: "WSL: U", state: "off" }, state: { check: bundleCheck }, onRun: () => {}, onCheck: () => {} }));
    expect(document.querySelector('[data-testid="container-needs"]')).toBeNull();
  });

  it("progress: downloading, unpacking for a bundle, and the npm fallback reason", async () => {
    await mount(h(SidePanel, { side: side({ state: "starting", phase: "downloading", bundle: true }), state: { busy: { mode: "needed" } }, onRun: () => {}, onCheck: () => {} }));
    expect(document.querySelector('[data-testid="side-progress"]')!.textContent!.trim()).toMatch(/^Downloading Node\.js and Claude Code…/);
    root!.render(SidePanel, { side: side({ state: "starting", phase: "installing", bundle: true }), state: { busy: { mode: "needed" } }, onRun: () => {}, onCheck: () => {} }); await settle();
    expect(document.querySelector('[data-testid="side-progress"]')!.textContent!.trim()).toMatch(/^Unpacking claude-ui in the container…/);
    root!.render(SidePanel, { side: side({ state: "starting", phase: "installing", fallback: "the container uses musl" }), state: { busy: { mode: "needed" } }, onRun: () => {}, onCheck: () => {} }); await settle();
    expect(document.querySelector('[data-testid="side-progress"]')!.textContent!.trim()).toMatch(/^Installing \(npm, can take minutes\)…/);
    expect(document.querySelector('[data-testid="side-fallback"]')!.textContent).toBe("Installing with npm in the container because the container uses musl.");
  });
});

describe("side panel, WSL", () => {
  const wsl = (o: Partial<SideInfo> = {}): SideInfo => ({ id: "wsl:U", label: "WSL: U", state: "off", ...o });
  const noop = { onRun: () => {}, onCheck: () => {} };

  it("a bundle check says Distro, not Container; the npm note says distro", async () => {
    await mount(h(SidePanel, { side: wsl(), state: { check: bundleCheck }, ...noop }));
    expect([...document.querySelectorAll('[data-testid="side-check-row"]')].map((x) => squash(x.textContent))).toContain("Distrox86_64,glibc2.36:bundle");
    root!.render(SidePanel, { side: wsl(), state: { check: { ...muslCheck, verdict: "install", reason: undefined, facts: { ...muslCheck.facts, install: { method: "npm", reason: "the distro uses musl" } } } }, ...noop }); await settle();
    expect(document.querySelector('[data-testid="side-check-npm"]')!.textContent).toBe("Installs with npm in the distro because the distro uses musl.");
  });

  it("progress: preparing before the first phase, downloading, unpacking for a bundle, the npm fallback reason; all with the word distro", async () => {
    const busy = { busy: { mode: "needed" as const } };
    await mount(h(SidePanel, { side: wsl({ state: "starting" }), state: busy, ...noop }));
    expect(document.querySelector('[data-testid="side-progress"]')!.textContent!.trim()).toMatch(/^Preparing claude-ui…/);
    root!.render(SidePanel, { side: wsl({ state: "starting", phase: "downloading", bundle: true }), state: busy, ...noop }); await settle();
    expect(document.querySelector('[data-testid="side-progress"]')!.textContent!.trim()).toMatch(/^Downloading Node\.js and Claude Code…/);
    root!.render(SidePanel, { side: wsl({ state: "starting", phase: "installing", bundle: true }), state: busy, ...noop }); await settle();
    expect(document.querySelector('[data-testid="side-progress"]')!.textContent!.trim()).toMatch(/^Unpacking claude-ui in the distro…/);
    root!.render(SidePanel, { side: wsl({ state: "starting", phase: "installing", fallback: "the distro uses musl" }), state: busy, ...noop }); await settle();
    expect(document.querySelector('[data-testid="side-progress"]')!.textContent!.trim()).toMatch(/^Installing \(npm, can take minutes\)…/);
    expect(document.querySelector('[data-testid="side-fallback"]')!.textContent).toBe("Installing with npm in the distro because the distro uses musl.");
  });
});
