// @module-tag user-visible
// The Sessions module through its interface: restore once, no return after a delete, the reason of a refused restore.
import { describe, expect, it } from "vitest";
import { createCatalogues, EngineError, type EngineCatalogue } from "../src/engine-catalogue.ts";
import type { Session } from "../src/session.ts";
import { createSessions, type SessionsDeps } from "../src/sessions.ts";

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const gate = () => {
  let open!: () => void;
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open };
};

const stub = (id: string) =>
  ({ id, cwd: "/w", info: () => ({ engine: "claude", state: "idle" }), subscribe: () => () => {}, close: async () => {}, live: () => false, isLive: () => true, untitled: () => false }) as unknown as Session;

function setup() {
  const control = { restores: 0, restore: undefined as Error | undefined, restoring: gate(), deleting: gate(), broadcasts: [] as unknown[] };
  const catalogue = {
    engine: { name: "claude" },
    ownsId: () => true,
    knownIds: async () => [ID],
    stored: async () => ({ cwd: "/w", archived: false }),
    locate: async () => ({ cwd: "/w", transcript: true }),
    delete: async () => control.deleting.wait,
    restore: (id: string, background: boolean) =>
      host.restoreSlot(id, background, async () => {
        control.restores++;
        await control.restoring.wait;
        if (control.restore) throw control.restore;
        return host.track(stub(id));
      }),
  } as unknown as EngineCatalogue;
  const catalogues = createCatalogues([catalogue]);
  const noop = () => {};
  const { sessions, host } = createSessions({
    catalogues: () => catalogues,
    settings: { get: () => undefined, entries: () => [], ids: () => [], prune: noop } as unknown as SessionsDeps["settings"],
    saveSettings: (change) => change(),
    queue: () => ({ move: noop, setNotLive: noop, kick: noop, drop: noop, sending: () => false, items: () => [] }) as unknown as ReturnType<SessionsDeps["queue"]>,
    autoContinue: () => ({ cancel: noop, isScheduled: () => false }) as unknown as ReturnType<SessionsDeps["autoContinue"]>,
    claudeDir: "/nowhere",
    allowed: () => "/w",
    isRemoving: () => false,
    addProject: noop,
    broadcast: (m) => void control.broadcasts.push(m),
    syncRunning: noop,
    list: {} as SessionsDeps["list"],
    on: { tracked: noop, idle: noop, forget: noop, deleted: async () => {}, transcriptGone: noop, gone: noop },
  });
  return { sessions, control };
}

describe("Sessions", () => {
  it("concurrent opens of one stored session restore it once", async () => {
    const { sessions, control } = setup();
    const both = [sessions.open(ID), sessions.open(ID)];
    const found = sessions.find(ID);
    control.restoring.open();
    const [a, b] = await Promise.all(both);
    expect(a!.session).toBeDefined();
    expect(b!.session).toBe(a!.session);
    expect(await found).toBe(a!.session);
    expect((await sessions.open(ID)).session).toBe(a!.session);
    expect(control.restores).toBe(1);
  });

  it("an open during a delete does not bring the session back", async () => {
    const { sessions, control } = setup();
    const removed = sessions.remove(ID, { force: true });
    await new Promise((r) => setTimeout(r));
    expect(sessions.isDeleting(ID)).toBe(true);
    expect(await sessions.open(ID)).toEqual({});
    expect(await sessions.ids()).toEqual([]);
    expect(await sessions.stored(ID)).toBeUndefined();
    control.deleting.open();
    expect(await removed).toBeUndefined();
    expect(sessions.get(ID)).toBeUndefined();
    expect(control.restores).toBe(0);
    expect(control.broadcasts).toEqual([{ type: "sessions.changed", deleted: ID }]);
  });

  it("a refused restore gives its reason to every caller", async () => {
    const { sessions, control } = setup();
    const refused = { code: "opencode_version_mismatch", message: "needs OpenCode 2" };
    control.restore = new EngineError(refused.code, refused.message);
    const both = [sessions.open(ID), sessions.open(ID)];
    control.restoring.open();
    expect(await Promise.all(both)).toEqual([{ refused }, { refused }]);
    control.restore = new Error("disk");
    expect(await sessions.open(ID)).toEqual({});
    control.restore = undefined;
    const ok = await sessions.open(ID);
    expect(ok.session).toBeDefined();
    expect(ok.refused).toBeUndefined();
  });
});
