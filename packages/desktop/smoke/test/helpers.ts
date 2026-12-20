// Shared by the specs that run on this harness (the smoke spec now, the webview checklist of the desktop app later).
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { basename } from "node:path";
import { join } from "node:path";
import { Key } from "webdriverio";
import { appBinary } from "../wdio.conf.ts";

export const PLATFORM = process.platform;
/** Cmd on macOS, Ctrl elsewhere: the `mod` of the web app's shortcuts. */
export const MOD = PLATFORM === "darwin" ? Key.Command : Key.Ctrl;
/** The Control key itself on every system (`Key.Ctrl` of WebdriverIO means Cmd on macOS): the terminal shortcut is Ctrl+` everywhere. */
export const CONTROL = "\uE009";
export const EVIDENCE = process.env.SMOKE_EVIDENCE || join(import.meta.dirname, "..", "evidence");

/** Selectors of the web app; the same test ids packages/e2e uses. */
export const ID = {
  status: '[data-testid="connection-status"]',
  newSessionTab: '[data-testid="new-session-tab"]',
  send: '[data-testid="send"]',
  palette: '[data-testid="palette"]',
  tab: '[data-testid="tab-strip"] [data-testid="tab"]',
} as const;

export const origin = (): Promise<string> => browser.execute(() => location.origin);
export const hash = (): Promise<string> => browser.execute(() => location.hash);

// The page is driven with scripts, not WebDriver element commands: on macOS the embedded driver answers an element command in about 12 s (a script in
// milliseconds), which would make one step minutes long. A script click is not a user gesture (see README.md "What CI cannot cover").
export const count = (sel: string): Promise<number> => browser.execute((s) => [...document.querySelectorAll(s)].filter((e) => (e as HTMLElement).getClientRects().length > 0).length, sel);
export const shown = async (sel: string): Promise<boolean> => (await count(sel)) > 0;
/** Waits until a visible element matches `sel`. */
export const waitShown = (sel: string, what: string, timeout = 30_000) => until(what, () => shown(sel), (v) => v, timeout);
export const waitGone = (sel: string, what: string, timeout = 30_000) => until(what, () => shown(sel), (v) => !v, timeout);
export const click = (sel: string) => browser.execute((s) => { const e = [...document.querySelectorAll<HTMLElement>(s)].find((x) => x.getClientRects().length > 0); if (!e) throw new Error(`nothing to click: ${s}`); e.click(); }, sel);
/** Puts the caret in the visible element `sel`, so the keys that follow are typed there. */
export const focus = (sel: string) => browser.execute((s) => { const e = [...document.querySelectorAll<HTMLElement>(s)].find((x) => x.getClientRects().length > 0); if (!e) throw new Error(`nothing to focus: ${s}`); e.focus(); }, sel);

/** Polls `read` until `ok` accepts its value; a timeout names `what` and the last value. */
export async function until<T>(what: string, read: () => Promise<T>, ok: (v: T) => boolean, timeout = 30_000): Promise<T> {
  let last: T | undefined;
  const end = Date.now() + timeout;
  for (;;) {
    try {
      last = await read();
      if (ok(last)) return last;
    } catch (e) {
      last = String(e) as unknown as T;
    }
    if (Date.now() > end) throw new Error(`${what}: not within ${timeout} ms (last: ${JSON.stringify(last)})`);
    await browser.pause(250);
  }
}

export async function waitConnected(timeout = 60_000): Promise<void> {
  await until("the connection status is connected", () => browser.execute((sel) => document.querySelector(sel)?.getAttribute("data-status") ?? "absent", ID.status), (s) => s === "connected", timeout);
}

export async function screenshot(name: string): Promise<string> {
  mkdirSync(EVIDENCE, { recursive: true });
  const file = join(EVIDENCE, `${name}-${PLATFORM}.png`);
  await browser.saveScreenshot(file);
  return file;
}

/** A second launch of the app binary with a link: the single-instance plugin forwards it to the running app and the second process exits. */
export function launchWith(link: string): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(appBinary, [link], { stdio: "ignore", env: process.env, windowsHide: true });
    // The second process should hand the link over and exit at once; one that does not is killed.
    const timer = setTimeout(() => child.kill(), 30_000);
    child.once("error", (e) => (clearTimeout(timer), reject(e)));
    child.once("exit", (code) => (clearTimeout(timer), resolve(code)));
  });
}

/**
 * Runs a script in the page; one that times out is run again (twice at most). The webview of a window that is not on screen can drop the answer
 * of a script (macOS WKWebView), and every script of the specs is safe to repeat.
 */
export async function run<A extends unknown[], R>(fn: (...args: A) => R, ...args: A): Promise<R> {
  for (let attempt = 1; ; attempt++) {
    try {
      return (await browser.execute(fn as never, ...(args as unknown as never[]))) as R;
    } catch (e) {
      if (attempt >= 3 || !/timed out|timeout/i.test(String(e))) throw e;
    }
  }
}

const PROMPT = '[role="combobox"][aria-label="First prompt"]';

/**
 * Opens `project` in the page the way `claude-ui open` does (the link `#open-folder=`) and starts a session with the fake Claude CLI;
 * returns the address hash of the session. The first-run tour is marked as offered, as it is for a returning user.
 */
export async function startSession(project: string): Promise<string> {
  await run(() => localStorage.setItem("claude-ui.guide", JSON.stringify({ v: 1, origin: "existing", basics: "offered", session: "offered" })));
  await browser.refresh();
  await waitConnected();
  // The link is handled against the project list: wait until the page has it (the folder is an added project, see run.mjs).
  await until("the project is listed", () => browser.execute((n) => document.body.innerText.includes(n), basename(project)), (v) => v, 30_000);
  // The page handles the link once, against the project list it has by then; if it was not ready the link is sent again.
  for (let attempt = 1; ; attempt++) {
    await run((p) => (location.hash = `#open-folder=${encodeURIComponent(p)}`), project);
    try {
      await waitShown(ID.newSessionTab, "the new-session tab shows after opening the project", attempt < 3 ? 15_000 : 60_000);
      break;
    } catch (e) {
      if (attempt >= 3) throw e;
    }
  }
  await waitShown(PROMPT, "the first prompt box shows");
  await focus(PROMPT);
  await browser.keys([..."Reply with exactly: OK"]);
  await until("the send button is enabled", () => browser.execute((s) => !(document.querySelector(s) as HTMLButtonElement | null)?.disabled, ID.send), (v) => v, 10_000);
  await click(ID.send);
  const sessionHash = await until("the session id in the address", hash, (h) => /^#[A-Za-z0-9_-]{8,}$/.test(h), 60_000);
  await waitShown('[role="combobox"][aria-label="Prompt"]', "the session's prompt box shows");
  return sessionHash;
}
