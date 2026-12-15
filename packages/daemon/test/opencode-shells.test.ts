// @module-tag user-visible
// Run in background for OpenCode 1 Bash calls (GH-1242): real bash and zsh processes behind the relay, no OpenCode. The plugin's env is read from the generated plugin itself.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createOpenCodeShells, shellNoticeOf, shellNoticeText, type OpenCodeShells, type ShellEvent } from "../src/opencode-shells.ts";

const until = async (f: () => unknown, ms = 5000) => {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 20));
  }
};

let shells: OpenCodeShells | undefined;
afterEach(() => (shells?.close(), (shells = undefined)));

/** The plugin the server env names, called as OpenCode calls its `shell.env` hook. */
async function setup() {
  shells = createOpenCodeShells();
  const env = shells.serverEnv({});
  const url = JSON.parse(env.OPENCODE_CONFIG_CONTENT!).plugin[0] as string;
  const hooks = await (await import(url)).ClaudeUiShells();
  const events: [string, ShellEvent][] = [];
  shells.watch((id, e) => events.push([id, e]));
  const launch = async (shell: string, command: string, callID: string) => {
    const out = { env: {} as Record<string, string> };
    await hooks["shell.env"]({ callID, cwd: "/", sessionID: "ses" }, out);
    const child = spawn(shell, ["-c", command], { env: { ...process.env, ...out.env }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    child.stdout.on("data", (d) => (stdout += d));
    const exited = new Promise<number | null>((r) => child.on("exit", (c) => r(c)));
    return { child, exited, stdout: () => stdout };
  };
  return { shells, events, launch, dir: dirname(fileURLToPath(url)) };
}

const zsh = existsSync("/bin/zsh");
describe.skipIf(process.platform === "win32")("Run in background of OpenCode 1 Bash calls", () => {
  it.each(["/bin/bash", ...(zsh ? ["/bin/zsh"] : [])])("%s: the relay registers and relays output; Run in background returns the placeholder while the command runs on to its exit code", async (shell) => {
    const t = await setup();
    const p = await t.launch(shell, "echo a; sleep 2; echo b; exit 3", "call_1");
    await until(() => t.events.some(([id, e]) => id === "call_1" && e.kind === "ready"));
    expect(t.shells.move("call_1")).toBe(true);
    const at = Date.now();
    expect(await p.exited).toBe(0);
    expect(Date.now() - at).toBeLessThan(1500);
    expect(p.stdout()).toMatch(/^a\n\nCommand running in background with ID: call_1\. Output is being written to: .+call_1\.out\n$/);
    await until(() => t.events.some(([id, e]) => id === "call_1" && e.kind === "ended"));
    expect(t.events.find(([, e]) => e.kind === "ended")![1]).toEqual({ kind: "ended", exit: 3 });
    expect(t.shells.output("call_1")).toEqual({ output: "a\nb\n", truncated: false });
    // Once moved it cannot move again.
    expect(t.shells.move("call_1")).toBe(false);
  });

  it("a command that is not moved ends with its own exit code and output; the user's BASH_ENV is back in its environment and no CCUI_ variable is left", async () => {
    process.env.BASH_ENV = "/nonexistent/user-bash-env";
    try {
      const t = await setup();
      const p = await t.launch("/bin/bash", 'echo "[$BASH_ENV]"; env | grep -c CCUI_; exit 4', "call_2");
      expect(await p.exited).toBe(4);
      expect(p.stdout()).toBe("[/nonexistent/user-bash-env]\n0\n");
      // Its files are gone with it: nothing to move.
      expect(t.shells.move("call_2")).toBe(false);
    } finally {
      delete process.env.BASH_ENV;
    }
  });

  it("a shell that does not run the startup file (sh) never registers and runs the command as before", async () => {
    const t = await setup();
    const p = await t.launch("/bin/sh", "echo plain; exit 2", "call_3");
    expect(await p.exited).toBe(2);
    expect(p.stdout()).toBe("plain\n");
    expect(t.events).toEqual([]);
    expect(t.shells.move("call_3")).toBe(false);
  });

  it("a call without an id (bash mode's pty, OpenCode's own shells) gets no environment", async () => {
    const t = await setup();
    const hooks = await (await import(JSON.parse(t.shells.serverEnv({}).OPENCODE_CONFIG_CONTENT!).plugin[0])).ClaudeUiShells();
    const out = { env: {} };
    await hooks["shell.env"]({ cwd: "/" }, out);
    expect(out.env).toEqual({});
  });

  it("OpenCode's abort or timeout (SIGTERM to the relay) kills the command", async () => {
    const t = await setup();
    const p = await t.launch("/bin/bash", "sleep 30", "call_4");
    await until(() => existsSync(`${t.dir}/call_4.json`));
    const reg = JSON.parse(readFileSync(`${t.dir}/call_4.json`, "utf8")) as { pgid: number };
    p.child.kill("SIGTERM");
    await p.exited;
    await until(() => {
      try {
        process.kill(-reg.pgid, 0);
        return false;
      } catch {
        return true;
      }
    }, 4000);
  });

  it("kill() stops a moved shell: it ends stopped", async () => {
    const t = await setup();
    const p = await t.launch("/bin/bash", "sleep 30", "call_5");
    await until(() => t.events.some(([, e]) => e.kind === "ready"));
    expect(t.shells.kill("call_5")).toBe(false); // not moved yet
    expect(t.shells.move("call_5")).toBe(true);
    await p.exited;
    expect(t.shells.kill("call_5")).toBe(true);
    await until(() => t.events.some(([, e]) => e.kind === "ended"), 6000);
    expect(t.events.find(([, e]) => e.kind === "ended")![1]).toEqual({ kind: "ended", stopped: true });
  });

  it("close() kills the moved shells that still run", async () => {
    const t = await setup();
    const p = await t.launch("/bin/bash", "sleep 30", "call_6");
    await until(() => t.events.some(([, e]) => e.kind === "ready"));
    t.shells.move("call_6");
    await p.exited;
    const reg = JSON.parse(readFileSync(`${t.dir}/call_6.json`, "utf8")) as { pgid: number };
    t.shells.close();
    expect(existsSync(t.dir)).toBe(false);
    await until(() => {
      try {
        process.kill(-reg.pgid, 0);
        return false;
      } catch {
        return true;
      }
    }, 4000);
  });

  it("serverEnv adds the plugin to the user's OPENCODE_CONFIG_CONTENT, keeps the rest, and is off for a value that is not a JSON object", () => {
    shells = createOpenCodeShells();
    const merged = JSON.parse(shells.serverEnv({ OPENCODE_CONFIG_CONTENT: JSON.stringify({ theme: "x", plugin: ["a"] }) }).OPENCODE_CONFIG_CONTENT!);
    expect(merged.theme).toBe("x");
    expect(merged.plugin).toHaveLength(2);
    expect(merged.plugin[0]).toBe("a");
    expect(merged.plugin[1]).toMatch(/^file:\/\/.+plugin\.mjs$/);
    expect(shells.serverEnv({ OPENCODE_CONFIG_CONTENT: "{ // jsonc" })).toEqual({});
    expect(shells.serverEnv({ OPENCODE_CONFIG_CONTENT: "[1]" })).toEqual({});
  });

  it("the end notice names the call, status and exit code and carries the output tail; shellNoticeOf reads it back", () => {
    const text = shellNoticeText({ callId: "call_7", command: "npm run build\n  --prod", out: "/t/call_7.out", exit: 2, tail: "boom\n" });
    expect(text).toContain("<summary>Background command \"npm run build --prod\" failed with exit code 2</summary>");
    expect(text.endsWith("boom\n")).toBe(true);
    expect(shellNoticeOf(text)).toEqual({ callId: "call_7", status: "failed", exit: 2 });
    expect(shellNoticeOf(shellNoticeText({ callId: "c", command: "x", out: "o", exit: 0, tail: "" }))).toEqual({ callId: "c", status: "completed", exit: 0 });
    expect(shellNoticeOf(shellNoticeText({ callId: "c", command: "x", out: "o", stopped: true, tail: "" }))).toEqual({ callId: "c", status: "killed" });
    expect(shellNoticeOf("<task-notification>\n<task-id>t</task-id>\n<task-type>inline_task</task-type>")).toBeUndefined();
  });
});
