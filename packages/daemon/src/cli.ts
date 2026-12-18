import { delimiter } from "node:path";
import { parseArgs } from "node:util";
import type { Settings } from "@claude-ui/protocol";

export const HELP = `Usage: claude-ui [options]
       claude-ui update    install the latest version; the next start runs it
       claude-ui launcher install|uninstall|status [--json]   add, remove or check the launcher shortcut (Start menu, Applications, app menu); no daemon needed
       claude-ui <command> [command options]    talk to the running daemon on this machine

Commands:
  status                       daemon up, version, port, session counts
  open [sessionId|path] [--print]   open claude-ui, one session, a file (outside --roots it asks for a
                               read-only confirm in the browser) or a folder (asks to add it as a project);
                               --print prints the link (without an argument the link holds the token)
  sessions, ls                 list sessions [--project <dir>] [--state <state>] [--archived]
  projects                     list projects
  workers                      list orchestration workers by coordinator
  addon dev <path>             install a local folder as an addon in Dev mode (watched, reloads on edit) and
                               enable it when it needs no approval; an addon with capabilities waits for approval
                               in the Addons dialog
Command options: --json (machine output), --port <n> (default: daemon.json of the running daemon, PORT, 4280),
  --token-file <path> (default: CLAUDE_UI_TOKEN_FILE, <config dir>/token). Exit codes: 0 ok, 1 daemon
  error, 2 usage, 3 daemon not running or no token.

Options (a flag overrides its environment variable, which overrides Settings › Launcher):
  --port <n>          port                                   (PORT, default 4280)
  --roots <paths>     allowlisted directories, separated like PATH
                                                             (CLAUDE_UI_ROOTS, default: home directory)
  --hostname <name>   HTTPS name of a private VPN proxy, e.g. tailscale serve
                                                             (CLAUDE_UI_HOSTNAME)
  --tailscale         serve on your tailnet with tailscale serve and print its https link
                                                             (CLAUDE_UI_TAILSCALE=1)
  --lan               also listen on the local network, plain HTTP: the token is
                      readable on the network; no browser push, Copy or app install
                                                             (CLAUDE_UI_LAN=1)
  --allow-bypass      offer the "Bypass permissions" mode    (CLAUDE_UI_ALLOW_BYPASS=1)
  --no-update-check   do not check npm for a newer version   (CLAUDE_UI_UPDATE_CHECK=0)
  --no-os-notify      no desktop notification on this machine when no browser
                      is subscribed to push                  (CLAUDE_UI_OS_NOTIFY=0)
  --no-open           do not open the web UI in this machine's browser at start
                                                             (CLAUDE_UI_OPEN=0)
  -v, --version       print the version
  -h, --help          print this help
`;

/** Printed under a usage error; the full HELP is for `--help`. */
export const USAGE_HINT = "Usage: claude-ui [options] | claude-ui update | claude-ui launcher install|uninstall|status | claude-ui status|open|sessions|projects|workers|addon dev <path> [options]\nRun claude-ui --help for the options.";

/** Printed under the pairing URL of an HTTPS start (--tailscale, --hostname): installing the app needs HTTPS. */
export const PHONE_HINT = "Phone: open the link, then Install app (Android Chrome) or Share > Add to Home Screen (iOS Safari); on iOS paste the link into the app's pairing field.";

export type Cli = { kind: "run"; port: number; roots: string[]; hostname: string | undefined; lan: boolean; allowBypass: boolean; idleCloseMinutes: number; tailscale?: true; updateCheck?: false; osNotify?: false; open?: false } | { kind: "update" } | { kind: "attach"; start: boolean } | { kind: "client"; cmd: ClientCmd; json: boolean; port?: number; tokenFile?: string; target?: string; print?: true; project?: string; state?: string; archived?: true; addonPath?: string } | { kind: "launcher"; action: LauncherAction; json: boolean } | { kind: "help" } | { kind: "version" } | { kind: "error"; message: string };

export type LauncherAction = "install" | "uninstall" | "status";
export type ClientCmd = "status" | "open" | "sessions" | "projects" | "workers" | "addon";
const CLIENT_CMDS: Record<string, ClientCmd> = { status: "status", open: "open", sessions: "sessions", ls: "sessions", projects: "projects", workers: "workers", addon: "addon" };
/** Command names kept for later slices: an error now, so no script depends on them meaning something else. */
const RESERVED = ["new", "send", "tail", "interrupt", "doctor", "logs", "stop"];
const STATES = ["idle", "running", "needs_input", "error", "closed"];
const CLIENT_FLAGS: Record<ClientCmd, string[]> = { status: [], open: ["print"], sessions: ["project", "state", "archived"], projects: [], workers: [], addon: [] };

/**
 * Whether `argv` starts the daemon: everything but a known client command, a reserved name, `update` or `launcher` as the first positional argument, or help or version.
 * Flag tokens are skipped, with the value of the flags this release takes a value for. An unknown flag counts as a daemon flag: an older launcher stays
 * installed while a newer daemon (with flags it does not know) runs under it.
 */
export function isDaemonRun(argv: string[]) {
  if (argv.some((a) => ["-h", "-v", "--help", "--version"].includes(a))) return false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith("-")) return !NOT_A_START.includes(a);
    if (VALUE_FLAGS.includes(a)) i++;
  }
  return true;
}
const VALUE_FLAGS = ["--port", "--roots", "--hostname", "--token-file", "--project", "--state"];
const NOT_A_START = [...Object.keys(CLIENT_CMDS), ...RESERVED, "update", "side", "launcher"];
const DAEMON_ONLY = ["lan", "roots", "hostname", "tailscale", "allow-bypass", "no-update-check", "no-os-notify", "no-open"];

/** `saved`: Settings › Launcher, lowest precedence (flag > env > saved > default); pass it for a daemon start only. */
/** A default-on option is off: its --no-x flag, else its env var ("0" off, other values on), else the saved value. */
const off = (flag: boolean | undefined, envVal: string | undefined, savedVal: boolean | undefined) => flag || (envVal !== undefined ? envVal === "0" : savedVal === false);

export function parseCli(argv: string[], env: NodeJS.ProcessEnv, home: string, saved?: Settings["launcher"]): Cli {
  let values;
  let positionals: string[];
  try {
    const r = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { "no-update-check": { type: "boolean" }, "no-os-notify": { type: "boolean" }, "no-open": { type: "boolean" }, port: { type: "string" }, roots: { type: "string" }, hostname: { type: "string" }, tailscale: { type: "boolean" }, lan: { type: "boolean" }, "allow-bypass": { type: "boolean" }, json: { type: "boolean" }, "token-file": { type: "string" }, print: { type: "boolean" }, project: { type: "string" }, state: { type: "string" }, archived: { type: "boolean" }, attach: { type: "boolean" }, start: { type: "boolean" }, version: { type: "boolean", short: "v" }, help: { type: "boolean", short: "h" } },
    });
    values = r.values;
    positionals = r.positionals;
  } catch (e) {
    return { kind: "error", message: (e as Error).message };
  }
  const word = positionals[0];
  if (values.help) return { kind: "help" };
  if (values.version) return { kind: "version" };
  // `side --attach [--start]`: the bridge to the Hub of this machine (side-attach.ts); run by an attaching Hub over ssh, wsl.exe or docker exec, not in HELP.
  if (word === "side") return values.attach && positionals.length === 1 ? { kind: "attach", start: values.start === true } : { kind: "error", message: "side needs --attach" };
  // `launcher install|uninstall|status [--json]`: the Launcher shortcut from a terminal (ctl/shortcut-cmd.ts); no daemon.
  if (word === "launcher") {
    const action = positionals[1];
    if (!["install", "uninstall", "status"].includes(action ?? "") || positionals.length > 2) return { kind: "error", message: "usage: claude-ui launcher install|uninstall|status [--json]" };
    const bad = Object.keys(values).find((f) => f !== "json" && (values as Record<string, unknown>)[f] !== undefined);
    if (bad) return { kind: "error", message: `--${bad} does not apply to 'launcher'` };
    return { kind: "launcher", action: action as LauncherAction, json: values.json ?? false };
  }
  const cmd = word === undefined ? undefined : CLIENT_CMDS[word];
  if (word !== undefined && word !== "update" && !cmd) return { kind: "error", message: RESERVED.includes(word) ? `'${word}' is not implemented yet` : `unknown command '${word}'` };
  if (cmd) {
    if (cmd === "addon" && (positionals[1] !== "dev" || positionals[2] === undefined)) return { kind: "error", message: "usage: claude-ui addon dev <path>" };
    const extra = positionals.slice(cmd === "open" ? 2 : cmd === "addon" ? 3 : 1);
    if (extra.length) return { kind: "error", message: `unexpected argument '${extra[0]}'` };
    const bad = ["print", "project", "state", "archived"].find((f) => (values as Record<string, unknown>)[f] !== undefined && !CLIENT_FLAGS[cmd].includes(f));
    if (bad) return { kind: "error", message: `--${bad} does not apply to '${word}'` };
    const daemonOnly = DAEMON_ONLY.find((f) => (values as Record<string, unknown>)[f] !== undefined);
    if (daemonOnly) return { kind: "error", message: `--${daemonOnly} starts the daemon; it does not apply to '${word}'` };
    if (values.state !== undefined && !STATES.includes(values.state)) return { kind: "error", message: `invalid state: ${values.state} (${STATES.join(", ")})` };
    if (values.port !== undefined && (!/^\d+$/.test(values.port) || Number(values.port) > 65535)) return { kind: "error", message: `invalid port: ${values.port}` };
    return {
      kind: "client",
      cmd,
      json: values.json ?? false,
      ...(values.port !== undefined && { port: Number(values.port) }),
      ...(values["token-file"] !== undefined && { tokenFile: values["token-file"] }),
      ...(cmd === "open" && positionals[1] !== undefined && { target: positionals[1] }),
      ...(cmd === "addon" && { addonPath: positionals[2]! }),
      ...(values.print && { print: true as const }),
      ...(values.project !== undefined && { project: values.project }),
      ...(values.state !== undefined && { state: values.state }),
      ...(values.archived && { archived: true as const }),
    };
  }
  if (positionals.length > 1) return { kind: "error", message: `unexpected argument '${positionals.at(-1)}'` };
  const clientOnly = ["json", "token-file", "print", "project", "state", "archived"].find((f) => (values as Record<string, unknown>)[f] !== undefined);
  if (clientOnly) return { kind: "error", message: `--${clientOnly} applies to a command (status, open, sessions, projects, workers, addon)` };
  if (positionals[0] === "update") return { kind: "update" };
  const rawPort = values.port ?? env.PORT ?? String(saved?.port ?? 4280);
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || port > 65535) return { kind: "error", message: `invalid port: ${rawPort}` };
  const hostname = values.hostname ?? env.CLAUDE_UI_HOSTNAME;
  const explicitTailscale = values.tailscale ?? (env.CLAUDE_UI_TAILSCALE !== undefined ? env.CLAUDE_UI_TAILSCALE === "1" : undefined);
  if (explicitTailscale && hostname) return { kind: "error", message: "--tailscale sets the hostname itself; drop --hostname / CLAUDE_UI_HOSTNAME" };
  const tailscale = explicitTailscale ?? (!hostname && saved?.tailscale === true);
  const rawIdle = env.CLAUDE_UI_IDLE_CLOSE_MINUTES ?? "10";
  if (!/^\d+$/.test(rawIdle)) return { kind: "error", message: `invalid CLAUDE_UI_IDLE_CLOSE_MINUTES: ${rawIdle}` };
  return {
    kind: "run",
    port,
    roots: values.roots ?? env.CLAUDE_UI_ROOTS ? (values.roots ?? env.CLAUDE_UI_ROOTS)!.split(delimiter).filter(Boolean) : saved?.roots.length ? saved.roots : home.split(delimiter).filter(Boolean),
    hostname,
    lan: values.lan ?? (env.CLAUDE_UI_LAN !== undefined ? env.CLAUDE_UI_LAN === "1" : saved?.lan ?? false),
    allowBypass: values["allow-bypass"] ?? (env.CLAUDE_UI_ALLOW_BYPASS !== undefined ? env.CLAUDE_UI_ALLOW_BYPASS === "1" : saved?.allowBypass ?? false),
    ...(tailscale && { tailscale: true as const }),
    idleCloseMinutes: Number(rawIdle),
    ...(off(values["no-update-check"], env.CLAUDE_UI_UPDATE_CHECK, saved?.updateCheck) && { updateCheck: false as const }),
    ...(off(values["no-os-notify"], env.CLAUDE_UI_OS_NOTIFY, saved?.osNotify) && { osNotify: false as const }),
    ...(off(values["no-open"], env.CLAUDE_UI_OPEN, saved?.open) && { open: false as const }),
  };
}

/** Set by the launcher on a start after an update restart (exit 75): the browser from the first start reconnects by itself. */
export const RESTARTED_ENV = "CLAUDE_UI_RESTARTED";

/**
 * Whether a daemon start opens the web UI in this machine's browser: not after an update restart, not over SSH (the browser
 * would open on the remote machine, if at all), and not on a Linux without a display (WSL opens the Windows browser).
 */
export function autoOpen(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, wsl: boolean) {
  if (env[RESTARTED_ENV] === "1" || env.SSH_CONNECTION || env.SSH_TTY) return false;
  return platform !== "linux" || wsl || Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
}
