// The MCP servers and Skills dialogs of a Codex session (docs/spec.md "Config dialogs"). Codex reads and writes its own files; claude-ui writes only the user configuration.
// `config/read` answers with env values and headers in clear text: rows are built field by field, and no answer or parameter of these requests goes into a text or a log.
import type { ConfigCapabilities, ConfigKind, McpAddConfig, McpAuthResult, McpListResult, McpServerInfo, SkillRow, SkillsResult, SkillsSetStateResult } from "@claude-ui/protocol";
import { isPage } from "./codex-account.ts";
import { createCodexRedact } from "./codex-redact.ts";
import { CodexError, type CodexServer } from "./codex-server.ts";
import { mcpAddArgs } from "./config.ts";
import { EngineError, type EngineConfig } from "./engine-catalogue.ts";

type Json = Record<string, any>;

const USER_ONLY = "Codex lets claude-ui change only your user configuration. Change this server where it is defined, for example in .codex/config.toml of the project.";
const NO_CLEAR = "Codex cannot clear a server's sign-in here. Run codex mcp logout <name>.";
export const CODEX_CONFIG: ConfigCapabilities = {
  mcpScopes: ["user"],
  pluginRemoveScopes: [],
  mcpTransports: ["stdio", "http"],
  skillStates: ["on", "off"],
  plugins: false,
  mcpListStarts: true,
  texts: { skillPrefix: "$" },
  gaps: { mcpClearAuth: NO_CLEAR, mcpReadOnly: USER_ONLY, skillTokens: "Codex reports no token count per skill." },
};

/** The longest a dialog waits for the servers to start. */
const WAIT_MS = 3000;
/** The longest Codex waits: a first `npx` downloads the server. */
const LIST_MS = 120_000;
/** So long an answer is given again: each list starts the user's programs. */
const FRESH_MS = 5000;
/** So long a page sign-in is waited for; the dialog asks every 2 s meanwhile. */
const SIGN_IN_MS = 5 * 60_000;
/** Codex can repeat a value in a late line of its log. */
const FORGET_MS = 60_000;
const ERROR_MAX = 200;
const SECRET_NAME = /token|secret|passw|key|auth|cookie|credential/i;
const PLAIN_HEADER = /^(accept|content-type|user-agent)/i;
/** A shorter value is hidden as a whole word only: it can be a part of an ordinary one. */
const LONG = 8;
const NEEDS_LOGIN = /not logged in|auth(?:entication|orization)? required/i;
/** The Rust type of the connection in a start error: longer than the reason after it. */
const TRANSPORT = /Send message error Transport \[[^\]]*\] error: /g;
const SCOPES: Record<string, string> = { repo: "project", system: "built-in" };

const fail = (code: string, message: string) => new EngineError(code, message);
const bad = (message: string) => fail("bad_request", message);
const strings = (v: unknown): string[] => (v && typeof v === "object" ? Object.values(v).filter((x) => typeof x === "string") : []);
const keyPath = (name: string, key?: string) => `mcp_servers.${JSON.stringify(name)}${key ? `.${key}` : ""}`;

/** An address for the page: each value of its query and its user info is `***`. None when it is no address: its parts are not known. */
function publicUrl(url: unknown): string | undefined {
  if (typeof url !== "string" || !URL.canParse(url)) return undefined;
  const u = new URL(url);
  if (u.username) u.username = "***";
  if (u.password) u.password = "***";
  u.hash = "";
  u.search = u.search.slice(1).split("&").map((p) => (p.includes("=") ? p.replace(/=.*/s, "=***") : p && "***")).join("&");
  return u.href;
}

/** Each value of a server's entry that can be a credential. `sure`: by its place or name, so it is hidden in every text of Codex, not only in the error of this server. */
export function secretsOf(entry: Json, env: NodeJS.ProcessEnv = {}): { sure: string[]; all: string[] } {
  const sure = [...strings(entry.env_http_headers), ...strings([entry.bearer_token_env_var])].map((name) => env[name] ?? "");
  const other: string[] = [];
  for (const [name, value] of Object.entries(entry.http_headers ?? {})) if (typeof value === "string") (PLAIN_HEADER.test(name) ? other : sure).push(value);
  const sort = (name: string, value: unknown) => typeof value === "string" && (SECRET_NAME.test(name) ? sure : other).push(value);
  for (const [name, value] of Object.entries(entry.env ?? {})) sort(name, value);
  for (const v of Array.isArray(entry.env_vars) ? entry.env_vars : []) sort(String(v?.name ?? v), env[String(v?.name ?? v)]);
  const args: unknown[] = Array.isArray(entry.args) ? entry.args : [];
  args.forEach((a, i) => {
    if (typeof a !== "string") return;
    const [, flag, value] = /^(-[\w-]*)(?:=(.*))?$/s.exec(a) ?? [];
    if (flag === undefined) sort(/^-[\w-]+$/.exec(String(args[i - 1]))?.[0] ?? "", a);
    else if (value) sort(flag, value);
  });
  if (typeof entry.url === "string" && URL.canParse(entry.url)) {
    const u = new URL(entry.url);
    const query = u.search.slice(1).split("&").map((p) => p.slice(p.indexOf("=") + 1));
    sure.push(...[u.username, u.password, ...query].flatMap((v) => [v, plain(v)]));
  }
  // `Bearer <token>`: a text can repeat the token alone.
  const parts = (v: string) => [v, ...v.split(/[\s,;]+/).filter((p) => p.length >= LONG)];
  return { sure: sure.flatMap(parts).filter((v) => v.length >= LONG), all: [...sure, ...other].flatMap(parts).filter(Boolean) };
}
function plain(v: string) {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

/** The credentials of the last read configuration of each folder; the functions forget them. */
const known = new WeakMap<CodexServer, Map<string, (() => void)[]>>();
/** No text of Codex repeats a credential of the MCP servers of `cwd` from now on. `servers`: `mcp_servers` of a `config/read`. */
export function learnSecrets(server: CodexServer, cwd: string, servers: Record<string, Json> | null | undefined): void {
  if (!servers) return;
  const folders = known.get(server) ?? new Map<string, (() => void)[]>();
  known.set(server, folders);
  const old = folders.get(cwd) ?? [];
  folders.set(cwd, Object.values(servers).flatMap((s) => secretsOf(s, server.env()).sure).map((v) => server.redact.add(v)));
  for (const forget of old) forget();
}

/** A text about a server without any value of its entry. */
function hide(text: string, { all }: { all: string[] }): string {
  const redact = createCodexRedact();
  for (const v of all) if (v.length >= LONG) redact.add(v);
  const short = all.filter((v) => v.length < LONG).map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const out = redact.text(text);
  return short.length ? out.replace(new RegExp(`(?<!\\w)(?:${short.join("|")})(?!\\w)`, "g"), "[redacted]") : out;
}

/** Header lines "Name: value" and env lines "KEY=value" of the add form as Codex takes them. */
const pairs = (lines: string[], sep: string) => Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf(sep)).trim(), l.slice(l.indexOf(sep) + 1).trim()]));

export type CodexConfigContext = {
  /** The configuration changed: the dialogs of `cwd` ask again. */
  changed(kind: ConfigKind, cwd: string): void;
  /** The open session `id` runs in `cwd`: its thread knows the servers of the project. */
  runsIn(id: string, cwd: string): boolean;
};

export type CodexConfig = EngineConfig & {
  /** Reads the configuration of `cwd` once, so no text of a session there repeats a credential of an MCP server. */
  learn(cwd: string): Promise<void>;
};

export function createCodexConfig(server: CodexServer, ctx: CodexConfigContext): CodexConfig {
  /** The folders a dialog asked for: the user configuration is one for all of them. */
  const shown = new Set<string>();
  /** The last list of the servers, by thread ("": none). */
  type Read = { run: Promise<Json[]>; endedAt?: number; late?: true };
  const reads = new Map<string, Read>();
  /** The sign-ins whose page is open, by server. */
  const signIns = new Map<string, NodeJS.Timeout>();
  const signInErrors = new Map<string, string>();

  const call = <T = Json>(method: string, params: object, timeoutMs?: number) =>
    server.request<T>(method, params, timeoutMs).catch((err) => Promise.reject(err instanceof CodexError ? fail(err.code, err.message) : err));
  const tell = (kind: ConfigKind) => {
    for (const cwd of shown) ctx.changed(kind, cwd);
  };
  const secret = (values: string[]) => {
    const drop = values.map((v) => server.redact.add(v));
    return () => void setTimeout(() => drop.forEach((d) => d()), FORGET_MS).unref();
  };

  function endSignIn(name: string, error?: string) {
    clearTimeout(signIns.get(name));
    signIns.delete(name);
    signInErrors.delete(name);
    if (error !== undefined) signInErrors.set(name, `The sign-in failed: ${firstLine(server.redact.text(error))}`);
    reads.clear();
  }
  server.onGlobal("mcpServer/oauthLogin/completed", (p) => {
    if (typeof p.name !== "string") return;
    endSignIn(p.name, p.success ? undefined : String(p.error ?? "no reason"));
    tell("mcp");
  });
  server.onEnd(() => {
    for (const name of [...signIns.keys()]) endSignIn(name, "Codex stopped.");
    reads.clear();
  });

  // ---- MCP servers

  /** The entries of every configuration file, the effective ones and where each is defined. */
  async function configured(cwd: string) {
    const r = await call("config/read", { cwd, includeLayers: true });
    const layers = (Array.isArray(r?.layers) ? r.layers : []) as Json[];
    const servers = (r?.config?.mcp_servers ?? {}) as Record<string, Json>;
    // Highest priority first.
    const scopeOf = (name: string) => {
      const type = layers.find((l) => !l.disabledReason && l.config?.mcp_servers?.[name])?.name?.type;
      return type === "project" || type === "user" ? type : "managed";
    };
    const taken = new Set([...Object.keys(servers), ...layers.flatMap((l) => Object.keys(l.config?.mcp_servers ?? {}))]);
    learnSecrets(server, cwd, servers);
    return { servers, scopeOf, taken };
  }

  async function ask(threadId: string): Promise<Json[]> {
    const rows: Json[] = [];
    let cursor: string | undefined;
    do {
      const r = await call("mcpServerStatus/list", { ...(threadId && { threadId }), ...(cursor && { cursor }) }, LIST_MS);
      rows.push(...(r.data ?? []));
      cursor = r.nextCursor ?? undefined;
    } while (cursor);
    return rows;
  }
  function read(threadId: string): Read {
    const last = reads.get(threadId);
    if (last && (last.endedAt === undefined || signIns.size || Date.now() - last.endedAt < FRESH_MS)) return last;
    // A thread that is not loaded (after a restart): as without a session.
    const run = ask(threadId).catch((err) => (threadId && /thread not (found|loaded)/i.test((err as Error).message) ? ask("") : Promise.reject(err)));
    const r: Read = { run };
    reads.set(threadId, r);
    const end = () => {
      r.endedAt = Date.now();
      if (r.late && reads.get(threadId) === r) tell("mcp");
    };
    // The dialogs that did not wait for it get a failure too; one that did asks anew.
    run.then(end, () => (r.late ? end() : void (reads.get(threadId) === r && reads.delete(threadId))));
    return r;
  }

  function rowOf(name: string, entry: Json | undefined, scope: string, s: Json | undefined, late: boolean): McpServerInfo {
    const tools = Object.values((s?.tools ?? {}) as Record<string, Json>).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const off = entry?.enabled === false;
    const error = typeof s?.toolsError === "string" ? s.toolsError : undefined;
    const login = !tools.length && (s?.authStatus === "notLoggedIn" || (error !== undefined && (s?.runtimeStatus === "authenticationRequired" || NEEDS_LOGIN.test(error))));
    const status = off ? "disabled" : late ? "pending" : !s ? "unchecked" : login ? "needs-auth" : error !== undefined ? "failed" : "connected";
    const url = publicUrl(entry?.url);
    const shownError = status === "failed" ? firstLine(hide(server.redact.text(error!), secretsOf(entry ?? {}, server.env())).replace(TRANSPORT, "")) : status === "needs-auth" ? signInErrors.get(name) : undefined;
    return {
      name,
      status,
      scope,
      ...(s?.pluginId && { source: "plugin" }),
      ...(entry && { config: { type: entry.command === undefined ? "http" : "stdio", ...(typeof entry.command === "string" && { command: entry.command }), ...(url && { url }) } }),
      ...(shownError && { error: shownError }),
      ...(status === "connected" && {
        ...(s!.serverInfo && { serverInfo: { name: String(s!.serverInfo.name), version: String(s!.serverInfo.version) } }),
        tools: tools.map((t) => ({ name: String(t.name), ...(t.annotations?.readOnlyHint && { readOnly: true }), ...(t.annotations?.destructiveHint && { destructive: true }) })),
      }),
    };
  }

  async function list(cwd: string, threadId: string): Promise<McpListResult> {
    const { servers, scopeOf } = await configured(cwd);
    const r = read(threadId);
    let timer: NodeJS.Timeout | undefined;
    const waited = new Promise<undefined>((done) => (timer = setTimeout(() => done(undefined), WAIT_MS)));
    const rows = await Promise.race([r.run, waited]).finally(() => clearTimeout(timer));
    if (!rows) r.late = true;
    const byName = new Map((rows ?? []).map((s) => [s.name as string, s]));
    const names = [...new Set([...Object.keys(servers), ...byName.keys()])];
    return { servers: names.map((name) => rowOf(name, servers[name], servers[name] ? scopeOf(name) : "dynamic", byName.get(name), !rows)) };
  }

  async function write(name: string, key: string | undefined, value: unknown) {
    const r = await call("config/batchWrite", { edits: [{ keyPath: keyPath(name, key), value, mergeStrategy: "replace" }], reloadUserConfig: true });
    signInErrors.delete(name);
    reads.clear();
    tell("mcp");
    if (r?.status === "okOverridden") throw fail("config_overridden", `Saved, but another configuration of Codex has priority: ${firstLine(server.redact.text(String(r.overriddenMetadata?.message ?? "")))}`);
  }
  /** Only the user configuration can be written; an entry for a server of another file breaks the whole configuration. */
  async function own(cwd: string, name: unknown): Promise<string> {
    const { servers, scopeOf } = await configured(cwd);
    if (typeof name !== "string" || !Object.hasOwn(servers, name)) throw fail("not_found", "Codex has no such MCP server.");
    if (scopeOf(name) !== "user") throw fail("config_unsupported", USER_ONLY);
    return name;
  }

  async function add(cwd: string, name: string, scope: string, config: McpAddConfig) {
    if (scope !== "user") throw fail("config_unsupported", USER_ONLY);
    mcpAddArgs(name, scope, config);
    if (config.transport === "sse") throw fail("config_unsupported", "Codex has no SSE transport. Use HTTP.");
    if (config.transport === "http" && !(URL.canParse(config.url) && /^https?:$/.test(new URL(config.url).protocol))) throw bad("Enter a URL that starts with https:// or http://.");
    // Also in a file that is not trusted yet: two entries of one name can make the configuration invalid, and then no session of the folder starts.
    if ((await configured(cwd)).taken.has(name)) throw fail("already_exists", `Codex has an MCP server named ${name} already.`);
    const entry =
      config.transport === "stdio"
        ? { command: config.command, args: config.args, ...(config.env.length && { env: pairs(config.env, "=") }) }
        : { url: config.url, ...(config.headers.length && { http_headers: pairs(config.headers, ":") }) };
    const secrets = secretsOf(entry);
    const done = secret(secrets.all.filter((v) => v.length >= LONG));
    try {
      await write(name, undefined, entry);
    } catch (err) {
      // Codex can repeat a value in its refusal.
      throw err instanceof EngineError ? fail(err.code, hide(err.message, secrets)) : err;
    } finally {
      done();
    }
  }

  async function signIn(cwd: string, name: string, threadId: string, local: boolean): Promise<McpAuthResult> {
    const { servers, scopeOf } = await configured(cwd);
    if (!Object.hasOwn(servers, name)) throw fail("not_found", "Codex has no such MCP server.");
    if (!local) throw fail("config_unsupported", `Sign in on the computer that runs Codex: codex mcp login ${name}`);
    signInErrors.delete(name);
    const r = await call("mcpServer/oauth/login", { name, ...(threadId && scopeOf(name) === "project" && { threadId }) });
    const url = r?.authorizationUrl;
    if (!isPage(url)) throw fail("codex_login_failed", "Codex gave no usable sign-in address.");
    const done = secret([url]);
    clearTimeout(signIns.get(name));
    const timer: NodeJS.Timeout = setTimeout(() => endSignIn(name), SIGN_IN_MS);
    timer.unref();
    signIns.set(name, timer);
    // Hidden as long as the page is open.
    setTimeout(done, SIGN_IN_MS).unref();
    return { authUrl: url, requiresUserAction: true };
  }

  // ---- Skills

  async function skills(cwd: string): Promise<SkillsResult> {
    const { data } = await call<{ data?: { skills?: Json[]; errors?: Json[] }[] }>("skills/list", { cwds: [cwd], forceReload: true });
    const found = data?.[0]?.skills ?? [];
    const sourceOf = (s: Json) => String(s.pluginId ?? SCOPES[s.scope] ?? s.scope);
    const label = (s: Json) => {
      const same = found.filter((x) => x.name === s.name);
      if (same.length < 2) return s.name;
      return `${s.name} (${same.filter((x) => sourceOf(x) === sourceOf(s)).length < 2 ? sourceOf(s) : String(s.path).replace(/[\\/]SKILL\.md$/, "")})`;
    };
    const rows = found.map((s): SkillRow => ({ name: s.name, displayName: label(s), description: s.description ?? "", source: sourceOf(s), state: s.enabled ? "on" : "off", advertised: true, handles: { path: s.path } }));
    const errors = (data?.[0]?.errors ?? []).map((e) => ({ path: String(e.path), message: firstLine(server.redact.text(String(e.message))) }));
    return { skills: rows, ...(errors.length && { errors }) };
  }

  return {
    learn: async (cwd) => void (known.get(server)?.has(cwd) || (await configured(cwd).catch(() => {}))),
    async mcp(msg, cwd, { local }) {
      shown.add(cwd);
      const threadId = "sessionId" in msg && typeof msg.sessionId === "string" && ctx.runsIn(msg.sessionId, cwd) ? msg.sessionId : "";
      switch (msg.type) {
        case "mcp.list":
          return list(cwd, threadId);
        case "mcp.toggle":
          await write(await own(cwd, msg.name), "enabled", msg.enabled === true);
          return list(cwd, threadId);
        case "mcp.reconnect":
          await call("config/mcpServer/reload", {});
          reads.clear();
          return list(cwd, threadId);
        case "mcp.add":
          await add(cwd, msg.name, msg.scope, msg.config);
          return {};
        case "mcp.remove":
          await write(await own(cwd, msg.name), undefined, null);
          return {};
        case "mcp.authenticate":
          return signIn(cwd, msg.name, threadId, local);
        case "mcp.clearAuth":
          throw fail("config_unsupported", NO_CLEAR);
        case "mcp.oauthCallback":
          throw fail("config_unsupported", "Codex takes no pasted address. Sign in on the computer that runs Codex.");
      }
    },
    async skills(msg, cwd): Promise<SkillsResult | SkillsSetStateResult> {
      shown.add(cwd);
      const before = await skills(cwd);
      if (msg.type === "skills.list") return before;
      if (msg.state !== "on" && msg.state !== "off") throw bad("Codex has only the states on and off for a skill.");
      const path = msg.handles?.path;
      // An unknown one would be written without an error.
      const hits = before.skills.filter((s) => (path === undefined ? s.name === msg.name : s.handles?.path === path));
      if (!hits.length) throw fail("not_found", "Codex has no such skill.");
      if (hits.length > 1) throw bad("Codex has several skills of this name: name the file.");
      const enabled = msg.state === "on";
      const r = await call("skills/config/write", { path: hits[0]!.handles!.path, enabled });
      tell("skills");
      return { ...(await skills(cwd)), confirmed: r?.effectiveEnabled === enabled };
    },
    async plugins() {
      throw fail("config_unsupported", "Plugins of Codex are not in claude-ui yet.");
    },
  };
}

const firstLine = (s: string) => {
  const line = s.trim().split("\n")[0]!;
  return line.length > ERROR_MAX ? `${line.slice(0, ERROR_MAX)}…` : line;
};
