// The client commands (docs/spec.md "CLI"): status, open (also `open <path>`), sessions, projects, workers. Text by default, `--json` for scripts.
// The token is never written to stdout or stderr except by `open --print`.
import { spawn } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { release } from "node:os";
import { isAbsolute, resolve } from "node:path";
import type { AddonInfo, FsOutsideResult, ListResult, SessionListItem } from "@claude-ui/protocol";
import type { Cli } from "../cli.ts";
import { CtlError, pidAlive, probe, readToken, request, resolvePort, tokenPath } from "./connect.ts";
import { readDaemonFile } from "./daemon-file.ts";

export type ClientIo = {
  env: NodeJS.ProcessEnv;
  /** The config dir: token and daemon.json. */
  dir: string;
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  /** Opens `url`; resolves "app" when the installed app took it (docs/spec.md "Launcher shortcut"), else the browser did. */
  openUrl: (url: string) => Promise<"app" | "browser" | void>;
  /** The folder a relative `open` path resolves against; default `process.cwd()`. */
  cwd?: string;
  /** Replaces the daemon's `session.list` reply (tests). */
  request?: () => Promise<ListResult>;
};

/** An `open` argument that names a path rather than a session id (a missing one is an error, not a session lookup). */
const looksLikePath = (a: string) => isAbsolute(a) || /[/\\]/.test(a) || a.startsWith(".") || a.startsWith("~");

type Client = Extract<Cli, { kind: "client" }>;

/** A start by the launcher shortcut's custom command: opens a running claude-ui. The exit code to end with, or undefined when none runs (start then). */
export async function openRunning(io: ClientIo): Promise<number | undefined> {
  let err = "";
  const code = await runClient({ kind: "client", cmd: "open", json: false }, { ...io, stderr: (s) => (err += s) });
  if (code === 3) return undefined; // not running, no token yet, or another app on the port
  if (err) io.stderr(err);
  return code === 0 ? 0 : 2; // 2: the launcher must not read it as a broken release
}

/** Runs a client command; resolves with the process exit code (0 ok, 1 daemon error, 2 usage, 3 daemon unreachable or no token). */
export async function runClient(cli: Client, io: ClientIo): Promise<number> {
  const out = (s: string) => io.stdout(s.endsWith("\n") ? s : s + "\n");
  const json = (v: unknown) => out(JSON.stringify(v, null, 2));
  try {
    const port = resolvePort({ flag: cli.port, env: io.env, dir: io.dir });
    const tp = tokenPath({ tokenFile: cli.tokenFile, env: io.env, dir: io.dir });
    const token = readToken(tp.file, tp.explicit);
    await probe(port, token);
    const list = () => (io.request ? io.request() : request<ListResult>(port, token, { type: "session.list" }));
    const url = `http://127.0.0.1:${port}/`;
    switch (cli.cmd) {
      case "status": {
        const l = await list();
        const live = l.sessions.filter((s) => !s.archived);
        const byState: Record<string, number> = {};
        for (const s of live) byState[s.state] = (byState[s.state] ?? 0) + 1;
        const file = readDaemonFile(io.dir);
        const info = file?.port === port ? file : undefined;
        const sides = l.sides?.map(({ id, label, state }) => ({ id, label, state }));
        if (cli.json) json({ running: true, port, ...(info && { version: info.version, pid: info.pid, startedAt: info.startedAt }), sessions: { total: live.length, byState }, needsInput: byState.needs_input ?? 0, projects: l.projects.length, ...(sides && { sides }) });
        else
          out(
            `claude-ui${info ? ` ${info.version}` : ""} running on 127.0.0.1:${port}${info ? ` (pid ${info.pid}, since ${info.startedAt})` : ""}\n` +
              `sessions: ${live.length}${live.length ? ` (${Object.entries(byState).map(([k, v]) => `${k} ${v}`).join(", ")})` : ""}, needs input: ${byState.needs_input ?? 0}, projects: ${l.projects.length}` +
              (sides?.length ? `\nsides: ${sides.map((s) => `${s.label} ${s.state}`).join(", ")}` : ""),
          );
        return 0;
      }
      case "sessions": {
        const project = cli.project && resolve(cli.project);
        const rows = (await list()).sessions.filter((s) => (cli.archived || !s.archived) && (!project || s.cwd === project) && (!cli.state || s.state === cli.state));
        if (cli.json) json(rows);
        else out(rows.length ? table(["ID", "STATE", "PROJECT", "ACTIVITY", "TITLE"], rows.map(row)) : "No sessions.");
        return 0;
      }
      case "projects": {
        const l = await list();
        if (cli.json) json({ projects: l.projects, recentProjects: l.recentProjects });
        else out(l.projects.length ? l.projects.join("\n") : "No projects.");
        return 0;
      }
      case "workers": {
        const l = await list();
        const workers = l.sessions.filter((s) => s.coordinatorId && s.workerName);
        if (cli.json) return json(workers), 0;
        if (!workers.length) return out("No workers."), 0;
        const byId = new Map(l.sessions.map((s) => [s.id, s]));
        const title = (id: string) => byId.get(id)?.title;
        const depth = (id: string) => {
          let d = 0;
          for (let cur = byId.get(id); cur?.coordinatorId && d < 20; d++) cur = byId.get(cur.coordinatorId);
          return d;
        };
        const groups = new Map<string, SessionListItem[]>();
        for (const w of workers) groups.set(w.coordinatorId!, [...(groups.get(w.coordinatorId!) ?? []), w]);
        // A worker that has workers heads a group too: its header names the worker row it is (and its coordinator).
        const header = (id: string) => {
          const me = byId.get(id);
          const own = me?.coordinatorId && me.workerName ? ` (worker ${me.workerName} of ${me.coordinatorId})` : "";
          return `coordinator ${id}${title(id) ? ` ${oneLine(title(id)!)}` : ""}${own}`;
        };
        const ordered = [...groups].sort(([a], [b]) => depth(a) - depth(b));
        out(ordered.map(([id, ws]) => `${header(id)}\n${table(["WORKER", "STATE", "ID", "ACTIVITY"], ws.map((w) => [w.workerName!, w.state, w.id, when(w.lastActivity)]))}`).join("\n\n"));
        return 0;
      }
      case "addon": {
        // `addon dev <path>`: install as a dev addon (or switch an installed one of the same folder to dev), enable it unless it needs approval.
        const path = resolve(cli.addonPath!);
        const real = (() => {
          try {
            return realpathSync(path); // the daemon stores the real path
          } catch {
            return path;
          }
        })();
        const call = <T>(msg: { type: string } & Record<string, unknown>) => request<T>(port, token, msg);
        let info: AddonInfo;
        try {
          info = await call<AddonInfo>({ type: "addons.install", source: { kind: "local", path } });
        } catch (e) {
          if (!(e instanceof CtlError) || e.code !== "exists") throw e;
          const { addons } = await call<{ addons: AddonInfo[] }>({ type: "addons.list" });
          const same = addons.find((a) => a.source.kind === "local" && a.source.path === real);
          if (!same) throw e; // the name belongs to another folder or a git addon: say so
          info = same;
        }
        info = await call<AddonInfo>({ type: "addons.setDev", name: info.name, dev: true });
        if (info.state === "disabled") info = await call<AddonInfo>({ type: "addons.setEnabled", name: info.name, enabled: true });
        const next = info.state === "needs_approval" ? "approve its capabilities in the Addons dialog to start watching" : info.state === "enabled" ? "watching the folder, edits reload" : `state ${info.state}`;
        // The kitchen-sink page of the web app (every part in every state, light and dark); no token: the browser is paired already.
        const preview = `${url}#/addon-preview`;
        if (cli.json) json({ name: info.name, state: info.state, dev: true, path, preview, ...(info.lint && { lint: info.lint }) });
        else out(`${info.name}: ${next}${info.lint?.length ? `\nlint: ${info.lint.length} warning(s), see the Addons dialog` : ""}\npreview: ${preview}`);
        return 0;
      }
      case "open": {
        let target = `${url}#token=${token}`;
        let opened = "";
        const arg = cli.target;
        const abs = arg === undefined ? undefined : resolve(io.cwd ?? process.cwd(), arg);
        if (arg !== undefined && abs && existsSync(abs)) {
          // A file or folder (GH-1112): the browser on this machine opens it; no token, like a session link.
          const canon = realpathSync(abs);
          if (statSync(canon).isDirectory()) {
            const o = await request<FsOutsideResult>(port, token, { type: "fs.outside", path: canon });
            if (o.state === "ask") throw new CtlError(1, "path_not_allowed", `${canon} is outside the allowed folders (--roots); a project must be inside them`);
            target = `${url}#open-folder=${encodeURIComponent(o.path)}`;
            opened = (await list()).projects.includes(o.path) ? `Opened project ${o.path}` : `Asked the browser to add ${o.path} as a project`;
          } else {
            target = `${url}#open-file=${encodeURIComponent(canon)}`;
            opened = `Opened ${canon}`;
          }
        } else if (arg !== undefined && looksLikePath(arg)) {
          throw new CtlError(2, "not_found", `no such file or folder: ${abs}`);
        } else if (arg) {
          const found = (await list()).sessions.some((s) => s.id === arg);
          if (!found) throw new CtlError(1, "not_found", `no session ${arg}`);
          // The pairing fragment replaces the session fragment: a deep link opens in a browser that is already paired.
          target = `${url}#${arg}`;
          opened = `Opened session ${arg}`;
        }
        if (cli.print) return out(target), 0;
        let where: "app" | "browser" | void;
        try {
          where = await io.openUrl(target);
        } catch (e) {
          throw new CtlError(1, "open_failed", `cannot open a browser: ${(e as Error).message}; use --print`);
        }
        const into = where === "app" ? "the app" : "the browser";
        out(opened ? `${opened} in ${into}.` : `Opened claude-ui in ${into}.`);
        return 0;
      }
    }
  } catch (e) {
    if (!(e instanceof CtlError)) throw e;
    io.stderr((cli.json ? JSON.stringify({ error: { code: e.code, message: e.message } }) : `claude-ui: ${e.message}`) + "\n");
    return e.exit;
  }
}

const oneLine = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, 60);
const when = (ms: number) => (ms ? new Date(ms).toISOString().slice(0, 16).replace("T", " ") : "");
const row = (s: SessionListItem) => [s.id, s.state + (s.archived ? " (archived)" : ""), s.cwd, when(s.lastActivity), (s.workerName ? `[worker ${s.workerName}] ` : s.coordinator ? "[coordinator] " : "") + oneLine(s.title)];
const table = (head: string[], rows: string[][]) => {
  const all = [head, ...rows];
  const w = head.map((_, i) => Math.max(...all.map((r) => r[i]!.length)));
  return all.map((r) => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(w[i]!))).join("  ").trimEnd()).join("\n");
};

/** How long an opener may run before it counts as launched (xdg-open may stay while the browser starts). */
const OPENER_WAIT_MS = 5_000;

/** Runs the opener; rejects when it cannot start or exits non-zero (a launcher that was still running after OPENER_WAIT_MS counts as launched). */
export function runOpener(cmd: string, args: string[], waitMs = OPENER_WAIT_MS, o: { verbatim?: boolean; ignoreExit?: boolean; show?: boolean; env?: Record<string, string>; detached?: boolean } = {}): Promise<void> {
  return new Promise((ok, fail) => {
    const c = spawn(cmd, args, { stdio: "ignore", windowsHide: !o.show, windowsVerbatimArguments: o.verbatim, env: o.env, detached: o.detached });
    const timer = setTimeout(() => (c.unref(), ok()), waitMs);
    c.once("error", (e) => (clearTimeout(timer), fail(e)));
    c.once("exit", (code) => (clearTimeout(timer), code && !o.ignoreExit ? fail(new Error(`${cmd} exited with code ${code}`)) : ok()));
  });
}

/** This process runs in WSL (1 or 2). */
export const isWsl = process.platform === "linux" && /microsoft/i.test(release());

/** Opens `url` in the default browser: `open` on macOS, `cmd /c start` on Windows, `cmd.exe /c start` in WSL, else xdg-open. */
export function openInBrowser(url: string): Promise<void> {
  const wsl = isWsl;
  const [cmd, args]: [string, string[]] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : wsl ? ["cmd.exe", ["/c", "start", "", url]] : ["xdg-open", [url]];
  return runOpener(cmd, args);
}

/** Asks a running Hub to install its update and restart once idle (an attach-started Hub: to retire). The calls behind `claude-ui update` and a user start's retire. */
export async function askUpdate(port: number, token: string): Promise<{ installed: string; waitingFor: number }> {
  const { installed } = await request<{ installed: string }>(port, token, { type: "update.install" });
  const { waitingFor } = await request<{ waitingFor: number }>(port, token, { type: "update.restart" });
  return { installed, waitingFor };
}

/** `claude-ui update` with a Hub running here: the Hub installs and restarts itself. Resolves with the exit code; undefined when no Hub answers (then the caller installs). */
export async function updateLiveHub(io: { dir: string; env: NodeJS.ProcessEnv; stdout: (s: string) => void; stderr: (s: string) => void }): Promise<number | undefined> {
  const d = readDaemonFile(io.dir);
  if (!d || !pidAlive(d.pid)) return undefined;
  try {
    const tp = tokenPath({ env: io.env, dir: io.dir });
    const r = await askUpdate(d.port, readToken(tp.file, tp.explicit));
    io.stdout(d.startedBy === "attach" ? `The Claude UI started by another computer's attach (pid ${d.pid}) ends ${r.waitingFor ? `when ${r.waitingFor} running turn(s) end` : "now"}; the next attach starts the current build.\n` : `Installed ${r.installed}; the running Claude UI (pid ${d.pid}) ${r.waitingFor ? `restarts when ${r.waitingFor} session(s) are idle` : "restarts now"}.\n`);
    return 0;
  } catch (e) {
    if (!(e instanceof CtlError)) throw e;
    // No Hub answers, or it has no updater (--no-update-check, not started by the launcher): install as without a Hub.
    if (e.exit === 3 || e.code === "update_unavailable") return undefined;
    io.stderr(`claude-ui: ${e.message}\n`);
    return 1;
  }
}
