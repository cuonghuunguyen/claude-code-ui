// The main window (the loader page, then the web app of the daemon) and the popups the web app opens with `window.open` (ADR 0018).
import { app, BrowserWindow, dialog, screen, session, shell, type BrowserWindowConstructorOptions, type Rectangle, type WebContents } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pairingUrl } from "../../daemon/src/token.ts";
import { classify } from "./links.ts";
import { mark } from "./log.ts";

let main: BrowserWindow | undefined;
let origin: string | undefined;
let quitting = false;
/** Links that arrived before the web app was there. */
let pending: string[] = [];

const webPreferences = () => ({ preload: join(import.meta.dirname, "preload.cjs"), additionalArguments: [`--claude-ui-version=${app.getVersion()}`], sandbox: true, contextIsolation: true, nodeIntegration: false });
const icon = process.platform === "linux" ? { icon: join(import.meta.dirname, "../assets/icon.png") } : {};

const stateFile = () => join(app.getPath("userData"), "window.json");
type State = Rectangle & { maximized?: boolean };
/** The saved geometry when it is still on a screen. */
function savedState(): State | undefined {
  try {
    const s = JSON.parse(readFileSync(stateFile(), "utf8")) as State;
    if (![s.x, s.y, s.width, s.height].every(Number.isInteger)) return undefined;
    const a = screen.getDisplayMatching(s).workArea;
    return s.x < a.x + a.width - 50 && s.x + s.width > a.x + 50 && s.y >= a.y - 10 && s.y < a.y + a.height - 50 ? s : undefined;
  } catch {
    return undefined;
  }
}
function saveState(w: BrowserWindow) {
  try {
    writeFileSync(stateFile(), JSON.stringify({ ...w.getNormalBounds(), maximized: w.isMaximized() }));
  } catch {
    // The next start uses the default size.
  }
}

/** Only the web app itself (not a frame of another origin in it) gets the permissions it uses. */
const ALLOWED = new Set(["notifications", "clipboard-read", "clipboard-sanitized-write", "fullscreen", "media"]);
function restrictPermissions() {
  const ok = (url: string | undefined, permission: string) => !!url && classify(url, origin) === "daemon" && ALLOWED.has(permission);
  session.defaultSession.setPermissionRequestHandler((_c, permission, done, d) => done(ok(d.requestingUrl, permission)));
  session.defaultSession.setPermissionCheckHandler((_c, permission, requesting) => ok(requesting, permission));
}

function openExternal(url: string) {
  void shell.openExternal(url).catch((e: Error) => mark(`could not open a link in the browser: ${e.message}`));
}

/** The link policy of a window: the web app stays, other web and mail links go to the default browser, the rest is refused. */
function guard(contents: WebContents, popup?: BrowserWindow) {
  const navigate = (e: Electron.Event<{ url: string }>) => {
    const target = classify(e.url, origin);
    if (target === "daemon" || target === "blank") return;
    e.preventDefault();
    if (target !== "external") return;
    openExternal(e.url);
    // A blank popup sent to an external page (OAuth sign-in) was only a carrier.
    if (popup && ["", "about:blank"].includes(contents.getURL())) popup.close();
  };
  contents.on("will-navigate", navigate);
  contents.on("will-redirect", (e) => e.isMainFrame && navigate(e));
  contents.on("will-attach-webview", (e) => e.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    const target = url === "" ? "blank" : classify(url, origin);
    if (target === "external") openExternal(url);
    if (target !== "daemon" && target !== "blank") return { action: "deny" };
    const options: BrowserWindowConstructorOptions = { title: "Claude UI", show: target === "daemon", autoHideMenuBar: true, webPreferences: webPreferences(), ...icon };
    return { action: "allow", overrideBrowserWindowOptions: options };
  });
  contents.on("did-create-window", (w) => {
    guard(w.webContents, w);
    // A popup that opened blank shows when its page is the web app's.
    w.webContents.on("did-navigate", (_e, url) => classify(url, origin) === "daemon" && w.show());
  });
}

export function createMain() {
  restrictPermissions();
  const state = savedState();
  const w = new BrowserWindow({ width: 1280, height: 820, ...(state && { x: state.x, y: state.y, width: state.width, height: state.height }), minWidth: 480, minHeight: 360, title: "Claude UI", autoHideMenuBar: true, webPreferences: webPreferences(), ...icon });
  if (state?.maximized) w.maximize();
  main = w;
  guard(w.webContents);
  // The close button hides the window; the app stays in the tray.
  w.on("close", (e) => {
    saveState(w);
    if (quitting) return;
    e.preventDefault();
    w.hide();
  });
  w.webContents.on("render-process-gone", (_e, d) => {
    mark(`the page process ended (${d.reason}, exit code ${d.exitCode})`);
    if (!quitting && d.reason !== "clean-exit") w.webContents.reload();
  });
  w.webContents.on("did-fail-load", (_e, code, text, _url, isMain) => {
    if (!isMain || code === -3 || !origin || quitting) return;
    mark(`the page did not load (${text}); trying again`);
    setTimeout(() => !w.isDestroyed() && w.webContents.reload(), 1000);
  });
  return w.loadFile(join(import.meta.dirname, "../ui/index.html")).catch(() => {});
}

export function showMain() {
  if (!main) return;
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}

/** A message on the main window. Never without a window: on macOS that would block the whole app, Quit included, until it is answered. */
export async function message(options: Electron.MessageBoxOptions): Promise<number> {
  if (!main) return options.cancelId ?? 0;
  showMain();
  return (await dialog.showMessageBox(main, options)).response;
}

/** Quit: the windows go first so the app feels closed. */
export function hideAll() {
  quitting = true;
  if (main) saveState(main);
  for (const w of BrowserWindow.getAllWindows()) w.hide();
}

/** The loader's text; ignored once the web app is shown. */
export function setStatus(text: string, error = false) {
  if (!origin) void main?.webContents.executeJavaScript(`window.setStatus?.(${JSON.stringify(text)}, ${error})`).catch(() => {});
}

/** Shows the web app of a daemon. The same origin again (a restarted daemon): the page reconnects by itself. */
export async function connect(port: number, token: string) {
  const next = `http://127.0.0.1:${port}`;
  if (origin === next || !main) return;
  origin = next;
  const { webContents } = main;
  await webContents.loadURL(pairingUrl(next, token)).catch((e: Error) => mark(`the page did not load: ${e.message}`));
  mark("the main window shows the web app");
  // The page takes the token out of the hash when it has read it: a link before that would replace the token.
  for (const end = Date.now() + 10_000; webContents.getURL().includes("#token=") && Date.now() < end; ) await new Promise((r) => setTimeout(r, 100));
  for (const fragment of pending.splice(0)) applyFragment(fragment);
}

/** Sets the hash of the web app, which opens `#<session id>`, `#open-folder=` and `#open-file=`. */
export function applyFragment(fragment: string) {
  if (!main || !origin || main.webContents.isLoading() || main.webContents.getURL().includes("#token=")) pending.push(fragment);
  else void main.webContents.executeJavaScript(`location.hash = ${JSON.stringify(fragment)}`).catch(() => {});
}
