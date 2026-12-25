// @vitest-environment jsdom
// @module-tag regression
// A stored engine that is not offered falls back: a mode picked then is used (review of the Codex engine).
import { flushSync } from "svelte";
import { expect, it } from "vitest";
import { createSend } from "@/shell/app-send.svelte.ts";

const modes = ["default", "acceptEdits", "plan"];
const make = (lastEngine: string) =>
  createSend({
    conn: { projects: ["/p/a"], worktrees: {}, status: "connected", views: {}, settingsView: undefined, cwdSides: {}, lastEngine, newModes: [], client: { request: () => new Promise(() => {}) }, enginesOf: () => [{ engine: "claude", permissionModes: modes, capabilities: { permissionModes: modes } }], modelsOf: () => [], sourceOf: () => ({}), catalogue: { load() {} } },
    ws: { activeId: "new", tabs: ["new"], shown: undefined, sessionOf: () => undefined, open() {} },
    panels: {},
    workspaces: { projects: [], has: () => true },
    ui: { setToast() {} },
  } as never);

it.each(["claude", "codex"])("a picked mode is used; stored engine %s", (last) => {
  const stop = $effect.root(() => {
    const send = make(last);
    flushSync();
    expect(send.draft.engine).toBe("claude");
    send.changeDraft({ ...send.draft, mode: "plan" });
    flushSync();
    expect(send.draft.mode).toBe("plan");
  });
  stop();
});
