// Smoke test of the desktop app (journey 13, docs/testing.md): the real app window, a test daemon (run.mjs), no Claude login (a fake Claude CLI).
// Each `it` is one step and bails the run on failure. What a CI runner cannot do is listed in README.md.
import { basename } from "node:path";
import { ID, MOD, PLATFORM, click, count, focus, hash, launchWith, origin, run, screenshot, until, waitConnected, waitGone, waitShown } from "./helpers.ts";

const project = process.env.SMOKE_PROJECT!;
let daemonOrigin = "";
let sessionHash = "";
const PROMPT = '[role="combobox"][aria-label="First prompt"]';

describe("desktop app", () => {
  before(() => browser.setTimeout({ script: 10_000 }));

  // A failed step leaves a screenshot and the visible text of the page next to the passing one (the CI artifact).
  afterEach(async function () {
    console.log(`step "${this.currentTest?.title}": ${this.currentTest?.state} in ${this.currentTest?.duration} ms`);
    if (this.currentTest?.state !== "failed") return;
    await screenshot("failed").catch(() => undefined);
    console.log("page text at the failure:", (await browser.execute(() => document.body.innerText).catch(() => "")).slice(0, 1500));
  });

  it("the window loads the UI of the daemon and connects", async () => {
    await waitConnected();
    daemonOrigin = await origin();
    expect(daemonOrigin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("the page sees the desktop marker", async () => {
    const marker = await browser.execute(() => (window as unknown as { __CLAUDE_UI_DESKTOP__?: { version: string; platform: string } }).__CLAUDE_UI_DESKTOP__);
    expect(marker?.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(marker?.platform).toBe(PLATFORM === "darwin" ? "macos" : PLATFORM === "win32" ? "windows" : "linux");
  });

  it("a project opens (the link of `claude-ui open`) and a session starts", async () => {
    // The first-run tour is marked as offered, as it is for a returning user (packages/e2e/support/flow.ts openApp).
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
    sessionHash = await until("the session id in the address", hash, (h) => /^#[A-Za-z0-9_-]{8,}$/.test(h), 60_000);
    await waitShown('[role="combobox"][aria-label="Prompt"]', "the session's prompt box shows");
    await screenshot("smoke");
  });

  it("Cmd/Ctrl+T reaches the page: a new session tab opens", async () => {
    const before = await count(ID.tab);
    await browser.keys([MOD, "t"]);
    await until("a tab was added", () => count(ID.tab), (n) => n === before + 1);
    await waitShown(ID.newSessionTab, "the new session tab is shown");
  });

  it("Cmd/Ctrl+W reaches the page: the tab closes, the window stays", async () => {
    const before = await count(ID.tab);
    await browser.keys([MOD, "w"]);
    await until("a tab was closed", () => count(ID.tab), (n) => n === before - 1);
    expect(await origin()).toBe(daemonOrigin);
    expect((await browser.getWindowHandles()).length).toBe(1);
  });

  it("Cmd/Ctrl+K reaches the page: the command palette opens", async () => {
    await browser.keys([MOD, "k"]);
    await waitShown(ID.palette, "the command palette opens");
    await browser.keys("Escape");
    await waitGone(ID.palette, "the command palette closes");
  });

  it("an external link does not navigate the app", async () => {
    // The default browser opens outside the app (not observable here); the app window must stay on the daemon's page.
    for (const target of ["_blank", "_self"]) {
      await run((t) => {
        const a = document.createElement("a");
        a.id = "smoke-link";
        a.href = "http://example.invalid/smoke";
        a.target = t;
        document.body.append(a);
        a.click();
      }, target);
      await browser.pause(1_500);
      await run(() => document.getElementById("smoke-link")?.remove());
      expect(await origin()).toBe(daemonOrigin);
      expect((await browser.getWindowHandles()).length).toBe(1);
    }
  });

  it("a link to a page of the daemon with target=_blank opens a popup window", async function () {
    // macOS WKWebView opens a window only for a user gesture, which a script cannot make: this step runs on Windows and Linux.
    if (PLATFORM === "darwin") return this.skip();
    const main = await browser.getWindowHandle();
    await run(() => {
      const a = document.createElement("a");
      a.id = "smoke-popup";
      a.href = `${location.origin}/#popup`;
      a.target = "_blank";
      document.body.append(a);
      a.click();
    });
    const handles = await until("a second window", () => browser.getWindowHandles(), (h) => h.length === 2);
    await browser.switchToWindow(handles.find((h) => h !== main)!);
    await until("the popup shows the daemon", origin, (o) => o === daemonOrigin);
    await browser.closeWindow();
    await browser.switchToWindow(main);
    await run(() => document.getElementById("smoke-popup")?.remove());
    await until("the popup is closed", () => browser.getWindowHandles(), (h) => h.length === 1);
  });

  it("the close button hides the window and the app keeps running; a deep link shows it and opens the session", async function () {
    // Close: the window is hidden, not destroyed (windows.rs CloseRequested); the page and the daemon connection stay.
    await browser.closeWindow().catch(() => undefined);
    await until("the page is still alive (the window is only hidden)", () => browser.execute(() => document.readyState), (s) => s === "complete");
    // A second launch with a link shows the window again and opens the session. macOS delivers a link to the bundle by an open-url event only
    // (not a second launch of the binary): the link forms are unit-tested (deep_link.rs), the macOS bundle is the owner's manual check.
    if (PLATFORM === "darwin") return;
    await run(() => (location.hash = "#"));
    await launchWith(`claude-ui://session/${sessionHash.slice(1)}`);
    await until("the session is open", hash, (h) => h === sessionHash);
    await screenshot("smoke-deeplink");
  });
});
