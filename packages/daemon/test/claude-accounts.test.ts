// @module-tag user-visible
// The Claude accounts module through its interface: which account a folder uses, whose CLI a change replaces, the plan meter, the token test.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerMessage, SettingsPatch } from "@claude-ui/protocol";
import { createClaudeAccounts } from "../src/claude-accounts.ts";
import { setClaudeToken } from "../src/claude-env.ts";
import { ConfigError, type CliRunner } from "../src/config.ts";
import { createSecrets } from "../src/secrets.ts";
import type { Session } from "../src/session.ts";
import { createSettings } from "../src/settings.ts";
import { fakePlanUsage } from "./fake-query.ts";
import { fakeSessions } from "./fake-sessions.ts";

const SECRET = "sk-ant-oat01-TESTSECRET";

afterEach(() => {
  setClaudeToken(undefined);
  vi.unstubAllEnvs();
});

const answersOk: CliRunner = async () => ({ code: 0, stdout: JSON.stringify({ is_error: false }), stderr: "" });

function setup({ cli = answersOk, holdReads = false }: { cli?: CliRunner; holdReads?: boolean } = {}) {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", "inherited");
  for (const k of ["CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"]) vi.stubEnv(k, undefined);
  const settings = createSettings();
  const secrets = createSecrets();
  const work = secrets.addClaudeAccount("Work", SECRET);
  const home = secrets.addClaudeAccount("Home", "tok-home");
  const loaded = new Map<string, Session>();
  const closed: string[] = [];
  const session = (id: string, cwd: string, o: { engine?: string; busy?: boolean; live?: boolean } = {}) => {
    const s = { id, cwd, staleLogin: false, info: () => ({ engine: o.engine ?? "claude" }), live: () => o.live ?? true, releaseQuery: () => !o.busy && !!closed.push(id) };
    loaded.set(id, s as unknown as Session);
    return s;
  };
  const sent: ServerMessage[] = [];
  const onGlobalChanged = vi.fn();
  /** While `holdReads`, plan reads wait in `reads`; each must be answered (the throwaway queue is shared by the process). */
  const reads: (() => void)[] = [];
  const query = (() => ({
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: () => new Promise((r) => (holdReads ? reads.push(() => r(fakePlanUsage)) : r(fakePlanUsage))),
    close: () => {},
  })) as never;
  const accounts = createClaudeAccounts({ settings, secrets, sessions: fakeSessions(loaded), broadcast: (m) => void sent.push(m), onGlobalChanged, query, cli });
  /** A settings write as the settings area does it. */
  const write = (patch: SettingsPatch) => {
    const before = settings.get();
    settings.set(patch);
    accounts.changed(before);
  };
  const project = (account: string | undefined): SettingsPatch => ({ projects: { overrides: { local: account === undefined ? {} : { "/p": { account } } } } });
  return { accounts, settings, secrets, work, home, session, closed, sent, onGlobalChanged, reads, write, project };
}

describe("the account of a folder", () => {
  it.each([
    ["Default keeps the daemon's environment", "", "", "inherited", undefined],
    ["the CLI login has no token", "cli", "cli", undefined, "CLI login"],
    ["a token account", "work", "work", SECRET, "Work"],
    ["an unknown id is Default", "gone", "", "inherited", undefined],
  ])("%s, as the global account and as a Project's", (_name, pick, key, token, name) => {
    const t = setup();
    const id = (k: string) => (k === "work" ? t.work : k);
    const expected = { key: id(key), token, name };
    const seen = (cwd?: string) => {
      const a = t.accounts.of(cwd);
      return { key: a.key, token: a.env.CLAUDE_CODE_OAUTH_TOKEN, name: a.name };
    };
    t.write({ claude: { account: id(pick) } });
    expect(seen()).toEqual(expected);
    expect(seen("/other")).toEqual(expected);
    expect(t.accounts.of("/other").global).toBe(true);
    t.write({ claude: { account: t.home }, ...t.project(id(pick)) });
    expect(seen("/p")).toEqual(expected);
    expect(t.accounts.of("/p").global).toBe(false);
    expect(seen("/other").token).toBe("tok-home");
  });
});

describe("whose CLI a change replaces", () => {
  it("a global account change: every live Claude Session, a busy one at the end of its turn, no other Engine's", () => {
    const t = setup();
    t.write(t.project(t.work));
    t.session("plain", "/other");
    t.session("own-account", "/p");
    const busy = t.session("busy", "/other", { busy: true });
    const opencode = t.session("opencode", "/other", { engine: "opencode", busy: true });
    t.write({ claude: { account: t.home } });
    expect(t.closed).toEqual(["plain", "own-account"]);
    expect([busy.staleLogin, opencode.staleLogin]).toEqual([true, false]);
    expect(t.onGlobalChanged).toHaveBeenCalledTimes(1);
  });

  it("a CLI login: every live Claude Session", () => {
    const t = setup();
    t.write(t.project(t.work));
    t.onGlobalChanged.mockClear();
    t.session("plain", "/other");
    t.session("own-account", "/p");
    t.accounts.loginChanged();
    expect(t.closed).toEqual(["plain", "own-account"]);
    expect(t.onGlobalChanged).toHaveBeenCalledTimes(1);
  });

  it("a Project's account change: only the Sessions of that Project, a busy one at the end of its turn", () => {
    const t = setup();
    t.session("plain", "/other");
    t.session("own", "/p");
    const busy = t.session("own-busy", "/p", { busy: true });
    const other = t.session("other-busy", "/other", { busy: true });
    t.write(t.project(t.work));
    expect(t.closed).toEqual(["own"]);
    expect([busy.staleLogin, other.staleLogin]).toEqual([true, false]);
    // A write that keeps the accounts replaces nothing.
    t.write({ editor: { command: "code" } });
    expect(t.closed).toEqual(["own"]);
    expect(t.onGlobalChanged).not.toHaveBeenCalled();
  });

  it.each(["global", "project"])("a removed account (%s): its Sessions leave its token though the account now counts as Default", (where) => {
    const t = setup();
    t.write(where === "global" ? { claude: { account: t.work } } : t.project(t.work));
    t.session("on-work", "/p");
    const before = t.settings.get();
    t.secrets.removeClaudeAccount(t.work);
    expect(t.accounts.of("/p").key).toBe("");
    t.settings.set(where === "global" ? { claude: { account: "" } } : t.project(undefined));
    t.accounts.changed(before);
    expect(t.closed).toEqual(["on-work"]);
  });
});

it("the plan meter of the old global account stays, empty and never hidden, until the new account answers", async () => {
  const t = setup({ holdReads: true });
  const meter = () => t.sent.filter((m) => m.type === "plan_usage").map((m) => m.usage && { account: m.usage.account, windows: m.usage.windows.length > 0 });
  t.write({ claude: { account: t.work } });
  await vi.waitFor(() => expect(t.reads).toHaveLength(1));
  // No meter yet: nothing to keep.
  expect(meter()).toEqual([]);
  t.reads.shift()!();
  await vi.waitFor(() => expect(meter()).toEqual([{ account: "Work", windows: true }]));
  t.write({ claude: { account: t.home } });
  expect(meter().slice(1)).toEqual([{ account: undefined, windows: false }]);
  await vi.waitFor(() => expect(t.reads).toHaveLength(1));
  t.reads.shift()!();
  await vi.waitFor(() => expect(meter().slice(2)).toEqual([{ account: "Home", windows: true }]));
});

describe("the token test", () => {
  it("two tests of one account at the same time share one CLI run; a later one runs again", async () => {
    const release: (() => void)[] = [];
    const t = setup({ cli: () => new Promise((r) => release.push(() => r({ code: 0, stdout: JSON.stringify({ is_error: false }), stderr: "" }))) });
    const both = Promise.all([t.accounts.test(t.work), t.accounts.test(t.work)]);
    expect(release).toHaveLength(1);
    release[0]!();
    expect(await both).toEqual([{ ok: true }, { ok: true }]);
    void t.accounts.test(t.work);
    expect(release).toHaveLength(2);
    release[1]!();
  });

  it.each([
    ["the CLI's answer", async () => ({ code: 1, stdout: JSON.stringify({ is_error: true, api_error_status: 401, result: `401 invalid ${SECRET}` }), stderr: "" }), "claude_auth", "401 invalid ***"],
    ["a CLI that fails to run", async () => Promise.reject(new ConfigError("cli_timeout", `timed out ${SECRET}`)), "claude_test_failed", "timed out ***"],
  ] as [string, CliRunner, string, string][])("the token is masked in the error: %s", async (_name, cli, code, message) => {
    const t = setup({ cli });
    expect(await t.accounts.test(t.work)).toEqual({ ok: false, code, message });
  });
});
