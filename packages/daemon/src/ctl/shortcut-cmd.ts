// `claude-ui launcher install|uninstall|status` (docs/spec.md "Launcher shortcut"): the Settings switch from a terminal, no daemon needed.
import { existsSync } from "node:fs";
import type { Cli } from "../cli.ts";
import type { Shortcut } from "../shortcut.ts";

export type ShortcutIo = { shortcut: Shortcut | undefined; platform: NodeJS.Platform; stdout: (s: string) => void; stderr: (s: string) => void };

/** Exit code: 0 ok, 1 failed or unsupported. */
export async function runShortcutCommand(cli: Extract<Cli, { kind: "launcher" }>, io: ShortcutIo): Promise<number> {
  const fail = (code: string, message: string) => {
    io.stderr((cli.json ? JSON.stringify({ error: { code, message } }) : `claude-ui: ${message}`) + "\n");
    return 1;
  };
  const out = (json: object, text: string) => io.stdout((cli.json ? JSON.stringify(json) : text) + "\n");
  if (!io.shortcut) return fail("shortcut_unavailable", `the launcher shortcut is not supported on ${io.platform}`);
  const { path } = io.shortcut;
  const was = io.shortcut.installed();
  if (cli.action === "status") {
    const foreign = !was && existsSync(path);
    out({ installed: was, path, ...(foreign && { foreign: true }) }, was ? `installed: ${path}` : foreign ? `not installed: ${path} exists and was not made by claude-ui` : `not installed (${path})`);
    return 0;
  }
  let now: boolean;
  try {
    now = await io.shortcut.set(cli.action === "install");
  } catch (e) {
    return fail("shortcut_failed", (e as Error).message);
  }
  if (cli.action === "install") {
    if (!now) return fail("shortcut_failed", "the launcher shortcut was not created");
    out({ installed: true, path }, `Launcher shortcut created: ${path}`);
  } else out({ installed: now, path }, was ? `Launcher shortcut removed: ${path}` : `No launcher shortcut at ${path}`);
  return 0;
}
