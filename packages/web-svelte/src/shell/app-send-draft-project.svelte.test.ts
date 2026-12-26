// @module-tag regression
// GH-1218: a picked folder that is not in the project list yet must not show another project's model list on the new-session tab.
import { describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { createSend } from "./app-send.svelte.ts";
import type { App } from "./app-types.ts";

const A = "/p/alpha";
const B = "/p/beta";

function slice(projects: string[]) {
  const conn = $state({ projects, worktrees: {}, status: "connected", views: {}, settingsView: undefined, cwdSides: {}, lastEngine: "claude", newModes: [] as string[] });
  const app = {
    conn: Object.assign(conn, {
      client: { request: () => new Promise(() => {}) },
      enginesOf: () => [],
      modelsOf: () => [],
      sourceOf: () => ({}),
      catalogue: { load() {} },
    }),
    ws: { activeId: "new", tabs: ["new"], shown: undefined, sessionOf: () => undefined, open() {} },
    panels: {},
    workspaces: { projects: [], has: () => true },
  } as unknown as App;
  return { conn, send: createSend(app) };
}

describe("new-session tab project", () => {
  it("keeps the picked folder while it is not listed yet, instead of the first project", () => {
    const cleanup = $effect.root(() => {
      const { conn, send } = slice([A]);
      send.draftCwd = B;
      flushSync();
      expect(send.draftProject).toBe(B);
      conn.projects = [A, B];
      flushSync();
      expect(send.draftProject).toBe(B);
    });
    cleanup();
  });

  it("falls back to the first project once the picked folder was listed and is gone", () => {
    const cleanup = $effect.root(() => {
      const { conn, send } = slice([A, B]);
      send.draftCwd = B;
      flushSync();
      expect(send.draftProject).toBe(B);
      conn.projects = [A];
      flushSync();
      expect(send.draftProject).toBe(A);
    });
    cleanup();
  });
});
