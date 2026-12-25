// The E2E of journey 13 (docs/testing.md): the packaged app on this system. Build first: node packages/desktop/smoke/build.mjs.
//   attach: a test daemon runs; the app shows its UI, a session starts, keys, links and popups work, Quit leaves that daemon running
//   own:    no daemon runs; the app starts its own (first start: downloads Claude Code); it ends when the app is killed and on Quit
//   update: with a session open, the installed app replaces itself with the next version and serves the web app from the new version
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { addProjects, alive, daemonFile, FAKE_CLI, FEED, freePort, here, processList, reachable, sleep, startTestDaemon, testEnv, until, win } from "./lib.mjs";

const mac = process.platform === "darwin";
const out = join(here, "..", "out", "smoke");
const evidence = process.env.SMOKE_EVIDENCE || join(here, "evidence");
mkdirSync(evidence, { recursive: true });
if (!existsSync(join(out, "latest.json"))) throw new Error("smoke: no test builds; run node packages/desktop/smoke/build.mjs");
// The Windows installer writes to the user's profile and starts the updated app without our environment: it would use the real config dir.
if (win && !process.env.CI) throw new Error("smoke: on Windows this test installs the app and uses your real config dir; run it in CI, or set CI=1 on a test machine");
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "claude-ui-smoke-")));
const next = JSON.parse(readFileSync(join(out, "latest.json"), "utf8")).version;
const step = (name) => console.log(`ok  ${name}`);
const check = (ok, what) => {
  if (!ok) throw new Error(what);
};
/** The test build of this folder that is not of another version left by an earlier build. */
const built = (folder, test) => join(out, folder, readdirSync(join(out, folder)).filter((f) => !f.endsWith(".sig") && test(f)).at(-1));

/** Installs the older test build and returns its binary. */
function install() {
  const file = built("old", (f) => !f.includes(`_${next}_`));
  if (win) {
    execFileSync(file, ["/S"]);
    const programs = join(process.env.LOCALAPPDATA, "Programs");
    const bin = readdirSync(programs).map((d) => join(programs, d, "Claude UI.exe")).find((p) => existsSync(p));
    check(bin, `the installer left no app in ${programs}`);
    return bin;
  }
  const apps = join(dir, "Applications");
  mkdirSync(apps);
  if (mac) {
    execFileSync("tar", ["-xzf", file, "-C", apps]);
    return join(apps, "Claude UI.app", "Contents", "MacOS", "Claude UI");
  }
  const bin = join(apps, "Claude-UI.AppImage");
  cpSync(file, bin);
  chmodSync(bin, 0o755);
  return bin;
}

const children = [];
function start(bin, env, name, args = []) {
  const quitFile = join(dir, `${name}.quit`);
  const child = spawn(bin, [`--user-data-dir=${join(dir, "profile")}`, ...args], { env: { ...env, CLAUDE_UI_SMOKE_QUIT_FILE: quitFile }, stdio: "ignore" });
  children.push(child);
  const ended = () => child.exitCode !== null || child.signalCode !== null;
  return { child, ended, quit: () => (writeFileSync(quitFile, ""), until(`${name}: the app ends after Quit`, ended, 40_000)) };
}
const logFile = (config) => join(config, "claude-ui", "desktop-daemon.log");
const log = (config) => (existsSync(logFile(config)) ? readFileSync(logFile(config), "utf8") : "");
const count = (text, what) => text.split(what).length - 1;
/** Waits until the app has shown the web app `n` times since the log began, and its daemon serves it. */
async function shown(config, n, ms = 10 * 60_000) {
  await until("the app shows the web app", () => count(log(config), "the main window shows the web app") >= n, ms, 500);
  const d = daemonFile(config);
  check(d && (await reachable(d.port)), `the daemon does not serve the web app: ${JSON.stringify(d)}`);
  return d;
}

/** Sends a first prompt in the project and returns the hash of the new session. */
async function startSession(page, project) {
  page.setDefaultTimeout(30_000);
  await page.evaluate(() => localStorage.setItem("claude-ui.guide", JSON.stringify({ v: 1, origin: "existing", basics: "offered", session: "offered" })));
  await page.reload();
  await page.locator('[data-testid="connection-status"][data-status="connected"]').first().waitFor({ state: "attached" });
  await page.getByText(basename(project)).first().waitFor();
  await page.evaluate((p) => void (location.hash = `#open-folder=${encodeURIComponent(p)}`), project);
  await page.getByRole("combobox", { name: "First prompt" }).click();
  await page.keyboard.type("Reply with exactly: OK");
  await page.getByTestId("send").click();
  await page.getByRole("combobox", { name: "Prompt", exact: true }).waitFor({ timeout: 60_000 });
  const session = new URL(page.url()).hash;
  check(/^#[A-Za-z0-9_-]{8,}$/.test(session), `no session in the address: ${session}`);
  return session;
}

async function attach(bin) {
  const projects = join(dir, "projects");
  const project = join(projects, "smoke-project");
  mkdirSync(project, { recursive: true });
  const daemon = await startTestDaemon(join(dir, "attach"), projects, [project]);
  const config = daemon.env.XDG_CONFIG_HOME;
  try {
    const env = { ...process.env, ...(win ? {} : { SHELL: "/bin/sh" }), XDG_CONFIG_HOME: config };
    const port = await freePort();
    const app = start(bin, env, "attach", [`--remote-debugging-port=${port}`]);
    await shown(config, 1, 90_000);
    check(daemonFile(config).pid === daemon.pid, "the app did not attach to the running daemon");
    step("the app attaches to the running daemon");
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const context = browser.contexts()[0];
    const page = context.pages()[0];
    page.setDefaultTimeout(30_000);
    const origin = `http://127.0.0.1:${daemon.port}`;
    try {
      const marker = await page.evaluate(() => window.__CLAUDE_UI_DESKTOP__);
      check(/^\d+\.\d+\.\d+$/.test(marker?.version) && marker.platform === (mac ? "macos" : win ? "windows" : "linux"), `marker: ${JSON.stringify(marker)}`);
      check(await page.evaluate(() => typeof require === "undefined" && typeof process === "undefined"), "the page has Node.js");
      const session = await startSession(page, project);
      step("a session starts");

      const tabs = page.getByTestId("tab-strip").getByTestId("tab");
      const before = await tabs.count();
      const mod = mac ? "Meta" : "Control";
      await page.keyboard.press(`${mod}+t`);
      await until("Cmd/Ctrl+T opens a tab", async () => (await tabs.count()) === before + 1);
      await page.keyboard.press(`${mod}+w`);
      await until("Cmd/Ctrl+W closes it", async () => (await tabs.count()) === before);
      await page.keyboard.press(`${mod}+k`);
      await page.getByTestId("palette").waitFor();
      await page.keyboard.press("Escape");
      await page.getByTestId("palette").waitFor({ state: "hidden" });
      step("the page gets the tab keys");

      const link = (href, target) =>
        page.evaluate(([h, t]) => {
          document.getElementById("smoke-link")?.remove();
          const a = Object.assign(document.createElement("a"), { id: "smoke-link", href: h, target: t, textContent: "link" });
          a.style.cssText = "position:fixed;top:0;left:0;z-index:99999;padding:8px;background:#fff";
          document.body.append(a);
        }, [href, target]);
      // A raw click: `page.click` waits for the navigation the app refuses.
      const click = () => page.mouse.click(12, 12);
      for (const target of ["_blank", "_self"]) {
        await link("http://example.invalid/smoke", target);
        await click();
        await sleep(1000);
        check(new URL(page.url()).origin === origin && context.pages().length === 1, `an external link (${target}) opened in the app`);
      }
      await link(`${origin}/popup`, "_blank");
      const [popup] = await Promise.all([context.waitForEvent("page"), click()]);
      await until("the popup shows the daemon", () => popup.url().startsWith(origin));
      await popup.close();
      await page.evaluate(() => document.getElementById("smoke-link").remove());
      step("external links stay out of the app, a daemon link opens a popup");

      await page.keyboard.press(`${mod}+t`);
      await until("another tab is active", () => new URL(page.url()).hash !== session);
      const second = start(bin, env, "second", [`claude-ui://session/${session.slice(1)}`]);
      await until("the link of a second launch opens the session", () => new URL(page.url()).hash === session);
      await until("the second launch ends", second.ended);
      step("a second launch hands its link to the running app");
    } finally {
      await page.screenshot({ path: join(evidence, `attach-${process.platform}.png`) }).catch(() => {});
    }
    await browser.close();
    await app.quit();
    await sleep(1000);
    check(alive(daemon.pid) && (await reachable(daemon.port)), "Quit stopped a daemon the app did not start");
    step("Quit leaves the attached daemon running");
  } finally {
    writeFileSync(join(evidence, "attach-app.log"), log(config));
    writeFileSync(join(evidence, "attach-daemon.log"), daemon.log());
    await daemon.stop();
  }
}

/** The updated app on Windows starts without our environment, so all its runs use the runner's own config dir. */
function ownEnv() {
  const env = testEnv(join(dir, "own"));
  if (!win) return { ...env, SHELL: "/bin/sh", XDG_CACHE_HOME: join(dir, "cache") };
  delete env.XDG_CONFIG_HOME;
  return env;
}

async function ownAndUpdate(bin) {
  const env = ownEnv();
  const config = win ? process.env.APPDATA : env.XDG_CONFIG_HOME;
  const runtimes = join(win ? join(process.env.LOCALAPPDATA, "claude-ui", "cache") : join(env.XDG_CACHE_HOME, "claude-ui"), "desktop");
  const left = () => processList().filter((p) => p.pid !== process.pid && p.cmd.includes(runtimes));
  const project = join(dir, "projects", "update-project");
  mkdirSync(project, { recursive: true });
  addProjects(config, [project]);
  Object.assign(env, FAKE_CLI, { CLAUDE_UI_ROOTS: join(dir, "projects") });
  let server;
  try {
    let app = start(bin, env, "first");
    let d = await shown(config, 1);
    step("the app starts its own daemon (first start: Claude Code downloaded)");
    app.child.kill("SIGKILL");
    await until("the daemon of a killed app ends", () => !alive(d.pid) && left().length === 0, 20_000, 500);
    step("the daemon ends when the app is killed");

    app = start(bin, env, "quit");
    d = await shown(config, 2);
    check(count(log(config), "phase=download") === 1, "the second start downloaded again");
    await app.quit();
    check(!alive(d.pid), "the app ended before its daemon");
    await until("no process of the runtime is left", () => left().length === 0, 10_000, 500);
    step("Quit ends the app's daemon and every process of its runtime");

    // The CLI of this session and its holder run on the bundled Node.js, which the update replaces. The manifest waits for the session.
    let inSession;
    const session = new Promise((r) => (inSession = r));
    server = createServer(async (req, res) => {
      await session;
      const name = basename(new URL(req.url, FEED).pathname);
      const file = name === "latest.json" ? join(out, name) : join(out, "new", name);
      if (existsSync(file)) createReadStream(file).pipe(res);
      else res.writeHead(404).end();
    }).listen(Number(new URL(FEED).port), "127.0.0.1");
    const port = await freePort();
    app = start(bin, env, "update", [`--remote-debugging-port=${port}`]);
    d = await shown(config, 3);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    await startSession(browser.contexts()[0].pages()[0], project);
    await browser.close();
    inSession();
    await until("the old app installs the update and ends", app.ended, 3 * 60_000);
    check(!alive(d.pid), "the daemon of the old version outlives the update");
    await until(`the app starts as ${next}`, () => log(config).includes(`Claude UI ${next} (`), 3 * 60_000, 500);
    const updated = await shown(config, 4);
    check(updated.version === next, `the daemon after the update is ${updated.version}, not ${next}`);
    const html = await (await fetch(`http://127.0.0.1:${updated.port}/`)).text();
    check(/<!doctype html>/i.test(html), `no web app after the update: ${html.slice(0, 100)}`);
    step(`the app updates itself to ${next} and serves its web app`);
    // Ends the updated app the way a crash does; its pid is in its log.
    const pid = Number(new RegExp(`Claude UI ${next.replaceAll(".", "\\.")} \\([^)]*pid (\\d+)`).exec(log(config))?.[1]);
    check(pid && alive(pid), "the updated app is not running");
    process.kill(pid, "SIGKILL");
    await until("the updated app's daemon ends", () => !alive(updated.pid) && left().length === 0, 30_000, 500);
    step("the updated app's daemon ends with it");
  } finally {
    server?.close();
    writeFileSync(join(evidence, "own-app.log"), log(config));
  }
}

let failed = false;
try {
  const bin = install();
  await attach(bin);
  await ownAndUpdate(bin);
} catch (e) {
  failed = true;
  console.error(`\nsmoke FAILED: ${e.stack}`);
} finally {
  for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill("SIGKILL");
  await sleep(2000);
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  } catch (e) {
    console.error(`smoke: could not remove ${dir}: ${e.message}`);
  }
}
console.log(failed ? "smoke: FAILED" : "smoke: passed");
process.exit(failed ? 1 : 0);
