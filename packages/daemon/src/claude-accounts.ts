// The Claude accounts module (CONTEXT.md "Claude account"): which account a folder's Claude CLIs use, their env, each account's plan
// usage, and what happens when an account or the login changes. A token never leaves it except as the env of a CLI process.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import { LOCAL_SIDE, type ServerMessage, type Settings } from "@claude-ui/protocol";
import { queuedQuery } from "./claude-engine.ts";
import { claudeEnv, setClaudeToken } from "./claude-env.ts";
import { TEST_ARGS, TEST_TIMEOUT_MS, testOutcome } from "./claude-test.ts";
import { ConfigError, runCli, type CliRunner } from "./config.ts";
import { createPlanTrackers, usesOauthToken, type PlanTracker } from "./plan-usage.ts";
import { projectOverrides } from "./project-overrides.ts";
import type { createSecrets } from "./secrets.ts";
import type { Session } from "./session.ts";
import type { Sessions } from "./sessions.ts";
import { overrideAccounts, type createSettings } from "./settings.ts";

/** On connect, a plan reading older than this is read again. */
const PLAN_STALE_MS = 5 * 60_000;

/** `key`: `""` Default, `"cli"` the CLI login, else a token account id. `global`: it is the daemon's own account. `name`: absent for Default. */
export type ClaudeAccount = { readonly key: string; readonly env: NodeJS.ProcessEnv; readonly global: boolean; readonly name?: string };
export type AccountTest = { ok: true } | { ok: false; code: "bad_settings" | "claude_auth" | "claude_test_failed"; message: string };

export type ClaudeAccounts = {
  /** The account of the CLIs started for `cwd`: its Project's (a linked Worktree: its main checkout's), else the global one; the global one without `cwd`. */
  of(cwd?: string): ClaudeAccount;
  /** Whether a setting may name `id`: Default, the CLI login or a saved token account. */
  known(id: string): boolean;
  /** After a settings write or an account removal; `before`: the settings before it. Finds out itself which account changed. */
  changed(before: Settings): void;
  /** After a successful `claude auth login`. */
  loginChanged(): void;
  /** One minimal CLI turn on the token of account `id`; calls for one account at the same time share it. Changes nothing. */
  test(id: string): Promise<AccountTest>;
  /** The plan usage tracker of the account `cwd` runs on. */
  plan(cwd: string): PlanTracker;
  /** Sends a new connection the plan usage of every account in use, and reads the old ones again. */
  sendUsage(send: (m: ServerMessage) => void): void;
};

export type ClaudeAccountsDeps = {
  settings: Pick<ReturnType<typeof createSettings>, "get">;
  secrets: Pick<ReturnType<typeof createSecrets>, "claudeAccounts" | "claudeToken">;
  sessions: Pick<Sessions, "values">;
  broadcast(m: ServerMessage): void;
  /** The global account or the login changed, after the live CLIs and the plan usage followed. Not called for a Project's account. */
  onGlobalChanged(): void;
  query?: typeof sdkQuery;
  cli?: CliRunner;
  /** Tests: whether the global account is a token login. */
  oauthToken?: boolean;
};

export function createClaudeAccounts({ settings, secrets, sessions, broadcast, onGlobalChanged, query, cli = runCli, oauthToken }: ClaudeAccountsDeps): ClaudeAccounts {
  /** The account rule: a setting names Default, the CLI login or a token account; an unknown id (removed, hand edit) is Default. `token` as claudeEnv() takes it. */
  const resolve = (id: string): { key: string; token: string | null | undefined; name?: string } => {
    if (id === "cli") return { key: id, token: null, name: "CLI login" };
    const a = id ? secrets.claudeAccounts().find((x) => x.id === id) : undefined;
    return a ? { key: a.id, token: secrets.claudeToken(a.id), name: a.name } : { key: "", token: undefined };
  };
  /** The setting as written, not resolved. */
  const settingOf = (s: Settings, cwd?: string) => (cwd === undefined ? undefined : projectOverrides(s, cwd).account) ?? s.claude.account;
  const globalKey = () => resolve(settingOf(settings.get())).key;
  const envOf = (token: string | null | undefined) => claudeEnv(process.env, token);

  // One tracker per account in use (GH-900): the global account and every one a Project names. `plan_usage` stays the global account's (an older page shows only that).
  const plans = createPlanTrackers({
    onChange: (key, usage) => {
      broadcast({ type: "account_usage", key, usage });
      if (key === globalKey()) broadcast({ type: "plan_usage", usage });
    },
    read: (key, refresh) => queuedQuery(refresh, query, { env: envOf(resolve(key).token) }),
    oauthToken: (key) => (key === globalKey() ? oauthToken : undefined) ?? usesOauthToken(envOf(resolve(key).token)),
    name: (key) => resolve(key).name,
  });
  /** The global account at the last sync. */
  let synced = "";
  const sync = () => {
    const s = settings.get();
    const overrides = s.projects.overrides;
    const local = Object.hasOwn(overrides, LOCAL_SIDE) ? overrideAccounts({ [LOCAL_SIDE]: overrides[LOCAL_SIDE]! }) : [];
    synced = globalKey();
    plans.sync([synced, ...local.map((id) => resolve(id).key)]);
  };
  /** The CLIs started without an account of their own (claude-env.ts). */
  const applyToken = () => setClaudeToken(resolve(settings.get().claude.account).token);

  /** Idle: the CLI closes now and the next prompt starts a new one. Busy: at the end of its turn. */
  const replaceClis = (why: string, hit: (s: Session) => boolean) => {
    for (const s of sessions.values()) {
      if (s.info().engine !== "claude" || !hit(s)) continue;
      if (!s.releaseQuery()) s.staleLogin = true;
      else console.log(`session ${s.id}: ${why}, CLI closed`);
    }
  };

  const loginChanged = () => {
    applyToken();
    replaceClis("Claude login changed", () => true);
    // The meter of the old global account stays until the new one answers: an empty one now (never null: it hides the meter).
    const hadUsage = plans.get(synced)?.current() !== undefined;
    sync();
    if (hadUsage && plans.get(synced)?.current() === undefined) broadcast({ type: "plan_usage", usage: { plan: null, windows: [], status: "allowed" } });
    void plans.reset();
    onGlobalChanged();
  };

  const changed = (before: Settings) => {
    const after = settings.get();
    // The setting, not the resolved account: a removed account differs from Default, and its Sessions still run on its token.
    if (settingOf(before) !== settingOf(after)) return loginChanged();
    applyToken();
    sync();
    replaceClis("Project Claude account changed", (s) => s.live() && settingOf(before, s.cwd) !== settingOf(after, s.cwd));
  };

  const tests = new Map<string, Promise<AccountTest>>();
  const runTest = async (token: string, env: NodeJS.ProcessEnv): Promise<AccountTest> => {
    // Throwaway CLI config: the test touches neither ~/.claude nor the keychain login (the env token wins).
    const dir = mkdtempSync(join(tmpdir(), "claude-ui-test-"));
    try {
      return testOutcome(await cli(TEST_ARGS, dir, "", TEST_TIMEOUT_MS, { ...env, CLAUDE_CODE_MAX_RETRIES: "0", CLAUDE_CONFIG_DIR: dir }), token);
    } catch (e) {
      if (e instanceof ConfigError) return { ok: false, code: "claude_test_failed", message: e.message.replaceAll(token, "***") };
      throw e;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const test = async (id: string): Promise<AccountTest> => {
    const { token } = resolve(id);
    if (!token) return { ok: false, code: "bad_settings", message: "Claude account: unknown account" };
    const env = envOf(token);
    if (!usesOauthToken(env)) return { ok: false, code: "bad_settings", message: "a cloud provider (Bedrock, Vertex, Foundry) is on in the daemon environment: token accounts are not used" };
    let run = tests.get(id);
    if (!run) tests.set(id, (run = runTest(token, env).finally(() => tests.delete(id))));
    return run;
  };

  applyToken();
  sync();

  return {
    of(cwd) {
      const { key, token, name } = resolve(settingOf(settings.get(), cwd));
      // `env` copies the daemon's environment: built only when read (the key alone is read per listed session).
      return { key, global: key === globalKey(), ...(name && { name }), get env() { return envOf(token); } };
    },
    known: (id) => resolve(id).key === id,
    changed,
    loginChanged,
    test,
    plan: (cwd) => plans.ensure(resolve(settingOf(settings.get(), cwd)).key),
    sendUsage(send) {
      sync();
      const global = plans.get(synced)?.current();
      if (global !== undefined) send({ type: "plan_usage", usage: global });
      for (const key of plans.keys()) {
        const t = plans.get(key)!;
        const usage = t.current();
        if (usage !== undefined) send({ type: "account_usage", key, usage });
        if (t.age() > PLAN_STALE_MS) void t.reread();
      }
    },
  };
}
