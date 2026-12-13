// Test environment shared by every test file (vitest.config.ts setupFiles): git and shell variables the machine must not decide.
// Test repos must store and read LF on every platform. Git for Windows ships core.autocrlf=true in its system config, which turns every
// file a test writes with "\n" into "\r\n" on checkout. A global config of our own (lower priority than a test repo's own config, so a
// test that sets autocrlf itself still wins) pins it off for the git processes the tests and the code under test start. The user's real
// global config is never read or written.
import { createRequire, syncBuiltinESMExports } from "node:module";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type * as ChildProcess from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hermeticGit, TEST_GITCONFIG } from "./vitest.global.ts";

// Normally set by vitest.global.ts (inside the run's temp root, removed at the end). A file run without it (an IDE runner) makes its own and removes it on exit.
if (process.env.GIT_CONFIG_GLOBAL === undefined) {
  const dir = mkdtempSync(join(tmpdir(), "vitest-gitcfg-"));
  const file = join(dir, "gitconfig");
  writeFileSync(file, TEST_GITCONFIG);
  process.env.GIT_CONFIG_GLOBAL = file;
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
}
hermeticGit();

// The Claude CLI exports this in its own shells (and so in an agent's): the daemon passes it on to a worker's query only, and a test that
// compares a coordinator's env with a worker's must not inherit it from the shell that runs the suite.
delete process.env.CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR;

// A daemon of a test without its own projectsDir or claudeDir reads $CLAUDE_CONFIG_DIR, else the user's real ~/.claude: an empty folder of this file instead.
// With the real one (thousands of transcripts) one session.list took 5 s alone and over the 15 s test timeout under a full suite (GH-1034), and its settings decided test results.
// A test that sets the variable itself still wins (setup files run first).
const claudeConfig = mkdtempSync(join(tmpdir(), "vitest-claude-config-"));
process.env.CLAUDE_CONFIG_DIR = claudeConfig;
// A file run without vitest.global.ts (an IDE runner) has no run root that goes at the end.
if (process.env.VITEST_REAL_TMPDIR === undefined) process.on("exit", () => rmSync(claudeConfig, { recursive: true, force: true }));

// The read-only git checks behind the permission tiers fail closed after 5 s per git process (a failed check is "unsafe"/"high"). On Windows in a full suite one git call
// stalled past that twice (tests that took 6.3 and 6.7 s and got the closed answer), so the tests give it 30 s there; the product default is untouched.
if (process.platform === "win32") process.env.CLAUDE_UI_GIT_READONLY_TIMEOUT_MS ??= "30000";

// A failing `execFileSync` (the git calls of the test setups) says only "Command failed: <cmd>" when the process left no stderr: it was killed or died at start.
// Status, signal and stderr go into the message, so a failure shows which of the two it was.
// The CommonJS object: the namespace of an ES import cannot be written to.
const cp = createRequire(import.meta.url)("node:child_process") as typeof ChildProcess;
const execFileSync = cp.execFileSync;
// STATUS_DLL_INIT_FAILED: under load Windows sometimes cannot start a process at all. It never ran, so running the call again cannot repeat a side effect.
const NEVER_STARTED = 0xc0000142;
const startWithRetry = (a: Parameters<typeof execFileSync>) => {
  for (let n = 0; ; n++) {
    try {
      return execFileSync(...a);
    } catch (e) {
      if ((e as { status?: number }).status !== NEVER_STARTED || n >= 5) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250 * 2 ** n);
    }
  }
};
(cp as { execFileSync: typeof execFileSync }).execFileSync = ((...a: Parameters<typeof execFileSync>) => {
  try {
    return startWithRetry(a);
  } catch (e) {
    const x = e as Error & { status?: number | null; signal?: string | null; stderr?: unknown };
    x.message += ` [status=${x.status} signal=${x.signal} stderr=${String(x.stderr ?? "").slice(0, 300)}]`;
    // A git that exits 1 and says nothing (also `commit -q` with nothing to commit, which some helpers cannot tell from a crash): the state of the folder at that moment.
    const [file, args, opts] = a as [string, unknown, { cwd?: string }?];
    if (file === "git" && x.status === 1 && !String(x.stderr ?? "").trim() && opts?.cwd) {
      const probe = (...g: string[]) => {
        try {
          return String(execFileSync("git", g, { cwd: opts.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 20_000 })).trim().slice(0, 300);
        } catch (e2) {
          return `failed status=${(e2 as { status?: number }).status} ${String((e2 as { stderr?: unknown }).stderr ?? "").trim().slice(0, 200)}`;
        }
      };
      x.message += ` [state: args=${JSON.stringify(args)} status=${JSON.stringify(probe("status", "--short"))} head=${JSON.stringify(probe("log", "-1", "--oneline"))}]`;
    }
    throw e;
  }
}) as typeof execFileSync;
syncBuiltinESMExports();