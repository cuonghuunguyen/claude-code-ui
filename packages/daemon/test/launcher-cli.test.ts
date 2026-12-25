// @module-tag contract
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runShortcutCommand } from "../src/ctl/shortcut-cmd.ts";
import { createShortcut } from "../src/shortcut.ts";

// `claude-ui launcher ...` of the real entry point against a temp HOME: never the real Start menu, Applications or app menu.
const main = join(import.meta.dirname, "../src/main.ts");
const webRoot = join(import.meta.dirname, "../../web/public");
const tmp = mkdtempSync(join(tmpdir(), "cu-launcher-"));
const entries = join(tmp, "entries");
const env: NodeJS.ProcessEnv = { ...process.env };
for (const k of Object.keys(env)) if (k.startsWith("CLAUDE_UI_")) delete env[k];
Object.assign(env, { HOME: tmp, USERPROFILE: tmp, XDG_CONFIG_HOME: join(tmp, "config"), XDG_DATA_HOME: join(tmp, "data"), APPDATA: join(tmp, "appdata"), CLAUDE_UI_SHORTCUT_DIR: entries, CLAUDE_UI_WEB_ROOT: webRoot });
const name = ({ darwin: "Claude UI.app", win32: "Claude UI.lnk" } as Record<string, string>)[process.platform] ?? "claude-ui.desktop";
const path = join(entries, name);

const cli = (...args: string[]) => new Promise<{ code: number; out: string; err: string }>((done) => execFile(process.execPath, ["--import", "tsx", main, "launcher", ...args], { env }, (e, out, err) => done({ code: (e as { code?: number } | null)?.code ?? 0, out, err })));

describe("claude-ui launcher (GH-1152)", () => {
  it("installs, reports and removes the shortcut the daemon reads; never touches an entry it did not make", { timeout: 60_000 }, async () => {
    let r = await cli("status", "--json");
    expect.soft(r.code, "status before").toBe(0);
    expect.soft(JSON.parse(r.out), "status before").toEqual({ installed: false, path });

    r = await cli("install");
    expect.soft(r.code, `install: ${r.err}`).toBe(0);
    expect.soft(r.out, "install").toContain("Launcher shortcut created");
    expect.soft(existsSync(path), "entry exists").toBe(true);
    if (process.platform === "darwin") expect.soft(readFileSync(join(path, "Contents/Info.plist"), "utf8"), "mark").toContain("claude-ui-launcher-shortcut");

    r = await cli("status", "--json");
    expect.soft(JSON.parse(r.out), "status after install").toEqual({ installed: true, path });
    // The Settings side: the daemon builds the same shortcut for `settings.get`.
    const daemonSide = createShortcut({ platform: process.platform, env, home: tmp, configDir: join(tmp, "config", "claude-ui"), webRoot, shell: "/bin/sh" })!;
    expect.soft(daemonSide.installed(), "daemon sees the CLI install").toBe(true);

    r = await cli("uninstall");
    expect.soft(r.code, `uninstall: ${r.err}`).toBe(0);
    expect.soft(existsSync(path), "entry gone").toBe(false);
    r = await cli("uninstall");
    expect.soft(r.code, "second uninstall").toBe(0);
    expect.soft(r.out, "second uninstall").toContain("No launcher shortcut");

    // A foreign entry: never replaced or removed.
    const file = process.platform === "darwin" ? join(path, "Contents/Info.plist") : path;
    mkdirSync(process.platform === "darwin" ? join(path, "Contents") : entries, { recursive: true });
    writeFileSync(file, "the user's own");
    r = await cli("uninstall");
    expect.soft(r.code, "foreign uninstall").toBe(1);
    expect.soft(r.err, "foreign uninstall").toContain("not made by claude-ui");
    r = await cli("install", "--json");
    expect.soft(r.code, "foreign install").toBe(1);
    expect.soft(JSON.parse(r.err).error.code, "foreign install").toBe("shortcut_failed");
    r = await cli("status", "--json");
    expect.soft(JSON.parse(r.out), "foreign status").toEqual({ installed: false, path, foreign: true });
    expect.soft(readFileSync(file, "utf8"), "foreign entry untouched").toBe("the user's own");
  });

  it.skipIf(process.platform === "win32")("install writes the saved start command (GH-1355)", { timeout: 60_000 }, async () => {
    mkdirSync(join(tmp, "config", "claude-ui"), { recursive: true });
    writeFileSync(join(tmp, "config", "claude-ui", "settings.json"), JSON.stringify({ launcher: { command: "npx claude-code-ui" } }));
    rmSync(path, { recursive: true, force: true });
    const r = await cli("install");
    expect(r.code, r.err).toBe(0);
    expect(readFileSync(process.platform === "darwin" ? join(path, "Contents/Resources/start.command") : path, "utf8")).toContain("npx claude-code-ui");
  });

  it("an unsupported platform exits 1 with a message", async () => {
    let err = "";
    const code = await runShortcutCommand({ kind: "launcher", action: "install", json: false }, { shortcut: undefined, platform: "aix", stdout: () => {}, stderr: (s) => (err += s) });
    expect(code).toBe(1);
    expect(err).toContain("not supported on aix");
  });
});
