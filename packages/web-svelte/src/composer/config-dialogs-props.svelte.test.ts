// @module-tag regression
// The config dialogs behind the real lazy-dialog.svelte, which rebuilds the whole props object on any change.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import Lazy from "@/components/app/lazy-dialog.svelte";
import Mcp from "./mcp-dialog.svelte";
import Skills from "./skills-dialog.svelte";
import Plugins from "./plugins-dialog.svelte";
import { settle } from "./dialog-test-utils.ts";
let app: any;
afterEach(() => { if (app) unmount(app); app = undefined; document.body.innerHTML = ""; vi.useRealTimers(); });
const D = { mcp: Mcp, skills: Skills, plugins: Plugins } as const;
function open(kind: keyof typeof D, status = "connected") {
  let s = $state.raw<any>({ engine: undefined, other: 0, changed: 0, open: true });
  const calls: any[] = [];
  const request = async (m: any) => {
    calls.push(m);
    if (m.type === "mcp.list") return { servers: [{ name: "a", status, scope: "user", config: { type: "stdio", command: "x" } }] };
    if (m.type === "skills.list") return { skills: [] };
    return { installed: [], available: [], marketplaces: [] };
  };
  app = mount(Lazy, { target: document.body, props: {
    get open() { return s.open; }, load: async () => ({ default: D[kind] as any }),
    get props() { return { open: s.open, cwd: "/p", sessionId: "s1", changed: s.changed, engine: s.engine, commands: [], request, onClose() {}, onRestarted() {}, onRun() {} }; },
  } });
  return { calls, set: (p: any) => { s = { ...s, ...p }; flushSync(); }, lists: (t: string) => calls.filter((c) => c.type === t) };
}
const LIST = { mcp: "mcp.list", skills: "skills.list", plugins: "plugins.list" } as const;
for (const k of ["mcp", "skills", "plugins"] as const) {
  it(`${k}: an unrelated props rebuild sends no list request`, async () => {
    const d = open(k); await settle(); const n = d.lists(LIST[k]).length;
    d.set({ other: 1 }); await settle();
    expect(d.lists(LIST[k]).length).toBe(n);
  });
  it(`${k}: engine change lists that engine`, async () => {
    const d = open(k); await settle();
    d.set({ engine: "opencode" }); await settle();
    expect(d.lists(LIST[k]).at(-1).engine).toBe("opencode");
  });
}
it("mcp: polling of a connecting server survives props rebuilds every 3 s", async () => {
  const d = open("mcp", "pending"); await settle();
  vi.useFakeTimers();
  // Re-opened, so the poll timer is a fake one.
  d.set({ open: false }); d.set({ open: true }); await vi.advanceTimersByTimeAsync(100); flushSync();
  const n = d.lists("mcp.list").length;
  for (let i = 0; i < 10; i++) { await vi.advanceTimersByTimeAsync(3000); d.set({ other: i + 2 }); }
  expect(d.lists("mcp.list").length - n).toBeGreaterThanOrEqual(5);
});
