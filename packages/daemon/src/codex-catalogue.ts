// The Codex catalogue (docs/spec.md "Codex engine"): creates and deletes the sessions of the daemon's app-server. Stored threads are not listed or restored yet.
import { existsSync } from "node:fs";
import { EngineError, type CatalogueContext, type EngineCatalogue } from "./engine-catalogue.ts";
import { CODEX_CAPABILITIES, createCodexEngine, defaults, levelsOf } from "./codex-engine.ts";
import { START_POLICY, THREAD_CONFIG } from "./codex-modes.ts";
import { CodexError, type CodexServer } from "./codex-server.ts";
import { toolParams } from "./codex-tools.ts";
import { Session } from "./session.ts";

/** A Codex thread id is a UUID of version 7. A Claude transcript can have one too: the Claude catalogue keeps those (claude-catalogue.ts `foreignId`). */
export const CODEX_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isCodexId = (id: string) => CODEX_ID.test(id);

const NOT_YET = "Not in this version of claude-ui yet.";
const failure = (err: unknown) => (err instanceof CodexError ? new EngineError(err.code, err.message) : err);
/** A thread without a turn has no file: an app-server started since does not know it. */
const GONE = /no rollout found|not loaded/i;

export function createCodexCatalogue(ctx: CatalogueContext, server: CodexServer): EngineCatalogue {
  const engine = createCodexEngine(server);
  /** Folder of each session this daemon created. */
  const made = new Map<string, string>();
  const unavailable = async () => ({ unavailable: NOT_YET });

  async function forget(id: string) {
    made.delete(id);
    // A process that is not running holds no thread: nothing to start it for.
    if (!server.running()) return;
    await server.request("thread/delete", { threadId: id }).catch((err) => (GONE.test((err as Error).message) ? undefined : Promise.reject(failure(err))));
  }

  return {
    engine,
    listScope: "roots",
    ownsId: isCodexId,
    isLocal: async (id) => made.has(id),
    knownIds: async () => [...made.keys()],
    entry: () => ({ engine: engine.name, capabilities: CODEX_CAPABILITIES, permissionModes: engine.permissionModes({ allowBypass: ctx.allowBypass }) }),
    startMode: async () => "default",
    create: async (cwd, initial) => {
      const opts = ctx.sessionOpts(initial);
      // The mode, the model and the effort go with each turn.
      const result = await toolParams(server, cwd, opts).then((tools) => server.request<{ thread?: { id?: unknown } }>("thread/start", { cwd, ...START_POLICY, config: THREAD_CONFIG, ...tools })).catch((err) => Promise.reject(failure(err)));
      const id = result?.thread?.id;
      if (typeof id !== "string" || !isCodexId(id)) throw new EngineError("codex_failed", "Codex started a thread without an id claude-ui knows");
      if (ctx.isRemoving(cwd) || !existsSync(cwd)) {
        await forget(id);
        return undefined;
      }
      const s = ctx.track(new Session(cwd, { ...opts, engine }, { id }));
      made.set(id, cwd);
      ctx.addProject(cwd);
      return s;
    },
    // Live sessions are added to the list by the server.
    list: async () => ({ items: [], keep: () => false }),
    restore: async () => undefined,
    locate: async (id, live) => {
      const cwd = live?.cwd ?? made.get(id);
      return cwd ? { cwd, transcript: false } : undefined;
    },
    title: async () => "New session",
    rename: async () => {
      throw new Error("Codex sessions cannot be renamed in this version of claude-ui yet.");
    },
    archive: async () => {
      throw new Error("Codex sessions cannot be archived in this version of claude-ui yet.");
    },
    delete: (id) => forget(id),
    forkForAside: unavailable,
    fork: unavailable,
    quickCompact: unavailable,
    commands: async () => [],
    agents: async () => ({ agents: [] }),
    models: async (cwd) => {
      const { data } = await server.request<{ data: { model: string; displayName: string; description: string; hidden: boolean; isDefault: boolean }[] }>("model/list", {}).catch((err) => Promise.reject(failure(err)));
      const shown = data.filter((m) => !m.hidden);
      const usual = shown.find((m) => m.isDefault)?.displayName;
      const effort = (row?: object) => {
        const levels = levelsOf(row);
        return levels.length ? { supportsEffort: true, supportedEffortLevels: levels } : {};
      };
      // The configured model can be another than Codex's own default.
      const configured = await defaults(server, cwd).then((d) => data.find((m) => m.model === d.model), () => undefined);
      return [
        { value: "default", displayName: usual ? `Default (${usual})` : "Default", description: "The model of Codex's configuration.", supportsAutoMode: true, ...effort(configured) },
        ...shown.map((m) => ({ value: m.model, displayName: m.displayName, description: m.description, supportsAutoMode: true, ...effort(m) })),
      ];
    },
    requests: { "codex.status": async (_msg, reply) => reply(await server.check()) },
    settingsChanged: (before, after) => {
      if (before.codex.path !== after.codex.path) void server.reset();
    },
    close: () => server.close(),
  };
}
