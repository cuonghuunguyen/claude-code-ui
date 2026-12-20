// Smoke test of the desktop app (journey 13, docs/testing.md): the real app window, a test daemon (run.mjs), no Claude login (a fake Claude CLI).
// Each `it` is one step and bails the run on failure. What a CI runner cannot do is listed in README.md.
import { ID, MOD, PLATFORM, count, hash, launchWith, origin, run, screenshot, startSession, until, waitConnected, waitGone, waitShown } from "./helpers.ts";

const project = process.env.SMOKE_PROJECT!;
let daemonOrigin = "";
let sessionHash = "";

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
    sessionHash = await startSession(project);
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
    // Not run yet: in CI neither a script click nor the driver's click opened a popup on WebView2 or WebKitGTK (no window in the driver's list, no error in
    // the app log), and WKWebView needs a real gesture. Whether a person's click opens it is the owner's manual check (docs/desktop-webviews.md row 12).
    // Set SMOKE_POPUP=1 to run the step.
    if (!process.env.SMOKE_POPUP) return this.skip();
    const main = await browser.getWindowHandle();
    await run(() => {
      const a = document.createElement("a");
      a.id = "smoke-popup";
      a.href = `${location.origin}/#popup`;
      a.target = "_blank";
      a.textContent = "popup";
      a.style.cssText = "position:fixed;top:0;left:0;z-index:99999;background:#fff;padding:8px";
      document.body.append(a);
    });
    // The driver's click is a user gesture, a script click is not.
    await $("#smoke-popup").click();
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
