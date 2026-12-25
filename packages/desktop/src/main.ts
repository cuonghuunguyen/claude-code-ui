// Claude UI desktop app: a window on the web app of the daemon of this machine (docs/spec.md "Desktop app").
import { app, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from "electron";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "../../daemon/src/token.ts";
import { DaemonKeeper } from "./daemon.ts";
import { fragmentFor } from "./links.ts";
import { mark, setLogDir } from "./log.ts";
import { resolveEnv } from "./shell-env.ts";
import { checkForUpdate } from "./updater.ts";
import { applyFragment, connect, createMain, hideAll, setStatus, showMain } from "./windows.ts";

/** Set by the build (scripts/build.mjs): a test build. */
declare const SMOKE: boolean;

/** The bundled daemon and Node.js: `Resources/{daemon,node}` of the app, `packages/desktop/stage` from source. */
const res = app.isPackaged ? process.resourcesPath : join(import.meta.dirname, "../stage");
const node = join(res, "node", process.platform === "win32" ? "node.exe" : "node");
let keeper: DaemonKeeper | undefined;
let quitting = false;
let tray: Tray | undefined;

function openLinks(links: string[]) {
  for (const link of links) {
    const fragment = fragmentFor(link, (p) => statSync(p, { throwIfNoEntry: false })?.isDirectory());
    if (fragment) applyFragment(fragment);
    else mark("ignored a link with an unsupported form");
  }
  showMain();
}
const linksIn = (argv: string[]) => argv.filter((a) => a.startsWith("claude-ui://"));

async function stopDaemon() {
  quitting = true;
  hideAll();
  await keeper?.stop();
}
async function quit() {
  if (quitting) return;
  await stopDaemon();
  app.exit(0);
}

function buildMenu() {
  // macOS needs a menu for the clipboard and undo keys. No Close Window item and no accelerator for Cmd+W, T, K, N, R or comma: the web app gets them.
  const template: MenuItemConstructorOptions[] = [
    { label: "Claude UI", submenu: [{ role: "about" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] },
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }] },
  ];
  Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate(template) : null);
  const icon = nativeImage.createFromPath(join(import.meta.dirname, "../assets/128x128.png"));
  tray = new Tray(process.platform === "darwin" ? icon.resize({ width: 18, height: 18 }) : icon);
  tray.setToolTip("Claude UI");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open Claude UI", click: showMain },
      { label: "Check for updates", click: () => void checkForUpdate({ node, stopDaemon }, true) },
      { label: "Quit", click: () => void quit() },
    ]),
  );
  if (process.platform !== "darwin") tray.on("click", showMain);
}

async function start() {
  await app.whenReady();
  if (app.isPackaged) app.setAsDefaultProtocolClient("claude-ui");
  buildMenu();
  const loader = createMain();
  openLinks(linksIn(process.argv));
  const notes: string[] = [];
  const env = await resolveEnv((m) => notes.push(m));
  // The login shell's config dir is the one a `claude-ui` in a terminal uses too.
  const dir = configDir(env);
  setLogDir(dir);
  mark(`Claude UI ${app.getVersion()} (Electron ${process.versions.electron}, pid ${process.pid}), config dir ${dir}`);
  notes.forEach(mark);
  await loader;
  if (quitting) return;
  keeper = new DaemonKeeper({ dir, env, node, boot: join(res, "daemon", "dist", "desktop-boot.js"), status: setStatus, connected: (d) => void connect(d.port, d.token) });
  setTimeout(() => void checkForUpdate({ node, stopDaemon }, false), 10_000);
  // The smoke test quits through the same code as the tray item, which a test cannot click.
  const quitFile = SMOKE && process.env.CLAUDE_UI_SMOKE_QUIT_FILE;
  if (quitFile) setInterval(() => existsSync(quitFile) && void quit(), 100);
  await keeper.run();
}

if (!app.requestSingleInstanceLock()) app.exit(0);
else {
  app.on("second-instance", (_e, argv) => openLinks(linksIn(argv)));
  app.on("open-url", (e, url) => (e.preventDefault(), void app.whenReady().then(() => openLinks([url]))));
  app.on("activate", showMain);
  app.on("window-all-closed", () => {});
  // Always held back: `quit` ends the app with `app.exit` when the daemon is gone, and a second Cmd+Q must not cut that short.
  app.on("before-quit", (e) => {
    e.preventDefault();
    void quit();
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void quit());
  void start();
}
