// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Part } from "@claude-ui/protocol";
import { emptySession, type SessionView } from "@web/store.ts";
import ArtifactsPane, { forgetArtifactSelection, resetArtifactSelection, selectArtifact } from "./artifacts-pane.svelte";
import type { ArtifactsPaneProps } from "./artifacts-pane.types.ts";

let width = 0; // 0: the observer never reports (jsdom, wide)
globalThis.ResizeObserver = class {
  constructor(private cb: (e: { contentRect: { width: number } }[]) => void) {}
  observe() {
    if (width) this.cb([{ contentRect: { width } }]);
  }
  unobserve() {}
  disconnect() {}
} as never;

const pub = (id: string, input: Record<string, unknown>, endedAt: number): Part => ({ type: "tool_call", id, toolUseId: id, tool: "Artifact", input, status: "done", endedAt });
const res = (id: string, output: string): Part => ({ type: "tool_result", id: `${id}:result`, toolUseId: id, output, isError: false });
const view = (parts: Part[], over: Partial<SessionView> = {}): SessionView => ({ ...emptySession(), order: parts.map((p) => p.id), parts: new Map(parts.map((p) => [p.id, p])), ...over });
const PARTS = [pub("p1", { file_path: "/w/report.html", title: "Report" }, Date.now() - 3 * 3_600_000), pub("p2", { file_path: "/w/notes.md" }, Date.now() - 60_000), res("p2", "https://claude.ai/artifact/abc"), pub("p3", { file_path: "/w/chart.html" }, Date.now())];

let n = 0; // a fresh owner per mount: the selection outlives a mount
const apps: object[] = [];
const loader = () => vi.fn(async (partId: string) => ({ url: `/artifact/${"a".repeat(32)}/${partId}.html`, size: 1, mtime: 1 }) as never);
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
const show = async (v: SessionView | undefined, o: Partial<ArtifactsPaneProps> = {}) => {
  const p = $state<ArtifactsPaneProps>({ view: v, owner: `s${++n}`, label: "Artifacts", load: loader(), connected: true, onOpenTab: vi.fn(), requestOlder: vi.fn(), ...o });
  apps.push(mount(ArtifactsPane, { target: document.body, props: p }));
  await settle();
  return p;
};
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
const click = async (t: HTMLElement) => {
  t.click();
  await settle();
};
const key = async (el: HTMLElement, k: string) => {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  await settle();
};
const text = () => document.body.textContent ?? "";
afterEach(() => {
  width = 0;
  resetArtifactSelection();
  while (apps.length) unmount(apps.pop()!);
  document.body.innerHTML = "";
});

describe("ArtifactsPane", () => {
  it("lists the publishes newest first with title, file name and age; the newest is selected and previewed", async () => {
    const p = await show(view(PARTS));
    expect(options().map((o) => o.querySelector("[data-testid=artifact-row-title]")!.textContent?.trim())).toEqual(["chart.html", "notes.md", "Report"]);
    expect(options()[2]!.textContent).toContain("report.html");
    expect(options()[2]!.textContent).toContain("3h");
    expect(options()[0]!.getAttribute("aria-selected")).toBe("true");
    expect(p.load).toHaveBeenCalledWith("p3");
    expect(document.querySelector("iframe")).not.toBeNull();
  });

  it("selecting a previewable row loads its page; a row without a local file shows No local preview and its claude.ai link", async () => {
    const p = await show(view(PARTS));
    await click(options()[2]!);
    expect(p.load).toHaveBeenCalledWith("p1");
    await click(options()[1]!);
    expect(document.querySelector("iframe")).toBeNull();
    expect(text()).toContain("No local preview");
    expect(document.querySelector<HTMLAnchorElement>('a[href="https://claude.ai/artifact/abc"]')).not.toBeNull();
  });

  it("arrow keys move the selection", async () => {
    await show(view(PARTS));
    await key(options()[0]!, "ArrowDown");
    expect(options()[1]!.getAttribute("aria-selected")).toBe("true");
    await key(options()[1]!, "ArrowUp");
    expect(options()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("Open in tab acts on the selected previewable row and is absent for the others", async () => {
    const p = await show(view(PARTS));
    const btn = () => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Open in tab");
    await click(options()[2]!);
    await click(btn()!);
    expect(p.onOpenTab).toHaveBeenCalledWith("p1");
    await click(options()[1]!);
    expect(btn()).toBeUndefined();
  });

  it("selectArtifact preselects a row of that owner", async () => {
    const p = await show(view(PARTS));
    selectArtifact(p.owner, "p1");
    await settle();
    expect(options()[2]!.getAttribute("aria-selected")).toBe("true");
  });

  it("hidden: the list shows but no preview URL is requested and no iframe mounts; shown again: it loads", async () => {
    const p = await show(view(PARTS), { hidden: true });
    expect(options()).toHaveLength(3);
    expect(p.load).not.toHaveBeenCalled();
    expect(document.querySelector("iframe")).toBeNull();
    p.hidden = false;
    await settle();
    expect(p.load).toHaveBeenCalledWith("p3");
  });

  it("selectArtifact with detail opens the preview below 720 px; forgetArtifactSelection drops a session's selection", async () => {
    width = 400;
    const p = await show(view(PARTS));
    expect(options()).toHaveLength(3);
    selectArtifact(p.owner, "p1", true);
    await settle();
    expect(options()).toHaveLength(0);
    expect(p.load).toHaveBeenCalledWith("p1");
    forgetArtifactSelection(p.owner);
    await settle();
    expect(options()).toHaveLength(3);
    expect(options()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("asks for older parts while the view has an unloaded region and no artifacts list yet, then stops", async () => {
    const older = { before: "u9", pos: 90 };
    const p = await show(view(PARTS, { older }));
    expect(p.requestOlder).toHaveBeenCalled();
    const q = await show(view(PARTS, { older, auxArtifacts: true }));
    expect(q.requestOlder).not.toHaveBeenCalled();
  });

  it("an empty list says No artifacts in this session yet.; no view shows loading; a failed one an error", async () => {
    await show(view([]));
    expect(text()).toContain("No artifacts in this session yet.");
    document.body.innerHTML = "";
    await show(undefined);
    expect(text()).toContain("Loading");
    document.body.innerHTML = "";
    await show(undefined, { failed: true });
    expect(text()).toContain("Could not load this session.");
  });

  it("below 720 px: the list alone; selecting shows the preview with an All artifacts back button", async () => {
    width = 400;
    await show(view(PARTS));
    expect(document.querySelector("iframe")).toBeNull();
    await click(options()[0]!);
    expect(document.querySelector("iframe")).not.toBeNull();
    expect(options()).toHaveLength(0);
    await click([...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "All artifacts")!);
    expect(options()).toHaveLength(3);
  });
});
