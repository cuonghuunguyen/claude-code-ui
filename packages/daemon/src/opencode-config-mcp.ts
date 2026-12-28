// The MCP servers dialog on OpenCode 1 (docs/spec.md "Config dialogs"): reads and runtime actions go to OpenCode's `/mcp` routes, saved changes are written
// into the project config file by the daemon (opencode-config-file.ts; `PATCH /config` writes a file OpenCode does not read).
import type { McpAddConfig, McpAuthResult, McpListResult, McpServerInfo } from "@claude-ui/protocol";
import { EngineError, type EngineConfig } from "./engine-catalogue.ts";
import { ConfigFileError, displayPath, docsOf, editFiles, editProjectFile, globalFiles, globalWriteTarget, keysOf, projectKeys } from "./opencode-config-file.ts";
import { loopbackPortUsable } from "./mcp-callback.ts";
import { brokenState } from "./opencode-engine.ts";
import type { OpenCodeServer } from "./opencode-server.ts";

/** The longest a read or an action waits before the dialog gets the servers as pending (the dialog polls while one is pending). */
export const MCP_WAIT_MS = 3000;
/** The longest `mcp.authenticate` waits for OpenCode on the local flow: it answers when the sign-in redirect arrived, which the dialog polls for. */
const AUTH_WAIT_MS = 1500;
/** How long a sign-in that waits for the pasted redirect holds a restart of OpenCode. */
const SIGN_IN_HOLD_MS = 5 * 60_000;
/** The longest the sign-in with claude-ui's redirect address may take to start. */
const REDIRECT_MS = 20_000;
/** The longest the code exchange is waited for (OpenCode connects and lists the tools before it answers); under the 60 s a Hub waits for a Side. */
const CALLBACK_MS = 45_000;
export const NAME = /^[a-zA-Z0-9_-]+$/;

type McpConfig = { type?: string; command?: string[]; url?: string; enabled?: boolean };
type Status = Record<string, { status: string; error?: string }>;

const fail = (code: string, message: string) => new EngineError(code, message);
const USER_OR_PROJECT = "OpenCode servers are saved in the project's opencode.json or in ~/.config/opencode/opencode.json: use the Project or User scope.";

/** Names of the servers the user's global OpenCode config defines (scope `user`). */
function globalNames(strict = false): Set<string> {
  try {
    return keysOf(globalFiles(), ["mcp"]);
  } catch (e) {
    // The list shows the servers of an unreadable global file as dynamic; a write refuses with the parse error.
    if (strict) throw e;
    return new Set();
  }
}
/** The entry of server `name` in the highest global file that defines it (OpenCode's `GET /config` keeps the old global config until it restarts). */
function globalEntry(name: string): McpConfig | undefined {
  try {
    const hit = docsOf(globalFiles()).filter((d) => d.data.mcp && typeof d.data.mcp === "object" && name in (d.data.mcp as object)).at(-1);
    const v = (hit?.data.mcp as Record<string, unknown> | undefined)?.[name];
    return v && typeof v === "object" ? (v as McpConfig) : undefined;
  } catch {
    return undefined;
  }
}

export const mapStatus = (s: string) => (s === "needs_auth" || s === "needs_client_registration" ? "needs-auth" : s);

/** Header lines "Name: value" and env lines "KEY=value" of the add form as the objects OpenCode takes. */
export const pairs = (lines: string[], sep: string) =>
  Object.fromEntries(
    lines.flatMap((l) => {
      const at = l.indexOf(sep);
      return at > 0 ? [[l.slice(0, at).trim(), l.slice(at + sep.length).trim()] as const] : [];
    }),
  );

export function createOpenCodeMcpConfig(o: { server: OpenCodeServer; repair(cwd: string): Promise<boolean>; /** As the skills config's `reload`. */ reload?(cwd: string): Promise<boolean>; /** A change of the user's global config: true = OpenCode's server read it now, false = waits for idle (opencode-catalogue.ts `globalReloads`). */ reloadGlobal?(cwd: string): Promise<boolean>; /** MCP sign-ins in flight: a restart of OpenCode waits for them. */ signingIn?: Set<string>; hidden(name: string): boolean; waitMs?: number; /** Test seam: whether OpenCode can listen on this port. */ portUsable?: (port: number) => Promise<boolean> }): EngineConfig["mcp"] {
  const { server } = o;
  const waitMs = o.waitMs ?? MCP_WAIT_MS;
  /** `GET /mcp` of a folder in flight: concurrent reads share it (the request is never aborted, so they would pile up on a slow OpenCode). */
  const reads = new Map<string, Promise<Status>>();
  /** Servers removed from the file while a session of the folder was busy (no dispose yet): hidden until OpenCode stops listing them. */
  const removed = new Map<string, Set<string>>();

  const portUsable = o.portUsable ?? loopbackPortUsable;
  /** The configuration of a server whose redirect address is claude-ui's for one sign-in (runtime only, by `<folder>\0<name>`). */
  const overrides = new Map<string, { original: object; timer: NodeJS.Timeout }>();

  const read = (cwd: string): Promise<Status> => {
    const hit = reads.get(cwd);
    if (hit) return hit;
    const get = () => server.request<Status>("/mcp", { directory: cwd, timeoutMs: 0 });
    const run = get()
      .catch(async (err) => (brokenState(err) && (await o.repair(cwd)) ? get() : Promise.reject(err)))
      .finally(() => reads.delete(cwd));
    reads.set(cwd, run);
    return run;
  };
  /** Waits for `p` at most `waitMs`; `p` itself is never cut off. "late": still running. */
  const raced = async <T>(p: Promise<T>, ms = waitMs): Promise<{ value: T } | "late"> => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((r) => (timer = setTimeout(() => r("late"), ms)));
    p.catch(() => {});
    try {
      const v = await Promise.race([p.then((value) => ({ value })), late]);
      return v;
    } finally {
      clearTimeout(timer);
    }
  };
  const call = (cwd: string, path: string, method = "POST", body?: unknown) => server.request<unknown>(path, { method, directory: cwd, timeoutMs: 0, ...(body !== undefined && { body }) });
  const mcpPath = (name: string, rest: string) => {
    if (!NAME.test(name)) throw fail("invalid_input", `Not a server name: ${name}`);
    return `/mcp/${encodeURIComponent(name)}${rest}`;
  };

  function forget(key: string) {
    clearTimeout(overrides.get(key)?.timer);
    overrides.delete(key);
  }
  /** Gives the server its own configuration again. */
  async function restore(key: string) {
    const held = overrides.get(key);
    if (!held) return;
    forget(key);
    const [cwd, name] = key.split("\0") as [string, string];
    await raced(call(cwd, "/mcp", "POST", { name, config: held.original })).catch(() => {});
  }
  /**
   * Starts the sign-in with claude-ui's redirect address. Undefined: it cannot (its own redirect address or client ID, or OpenCode could not listen on the port of
   * the address: it always listens there itself, and a sign-in that cannot bind hangs the folder).
   */
  async function redirected(cwd: string, name: string, redirectUri: string): Promise<{ authorizationUrl?: string } | undefined> {
    const entry = (await server.request<{ mcp?: Record<string, McpConfig & { oauth?: false | { clientId?: string; redirectUri?: string } }> }>("/config", { directory: cwd, timeoutMs: 0 })).mcp?.[name];
    if (!entry || entry.type !== "remote" || entry.oauth === false || entry.oauth?.clientId || entry.oauth?.redirectUri) return undefined;
    const url = new URL(redirectUri);
    if (!(await portUsable(Number(url.port) || (url.protocol === "https:" ? 443 : 80)))) return undefined;
    const key = `${cwd}\0${name}`;
    const timer = setTimeout(() => void restore(key), SIGN_IN_HOLD_MS);
    timer.unref();
    overrides.set(key, { original: entry, timer });
    await call(cwd, "/mcp", "POST", { name, config: { ...entry, oauth: { ...entry.oauth, redirectUri } } });
    return (await call(cwd, mcpPath(name, "/auth"))) as { authorizationUrl?: string };
  }
  /** OpenCode keeps a started flow in memory until the redirect arrives (or this long): a restart would lose it. */
  const holdRestart = (key: string) => {
    o.signingIn?.add(key);
    setTimeout(() => o.signingIn?.delete(key), SIGN_IN_HOLD_MS).unref();
  };

  async function list(cwd: string): Promise<McpListResult> {
    // Never cut off (a cold MCP load may hold it too), never an unhandled rejection: a failed read gives no type or command.
    const config = server.request<{ mcp?: Record<string, McpConfig> }>("/config", { directory: cwd, timeoutMs: 0 }).then((c) => c.mcp ?? {}, () => undefined);
    const first = await raced(read(cwd));
    let defined: Record<string, McpConfig> = {};
    let status: Status;
    if (first === "late") {
      const c = await raced(config);
      // Without OpenCode's own answer, the servers of the files shown as pending (the dialog polls).
      defined = c === "late" || !c.value ? Object.fromEntries([...projectKeys(cwd, ["mcp"]), ...globalNames()].map((n) => [n, {}])) : c.value;
      status = Object.fromEntries(Object.entries(defined).map(([name, m]) => [name, { status: m.enabled === false ? "disabled" : "pending" }]));
    } else {
      status = first.value;
      const c = await raced(config);
      defined = c === "late" ? {} : (c.value ?? {});
    }
    const project = projectKeys(cwd, ["mcp"]);
    const user = globalNames();
    const gone = removed.get(cwd);
    if (gone) {
      for (const n of [...gone]) if (!(n in status)) gone.delete(n);
      if (!gone.size) removed.delete(cwd);
    }
    const servers: McpServerInfo[] = Object.entries(status)
      .filter(([name]) => !o.hidden(name) && !gone?.has(name))
      .map(([name, s]) => {
        const c = defined[name] ?? (user.has(name) && !project.has(name) ? globalEntry(name) : undefined);
        return {
          name,
          status: mapStatus(s.status),
          scope: project.has(name) ? "project" : user.has(name) ? "user" : "dynamic",
          ...(s.error && { error: s.error }),
          ...(c && { config: { type: c.type === "remote" ? "http" : "stdio", ...(c.command?.[0] && { command: c.command[0] }), ...(c.url && { url: c.url }) } }),
        };
      });
    return { servers };
  }

  /** The list after an action whose answer may take long: late = the servers as pending. */
  const after = async (cwd: string, applied?: boolean): Promise<McpListResult> => ({ ...(await list(cwd)), ...(applied === false && { applied }) });

  const ownProject = (cwd: string, name: string) => projectKeys(cwd, ["mcp"]).has(name);

  async function add(cwd: string, name: string, config: McpAddConfig, scope: "project" | "user") {
    if (!NAME.test(name)) throw fail("invalid_input", `Not a server name: ${name}`);
    if (config.transport === "sse") throw fail("unsupported", "OpenCode has no SSE transport. Use HTTP.");
    if (scope === "project" && ownProject(cwd, name)) throw fail("already_exists", `A server named ${name} already exists in this project's opencode.json.`);
    if (scope === "user" && globalNames(true).has(name)) throw fail("already_exists", `A server named ${name} already exists in ${displayPath(globalWriteTarget())}.`);
    const entry =
      config.transport === "stdio"
        ? { type: "local", command: [config.command, ...config.args], ...(config.env.length && { environment: pairs(config.env, "=") }) }
        : { type: "remote", url: config.url, ...(config.headers.length && { headers: pairs(config.headers, ":") }) };
    if (scope === "user") editFiles(globalFiles(), globalWriteTarget(), ["mcp", name], entry);
    else editProjectFile(cwd, ["mcp", name], entry);
    removed.get(cwd)?.delete(name);
    await raced(call(cwd, "/mcp", "POST", { name, config: entry }));
    // The folder runs it now; the restart makes the other folders and new instances read the global file.
    if (scope === "user") await o.reloadGlobal?.(cwd);
  }

  const handler: EngineConfig["mcp"] = async (msg, cwd, ctx) => {
    try {
      switch (msg.type) {
        case "mcp.list":
          return await list(cwd);
        case "mcp.toggle": {
          // A switched or removed server must not come back with the old configuration.
          forget(`${cwd}\0${msg.name}`);
          // Saved first (it survives a reload of the folder), then applied at once. A user-scope server gets a project override that holds only `enabled`.
          const path = mcpPath(msg.name, msg.enabled ? "/connect" : "/disconnect");
          editProjectFile(cwd, ["mcp", msg.name, "enabled"], msg.enabled);
          await raced(call(cwd, path));
          return await list(cwd);
        }
        case "mcp.reconnect": {
          await raced(call(cwd, mcpPath(msg.name, "/disconnect")).then(() => call(cwd, mcpPath(msg.name, "/connect"))));
          return await list(cwd);
        }
        case "mcp.add":
          if (msg.scope !== "project" && msg.scope !== "user") throw fail("invalid_input", USER_OR_PROJECT);
          await add(cwd, msg.name, msg.config, msg.scope);
          return await list(cwd);
        case "mcp.remove": {
          forget(`${cwd}\0${msg.name}`);
          if (msg.scope === "user") {
            if (!globalNames(true).has(msg.name)) throw fail("invalid_input", `${msg.name} is not defined in ${displayPath(globalWriteTarget())}.`);
            editFiles(globalFiles(), globalWriteTarget(), ["mcp", msg.name], undefined);
            removed.set(cwd, (removed.get(cwd) ?? new Set()).add(msg.name));
            await raced(call(cwd, mcpPath(msg.name, "/disconnect")).catch(() => {}));
            await o.reloadGlobal?.(cwd);
            return await list(cwd);
          }
          if (msg.scope !== "project" || !ownProject(cwd, msg.name)) throw fail("invalid_input", `${msg.name} is not defined in this project's opencode.json. Remove it where it is defined.`);
          editProjectFile(cwd, ["mcp", msg.name], undefined);
          removed.set(cwd, (removed.get(cwd) ?? new Set()).add(msg.name));
          await raced(call(cwd, mcpPath(msg.name, "/disconnect")).catch(() => {}));
          return await after(cwd, await (o.reload ?? o.repair)(cwd));
        }
        case "mcp.authenticate": {
          const key = `${cwd}\0${msg.name}`;
          await restore(key);
          if (msg.redirectUri) {
            const started = await raced(redirected(cwd, msg.name, msg.redirectUri), REDIRECT_MS).catch(() => undefined);
            if (started === "late") {
              void restore(key);
              throw fail("opencode_loading", "OpenCode is still loading this folder. Try again in a moment.");
            }
            if (started?.value) {
              holdRestart(key);
              const url = started.value.authorizationUrl;
              return { requiresUserAction: true, ...(url && { authUrl: url }) } satisfies McpAuthResult;
            }
            await restore(key);
          }
          if (ctx.local && !msg.manual) {
            // A browser on this machine: OpenCode opens the sign-in tab itself and its redirect completes the flow (the dialog polls).
            const flow = call(cwd, mcpPath(msg.name, "/auth/authenticate"));
            o.signingIn?.add(key);
            void flow.then(() => undefined, () => undefined).then(() => o.signingIn?.delete(key));
            const done = await raced(flow, AUTH_WAIT_MS);
            return done === "late" ? ({ requiresUserAction: true, opened: true } satisfies McpAuthResult) : ({ requiresUserAction: false } satisfies McpAuthResult);
          }
          // Another machine: the redirect cannot reach OpenCode's port, so the dialog opens the page and the user pastes the redirect URL.
          const done = await raced(call(cwd, mcpPath(msg.name, "/auth")));
          if (done === "late") throw fail("opencode_loading", "OpenCode is still loading this folder. Try again in a moment.");
          holdRestart(key);
          const r = done.value as { authorizationUrl?: string };
          return { requiresUserAction: true, ...(r.authorizationUrl && { authUrl: r.authorizationUrl }) } satisfies McpAuthResult;
        }
        case "mcp.oauthCallback": {
          const key = `${cwd}\0${msg.name}`;
          let query: URLSearchParams | undefined;
          try {
            query = new URL(msg.callbackUrl).searchParams;
          } catch {
            // Not a URL.
          }
          const code = query?.get("code");
          if (!code) {
            const error = query?.get("error");
            if (!error) throw fail("invalid_input", "The pasted address has no code. Paste the address of the page that opened after you signed in.");
            o.signingIn?.delete(key);
            await restore(key);
            throw fail("login_failed", /^[a-z_]{1,64}$/.test(error) ? `The sign-in failed: ${error}` : "The sign-in failed.");
          }
          const exchange = call(cwd, mcpPath(msg.name, "/auth/callback"), "POST", { code });
          let late = false;
          try {
            const sent = await raced(exchange, CALLBACK_MS);
            late = sent === "late";
            if (sent === "late") throw fail("opencode_loading", "OpenCode is still loading this folder. Try again in a moment.");
            // HTTP 200 also for a code it does not accept: the status says it.
            const r = sent.value as { status?: string; error?: string } | null;
            if (r?.status === "needs_auth" || r?.status === "failed" || r?.status === "needs_client_registration") throw fail("login_failed", r.error ? `The sign-in failed: ${r.error}` : "The sign-in failed.");
            return {};
          } finally {
            const end = () => (o.signingIn?.delete(key), restore(key));
            // A POST /mcp during the exchange starts another connection and loses the flow: only after it ended.
            if (late) void exchange.then(end, end);
            else await end();
          }
        }
        case "mcp.clearAuth": {
          await restore(`${cwd}\0${msg.name}`);
          o.signingIn?.delete(`${cwd}\0${msg.name}`);
          await raced(call(cwd, mcpPath(msg.name, "/auth"), "DELETE"));
          return await after(cwd, await (o.reload ?? o.repair)(cwd));
        }
      }
    } catch (e) {
      if (e instanceof ConfigFileError) throw fail(e.code, e.message);
      throw e;
    }
  };
  return handler;
}
