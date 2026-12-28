// The MCP servers and Skills dialogs of a Codex session (docs/spec.md "Config dialogs"); the Plugins dialog: codex-plugins.ts. Codex reads and writes its own files; claude-ui writes only the user configuration.
// `config/read` answers with env values and headers in clear text: rows are built field by field, and no answer or parameter of these requests goes into a text or a log.
import { isDeepStrictEqual } from "node:util";
import type { ConfigCapabilities, ConfigKind, McpAddConfig, McpAuthResult, McpListResult, McpServerInfo, SkillRow, SkillsResult, SkillsSetStateResult } from "@claude-ui/protocol";
import { isPage } from "./codex-account.ts";
import { CODEX_PLUGIN_CONFIG, createCodexPlugins } from "./codex-plugins.ts";
import { createCodexRedact } from "./codex-redact.ts";
import { LONG, secretsOf } from "./codex-secrets.ts";
import { CodexError, type CodexServer } from "./codex-server.ts";
import { mcpAddArgs } from "./config.ts";
import { freePort, ours } from "./mcp-callback.ts";
import { EngineError, type EngineConfig } from "./engine-catalogue.ts";

type Json = Record<string, any>;

const USER_ONLY = "Codex lets claude-ui change only your user configuration. Change this server where it is defined, for example in .codex/config.toml of the project.";
const NO_CLEAR = "Codex cannot clear a server's sign-in here. Run codex mcp logout <name>.";
export const CODEX_CONFIG: ConfigCapabilities = {
  mcpScopes: ["user"],
  mcpTransports: ["stdio", "http"],
  skillStates: ["on", "off"],
  ...CODEX_PLUGIN_CONFIG,
  mcpListStarts: true,
  mcpAuthKnown: true,
  texts: { skillPrefix: "$", signInCallback: "After you sign in, the browser cannot open the next page. Copy the address of that page and paste it here:" },
  gaps: { mcpClearAuth: NO_CLEAR, mcpReadOnly: USER_ONLY, skillTokens: "Codex reports no token count per skill.", ...CODEX_PLUGIN_CONFIG.gaps },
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
/** How long Codex's listener may take to answer, and to report the sign-in. */
const LISTENER_MS = 10_000;
const COMPLETED_MS = 60_000;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const NO_CODE = "The pasted address has no code. Paste the address of the page that opened after you signed in.";
/** A name that a shell takes as one word: the others are in no command to copy. */
const SAFE_NAME = /^[\w@:.][\w@:./-]*$/;
/** So often a write is tried while other programs write too. */
const TRIES = 3;
const STALE = /modified since last read/i;
const NEEDS_LOGIN = /not logged in|auth(?:entication|orization)? required/i;
/** The Rust type of the connection in a start error: longer than the reason after it. */
const TRANSPORT = /Send message error Transport \[[^\]]*\] error: /g;
const SCOPES: Record<string, string> = { repo: "project", system: "built-in" };

const fail = (code: string, message: string) => new EngineError(code, message);
const bad = (message: string) => fail("bad_request", message);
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

/** The credentials of the last read configuration of each folder; the functions forget them. */
const learned = new WeakMap<CodexServer, Map<string, (() => void)[]>>();
/** No text of Codex repeats a credential of the MCP servers of `cwd` from now on. `servers`: `mcp_servers` of a `config/read`. */
export function learnSecrets(server: CodexServer, cwd: string, servers: Record<string, Json> | null | undefined): void {
  if (!servers) return;
  const folders = learned.get(server) ?? new Map<string, (() => void)[]>();
  learned.set(server, folders);
  const old = folders.get(cwd) ?? [];
  folders.set(cwd, Object.values(servers).flatMap((s) => secretsOf(s, server.env()).everywhere).map((v) => server.redact.add(v)));
  for (const forget of old) forget();
}

/** A text about a server without any value of its entry. */
function hide(text: string, { own }: { own: string[] }): string {
  const redact = createCodexRedact();
  for (const v of own) if (v.length >= LONG) redact.add(v);
  const short = own.filter((v) => v.length < LONG).map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const out = redact.text(text);
  return short.length ? out.replace(new RegExp(`(?<!\\w)(?:${short.join("|")})(?!\\w)`, "g"), "[redacted]") : out;
}

/** Header lines "Name: value" and env lines "KEY=value" of the add form as Codex takes them. A space at the end of an environment value belongs to it. */
const pairs = (lines: string[], sep: string) => Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf(sep)).trim(), l.slice(l.indexOf(sep) + 1)]));
const headersOf = (lines: string[]) => Object.fromEntries(Object.entries(pairs(lines, ":")).map(([name, value]) => [name, value.trim()]));

/** What one `config/read` says about the servers, plugins and marketplaces of a folder. */
export type Configured = {
  servers: Record<string, Json>;
  scopeOf(name: string): string;
  taken: Set<string>;
  version: string | undefined;
  /** The entries of the user configuration. */
  ownPlugins: Record<string, Json>;
  /** The entries that count in the folder. */
  plugins: Record<string, Json>;
  marketplaces: Record<string, Json>;
  pluginsOff: boolean;
  /** `mcp_oauth_callback_url` of the user's configuration. */
  callbackUrl?: string;
};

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
  /** A sign-in whose redirect is handed to a listener of Codex: claude-ui's page or the pasted address, by server. */
  type Outcome = { success: boolean; error?: string };
  type Flow = { listener: string; state: string; own?: CodexServer; done: Promise<Outcome>; settle(o: Outcome): void };
  const flows = new Map<string, Flow>();
  const newFlow = (listener: string, state: string, own?: CodexServer): Flow => {
    let settle!: (o: Outcome) => void;
    const done = new Promise<Outcome>((r) => (settle = r));
    return { listener, state, own, done, settle };
  };
  const dropFlow = (name: string) => {
    const flow = flows.get(name);
    flows.delete(name);
    void flow?.own?.close();
  };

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
    dropFlow(name);
    if (error !== undefined) signInErrors.set(name, `The sign-in failed: ${firstLine(server.redact.text(error))}`);
    reads.clear();
  }
  const completed = (p: Json) => {
    if (typeof p.name !== "string") return;
    const error = p.success ? undefined : String(p.error ?? "no reason");
    flows.get(p.name)?.settle({ success: !!p.success, error });
    endSignIn(p.name, error);
    tell("mcp");
  };
  // The end of an older sign-in of the main process is not the end of the newer one in its own process.
  server.onGlobal("mcpServer/oauthLogin/completed", (p) => void (flows.get(p.name as string)?.own || completed(p)));
  server.onEnd(() => {
    for (const name of [...signIns.keys()]) endSignIn(name, "Codex stopped.");
    reads.clear();
  });

  // ---- MCP servers

  /** The entries of every configuration file, the effective ones and where each is defined. */
  async function configured(cwd: string): Promise<Configured> {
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
    // Of the file that is written: a profile has its own.
    const user = layers.find((l) => l.name?.type === "user" && !l.name.profile);
    return { servers, scopeOf, taken, version: user?.version, ownPlugins: user?.config?.plugins ?? {}, plugins: r?.config?.plugins ?? {}, marketplaces: r?.config?.marketplaces ?? {}, pluginsOff: r?.config?.features?.plugins === false, callbackUrl: r?.config?.mcp_oauth_callback_url ?? undefined };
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

  /** One write of a page after the other. */
  let writing: Promise<unknown> = Promise.resolve();
  /** `check` throws when the write must not be. Codex refuses it when the file is another one than the one that was checked: another program can write between the two. */
  function writeKey(cwd: string, path: string, value: unknown, check: (now: Configured) => void | Promise<void>, written: () => void): Promise<void> {
    const run = async () => {
      let r: Json | undefined;
      for (let n = 1; !r; n++) {
        const now = await configured(cwd);
        await check(now);
        r = await call("config/batchWrite", { edits: [{ keyPath: path, value, mergeStrategy: "replace" }], ...(now.version && { expectedVersion: now.version }), reloadUserConfig: true }).catch((err: Error) => {
          if (n < TRIES && STALE.test(err.message)) return undefined;
          throw err;
        });
      }
      written();
      if (r.status === "okOverridden") throw fail("config_overridden", `Saved, but another configuration of Codex has priority: ${firstLine(server.redact.text(String(r.overriddenMetadata?.message ?? "")))}`);
    };
    const done = writing.then(run);
    writing = done.catch(() => {});
    return done;
  }
  const write = (cwd: string, name: string, key: string | undefined, value: unknown, check: (now: Configured) => void) =>
    writeKey(cwd, keyPath(name, key), value, check, () => {
      signInErrors.delete(name);
      reads.clear();
      tell("mcp");
    });
  const known = ({ servers }: Configured, name: unknown): string => {
    if (typeof name !== "string" || !Object.hasOwn(servers, name)) throw fail("not_found", "Codex has no such MCP server.");
    return name;
  };
  /** Only the user configuration can be written; an entry for a server of another file breaks the whole configuration. */
  const own = (now: Configured, name: unknown) => {
    if (now.scopeOf(known(now, name)) !== "user") throw fail("config_unsupported", USER_ONLY);
  };

  async function remove(cwd: string, name: string) {
    let seen: Json | undefined;
    await write(cwd, name, undefined, null, (now) => {
      own(now, name);
      if (seen && !isDeepStrictEqual(seen, now.servers[name])) throw fail("config_changed", `The MCP server ${name} was changed by another program. Look at it before you remove it.`);
      seen = now.servers[name];
    });
  }

  async function add(cwd: string, name: string, scope: string, config: McpAddConfig) {
    if (scope !== "user") throw fail("config_unsupported", USER_ONLY);
    mcpAddArgs(name, scope, config);
    if (config.transport === "sse") throw fail("config_unsupported", "Codex has no SSE transport. Use HTTP.");
    if (config.transport === "http" && !(URL.canParse(config.url) && /^https?:$/.test(new URL(config.url).protocol))) throw bad("Enter a URL that starts with https:// or http://.");
    const entry =
      config.transport === "stdio"
        ? { command: config.command, args: config.args, ...(config.env.length && { env: pairs(config.env, "=") }) }
        : { url: config.url, ...(config.headers.length && { http_headers: headersOf(config.headers) }) };
    const secrets = secretsOf(entry);
    const done = secret(secrets.everywhere);
    try {
      await write(cwd, name, undefined, entry, ({ taken }) => {
        // Also in a file that is not trusted yet: two entries of one name can make the configuration invalid, and then no session of the folder starts.
        if (taken.has(name)) throw fail("already_exists", `Codex has an MCP server named ${name} already.`);
      });
    } catch (err) {
      // Codex can repeat a value in its refusal.
      throw err instanceof EngineError ? fail(err.code, hide(err.message, secrets)) : err;
    } finally {
      done();
    }
  }

  /** Waits `SIGN_IN_MS` for the sign-in of `name`; its page's address is hidden that long. */
  function holdSignIn(name: string, url: string) {
    const done = secret([url]);
    clearTimeout(signIns.get(name));
    const timer: NodeJS.Timeout = setTimeout(() => endSignIn(name), SIGN_IN_MS);
    timer.unref();
    signIns.set(name, timer);
    setTimeout(done, SIGN_IN_MS).unref();
  }

  /** The sign-in in a process of its own that returns to claude-ui's page. Undefined: Codex cannot. */
  async function redirected(name: string, redirectUri: string): Promise<McpAuthResult | undefined> {
    let own: CodexServer | undefined;
    try {
      const port = await freePort();
      own = server.signIn([`mcp_oauth_callback_url=${redirectUri}`, `mcp_oauth_callback_port=${port}`]);
      // Before the request: the end can come at once.
      let flow: Flow | undefined;
      own.onGlobal("mcpServer/oauthLogin/completed", (p) => {
        const other = flows.get(name)?.own;
        if (!other || other === own) completed(p);
      });
      own.onEnd(() => flow?.settle({ success: false, error: "Codex stopped." }));
      const r = await own.request<Json>("mcpServer/oauth/login", { name, timeoutSecs: SIGN_IN_MS / 1000 });
      const url = r?.authorizationUrl;
      const hit = ours(url, redirectUri);
      if (!isPage(url) || !hit?.state) throw new Error("not our redirect");
      holdSignIn(name, url);
      // Codex appends an ID of the server to the path.
      flow = newFlow(`http://127.0.0.1:${port}${new URL(hit.redirectUri).pathname}`, hit.state, own);
      // Also the one of a request that ran beside this one: its process would have no owner.
      dropFlow(name);
      flows.set(name, flow);
      return { authUrl: url, requiresUserAction: true };
    } catch {
      void own?.close();
      return undefined;
    }
  }

  async function signIn(cwd: string, name: string, threadId: string, here: boolean, redirectUri?: string): Promise<McpAuthResult> {
    const now = await configured(cwd);
    known(now, name);
    signInErrors.delete(name);
    dropFlow(name);
    const entry = now.servers[name]!;
    // Only a server of the user configuration is in a process without a thread; a client ID has its own registered address, and so has a callback URL of the user.
    if (redirectUri && now.scopeOf(name) === "user" && !entry.oauth?.client_id && !entry.client_id && !now.callbackUrl) {
      const r = await redirected(name, redirectUri);
      if (r) return r;
    }
    const r = await call("mcpServer/oauth/login", { name, ...(threadId && now.scopeOf(name) === "project" && { threadId }) });
    const url = r?.authorizationUrl;
    if (!isPage(url)) throw fail("codex_login_failed", "Codex gave no usable sign-in address.");
    if (!here) {
      // A browser on another machine pastes the address of Codex's own listener, which the daemon opens.
      const query = new URL(url).searchParams;
      const redirect = query.get("redirect_uri") ?? "";
      const at = URL.canParse(redirect) ? new URL(redirect) : undefined;
      const state = query.get("state");
      if (!at || at.protocol !== "http:" || !LOOPBACK.has(at.hostname) || !state)
        throw fail("config_unsupported", `Sign in on the computer that runs Codex${SAFE_NAME.test(name) ? `: codex mcp login ${name}` : ", with codex mcp login."}`);
      dropFlow(name);
      flows.set(name, newFlow(at.origin + at.pathname, state));
    }
    holdSignIn(name, url);
    return { authUrl: url, requiresUserAction: true };
  }

  /** The address of the page after the sign-in: only its query reaches the listener Codex named, never its host, port or path. */
  async function finish(name: string, pasted: string): Promise<void> {
    const flow = flows.get(name);
    if (!flow) throw fail("login_failed", "The sign-in expired. Start it again.");
    const url = URL.canParse(pasted.trim()) ? new URL(pasted.trim()) : undefined;
    const code = url?.searchParams.get("code");
    if (!url || (!code && !url.searchParams.get("error"))) throw fail("invalid_input", NO_CODE);
    if (url.searchParams.get("state") !== flow.state) throw fail("invalid_input", "This address belongs to another sign-in.");
    const values = [pasted.trim(), code, flow.state].filter((v): v is string => !!v);
    const forget = secret(values);
    let timer: NodeJS.Timeout | undefined;
    try {
      await fetch(flow.listener + url.search, { redirect: "manual", signal: AbortSignal.timeout(LISTENER_MS) })
        .then((r) => r.body?.cancel())
        .catch(() => Promise.reject(fail("login_failed", "Codex's sign-in listener did not answer. Start the sign-in again.")));
      // The HTTP status says nothing: 200 also for a code the server does not accept.
      const late = new Promise<Outcome>((r) => (timer = setTimeout(() => r({ success: false, error: "Codex did not report the sign-in." }), COMPLETED_MS)));
      const r = await Promise.race([flow.done, late]);
      if (!r.success) throw fail("login_failed", firstLine(values.reduce((t, v) => t.replaceAll(v, "***"), server.redact.text(r.error ?? "The sign-in failed."))));
      reads.clear();
    } finally {
      clearTimeout(timer);
      if (flows.get(name) === flow) dropFlow(name);
      forget();
    }
  }

  const plugins = createCodexPlugins({
    server,
    call,
    configured,
    hide,
    firstLine,
    write: writeKey,
    changed() {
      // A plugin brings MCP servers and skills.
      reads.clear();
      for (const kind of ["plugins", "skills", "mcp"] as const) tell(kind);
    },
  });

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
    learn: async (cwd) => void (learned.get(server)?.has(cwd) || (await configured(cwd).catch(() => {}))),
    async mcp(msg, cwd, { local, page = local }) {
      shown.add(cwd);
      const threadId = "sessionId" in msg && typeof msg.sessionId === "string" && ctx.runsIn(msg.sessionId, cwd) ? msg.sessionId : "";
      switch (msg.type) {
        case "mcp.list":
          return list(cwd, threadId);
        case "mcp.toggle":
          await write(cwd, msg.name, "enabled", msg.enabled === true, (now) => own(now, msg.name));
          return list(cwd, threadId);
        case "mcp.reconnect":
          await call("config/mcpServer/reload", {});
          reads.clear();
          return list(cwd, threadId);
        case "mcp.add":
          await add(cwd, msg.name, msg.scope, msg.config);
          return {};
        case "mcp.remove":
          await remove(cwd, msg.name);
          return {};
        case "mcp.authenticate":
          return signIn(cwd, msg.name, threadId, page, msg.redirectUri);
        case "mcp.clearAuth":
          throw fail("config_unsupported", NO_CLEAR);
        case "mcp.oauthCallback":
          await finish(msg.name, msg.callbackUrl);
          return {};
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
    plugins: async (msg, cwd) => (shown.add(cwd), plugins(msg, cwd)),
  };
}

const firstLine = (s: string) => {
  const line = s.trim().split("\n")[0]!;
  return line.length > ERROR_MAX ? `${line.slice(0, ERROR_MAX)}…` : line;
};
