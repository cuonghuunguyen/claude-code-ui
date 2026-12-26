// The login of Codex (docs/spec.md "Codex engine", "Login"): read, sign-in, sign-out. Codex keeps the credentials; a key, an address or a code
// passes through here once and is in no log, file or push. Never log the parameters or the answer of an `account/*` method.
import type { ClientMessage, CodexAccount, CodexAccountResult, CodexLogin } from "@claude-ui/protocol";
import { EngineError } from "./engine-catalogue.ts";
import type { CodexServer } from "./codex-server.ts";

type Json = Record<string, any>;
type LoginMessage = Extract<ClientMessage, { type: "codex.login" }>;

export const SIGNED_OUT = "Codex is not signed in. Sign in in Settings › Engines › Codex.";
const REFUSED = "OpenAI refused the login of Codex (401). Sign in again in Settings › Engines › Codex.";
const PROVIDER_REFUSED = "The model provider refused the login of Codex (401).";
/** A page nobody finishes: Codex waits no longer. */
const LOGIN_MS = 15 * 60_000;
/** Codex can repeat a value in a late line of its log. */
const FORGET_MS = 60_000;
const ERROR_MAX = 200;
/**
 * With one of these, Codex could reach OpenAI without a login of its own: a key, another address, a proxy that adds the credentials.
 * Not each of them does it in each version; a wrong guess costs a late error, a wrong refusal costs the session.
 */
export const LOGIN_ENV = ["OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN", "OPENAI_BASE_URL", "CODEX_CA_CERTIFICATE", "HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"];
/** The provider that uses the login of Codex. */
const OPENAI = "openai";

/** A web page the user can open: https, or http on this computer. */
export function isPage(url: unknown): url is string {
  if (typeof url !== "string" || !URL.canParse(url)) return false;
  const u = new URL(url);
  return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname));
}

const text = (v: unknown) => (typeof v === "string" && v ? v.slice(0, ERROR_MAX) : undefined);

function stateOf(r: Json): CodexAccount {
  const a = r?.account;
  if (!a) return { state: r?.requiresOpenaiAuth ? "signedOut" : "provider" };
  if (a.type === "apiKey") return { state: "apiKey" };
  if (a.type !== "chatgpt") return { state: "other" };
  const email = text(a.email);
  const plan = text(a.planType);
  return { state: "chatgpt", ...(email && { email }), ...(plan && { plan }) };
}

/** Codex got a 401 from the model provider. */
function refused(info: unknown): boolean {
  if (info === "unauthorized") return true;
  return !!info && typeof info === "object" && Object.values(info).some((v) => v?.httpStatusCode === 401);
}

/** What a session needs of the login. */
export type SessionLogin = {
  /** The model provider of a thread, from Codex's answer. */
  learn(threadId: string, provider: unknown): void;
  /** The thread is gone. */
  forget(threadId: string): void;
  /** Throws when it is certain that a turn of the thread would fail for the login. All that is unknown refuses nothing. */
  check(threadId: string, cwd: string): Promise<void>;
  /** A text of Codex without credentials. */
  redact(text: string): string;
  /** The text for the error of a turn: a 401 names the way out. */
  failure(threadId: string, error: Json | null | undefined): string;
};

export type CodexAccounts = SessionLogin & {
  read(o: { start: boolean }): Promise<CodexAccountResult>;
  login(msg: LoginMessage, ctx: { /** The browser is on the machine of Codex. */ local: boolean }): Promise<CodexLogin | CodexAccountResult>;
  cancel(loginId: unknown): Promise<void>;
  logout(): Promise<CodexAccountResult>;
};

export function createCodexAccounts(server: CodexServer, emit: (r: CodexAccountResult) => void, /** Why the login cannot go now. */ busy: () => string | false, /** Codex was signed out and is not any more. */ signedIn: () => void): CodexAccounts {
  const providers = new Map<string, string>();
  let known: CodexAccount | undefined;
  let reading: Promise<CodexAccount> | undefined;
  /** The page sign-in that waits; `forget`: its values are no secret any more. */
  let pending: { id: string; forget: () => void; timer: NodeJS.Timeout } | undefined;
  let last: CodexAccountResult["login"];
  /** Ends that came before the answer of their start. */
  let early: Map<string, Json> | undefined;
  /** Sign-ins and sign-outs run one after the other. */
  let changing: Promise<unknown> = Promise.resolve();
  /** A sign-out runs: a prompt waits for it. */
  let leaving: Promise<unknown> | undefined;
  /** The last answer of Codex was "signed out". */
  let out = false;
  /** The last account told to the pages. */
  let told = "";

  const oneByOne = <T>(work: () => Promise<T>): Promise<T> => {
    const run = changing.then(work);
    changing = run.catch(() => {});
    return run;
  };
  const secret = (...values: string[]) => {
    const forget = values.map((v) => server.redact.add(v));
    return () => void setTimeout(() => forget.forEach((f) => f()), FORGET_MS).unref();
  };

  function changed() {
    known = undefined;
    reading = undefined;
  }
  /** Asks a running Codex; starts it when it is stopped. */
  function ask(): Promise<CodexAccount> {
    if (reading) return reading;
    const run: Promise<CodexAccount> = server
      .request<Json>("account/read", {})
      .then((r) => {
        const account = stateOf(r);
        // Older than a change: a prompt must not be refused for it after the sign-in sent everything again.
        if (reading !== run) return current();
        known = account;
        const was = out;
        out = account.state === "signedOut";
        if (was && !out) signedIn();
        return account;
      })
      .finally(() => {
        if (reading === run) reading = undefined;
      });
    return (reading = run);
  }
  /** Signed out is asked again each time: the way out must work at once. */
  const current = async () => (known && known.state !== "signedOut" ? known : ask());

  async function read(o: { start: boolean }): Promise<CodexAccountResult> {
    const account: CodexAccount = o.start || server.running() ? await current() : { state: "stopped" };
    return { account, ...(last && { login: last }) };
  }

  /** Tells every page. `end`: a sign-in ended. */
  async function tell(end?: CodexAccountResult["login"]) {
    const account = (await read({ start: false }).catch(() => undefined))?.account;
    const now = JSON.stringify(account);
    if (!end && now === told) return;
    told = now;
    emit({ ...(account && { account }), ...(end && { login: end }) });
  }

  /** Ends the page sign-in here; `error` absent: it worked. */
  function finish(error?: string) {
    if (!pending) return;
    clearTimeout(pending.timer);
    last = { id: pending.id, ok: error === undefined, ...(error !== undefined && { error: server.redact.text(error).split("\n")[0]!.slice(0, ERROR_MAX) }) };
    pending.forget();
    pending = undefined;
    changed();
    void tell(last);
  }
  const completed = (p: Json) => finish(p.success ? undefined : (text(p.error) ?? "The sign-in failed."));
  const cancelInCodex = (loginId: string) => server.request("account/login/cancel", { loginId }).catch(() => {});

  server.onGlobal("account/login/completed", (p) => {
    if (typeof p.loginId !== "string") return;
    if (pending?.id === p.loginId) completed(p);
    else early?.set(p.loginId, p);
  });
  server.onGlobal("account/updated", () => {
    changed();
    void tell();
  });
  server.onEnd(() => {
    changed();
    if (pending) finish("Codex stopped during the sign-in.");
    else void tell();
  });

  /** A new sign-in ends the one that waits: Codex runs one at a time. */
  async function endPending(why: string) {
    if (!pending) return;
    const { id } = pending;
    finish(why);
    await cancelInCodex(id);
  }

  async function withKey(value: unknown): Promise<CodexAccountResult> {
    const key = typeof value === "string" ? value.trim() : "";
    // The refusal never repeats it. A shorter one could not be hidden in a text.
    if (key.length < 8 || key.length > 500 || /[\s\p{C}]/u.test(key)) throw new EngineError("bad_request", "That is no API key: 8 to 500 characters without spaces.");
    await endPending("Another sign-in was started.");
    const forget = secret(key);
    try {
      await server.request("account/login/start", { type: "apiKey", apiKey: key });
    } finally {
      forget();
    }
    changed();
    last = undefined;
    const r = await read({ start: true });
    void tell();
    return r;
  }

  async function withPage(method: "browser" | "device"): Promise<CodexLogin> {
    await endPending("Another sign-in was started.");
    early = new Map();
    try {
      const r = await server.request<Json>("account/login/start", { type: method === "browser" ? "chatgpt" : "chatgptDeviceCode" });
      const url = method === "browser" ? r?.authUrl : r?.verificationUrl;
      const { loginId, userCode } = r ?? {};
      if (typeof loginId !== "string" || !isPage(url) || (method === "device" && !text(userCode))) {
        if (typeof loginId === "string") await cancelInCodex(loginId);
        throw new EngineError("codex_login_failed", "Codex gave no usable sign-in address.");
      }
      const code = method === "device" ? (userCode as string) : undefined;
      const timer = setTimeout(() => void endPending("The sign-in took too long."), LOGIN_MS);
      timer.unref();
      pending = { id: loginId, timer, forget: secret(url, ...(code ? [code] : [])) };
      last = { id: loginId };
      // Ended before its answer came: told after the reply, which names the id.
      const over = early.get(loginId);
      if (over) setImmediate(() => pending?.id === loginId && completed(over));
      return { loginId, url, ...(code && { code }) };
    } finally {
      early = undefined;
    }
  }

  return {
    read,
    login(msg, { local }) {
      if (msg.method === "apiKey") return oneByOne(() => withKey(msg.key));
      if (msg.method !== "browser" && msg.method !== "device") throw new EngineError("bad_request", "method must be browser, device or apiKey");
      if (msg.method === "browser" && !local) throw new EngineError("codex_login_remote", "The browser sign-in works only on the computer that runs Codex. Use the device code.");
      return oneByOne(() => withPage(msg.method as "browser" | "device"));
    },
    async cancel(loginId) {
      if (!pending || pending.id !== loginId) return;
      await endPending("The sign-in was cancelled.");
    },
    logout: () =>
      oneByOne(async () => {
        const why = busy();
        if (why) throw new EngineError("codex_busy", why);
        await endPending("The sign-in was cancelled.");
        // The cache goes before a waiting prompt reads it.
        leaving = server.request("account/logout", {}).then(changed).finally(() => (leaving = undefined));
        await leaving;
        last = undefined;
        const r = await read({ start: true });
        void tell();
        return r;
      }),
    learn: (threadId, provider) => void (typeof provider === "string" && providers.set(threadId, provider)),
    forget: (threadId) => void providers.delete(threadId),
    async check(threadId, cwd) {
      if (providers.get(threadId) !== OPENAI) return;
      await leaving?.catch(() => {});
      const account = await current().catch(() => undefined);
      if (account?.state !== "signedOut" || LOGIN_ENV.some((name) => server.env()[name])) return;
      // `openai_base_url`: a gateway that adds the credentials itself. Codex calls it without a login.
      const elsewhere = await server.request<Json>("config/read", { cwd }).then((r) => !r?.config || !!r.config.openai_base_url, () => true);
      if (!elsewhere) throw new EngineError("codex_signed_out", SIGNED_OUT);
    },
    redact: server.redact.text,
    failure(threadId, error) {
      if (refused(error?.codexErrorInfo)) return providers.get(threadId) === OPENAI ? REFUSED : PROVIDER_REFUSED;
      return String(error?.message ?? "The turn failed.");
    },
  };
}
