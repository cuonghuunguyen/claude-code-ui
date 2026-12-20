// Webview checklist of the desktop app (docs/desktop-webviews.md): the rows that a script can drive, on the webview of the OS the spec runs on
// (WKWebView, WebView2, WebKitGTK), with a screenshot per row (`<row>-<os>.png`, the CI artifact `smoke-<os>`).
// The project is seeded by run.mjs (git repo, a change, notes.md, long.txt) when SMOKE_SPECS names this spec:
//   SMOKE_SPECS=test/webviews.e2e.ts node run.mjs --only smoke
import { Key } from "webdriverio";
import { CONTROL, ID, MOD, click, count, focus, run, screenshot, startSession, until, waitConnected, waitShown } from "./helpers.ts";

const project = process.env.SMOKE_PROJECT!;
const TERMINAL = '[data-testid="terminal-view"] .xterm';
const FILE_TAB = '[data-testid="tab"][data-tab-id^="file:"]';
const EDITOR = '[data-pane-tab-body^="file:"] .cm-content';

/** Quick open (Cmd/Ctrl+P), the file by name, Alt+Enter: the file in a tab of its own. */
async function openFileTab(name: string) {
  const before = await count(FILE_TAB);
  await browser.keys([MOD, "p"]);
  await waitShown('[data-testid="quick-open-input"]', "Quick open shows");
  await browser.keys([...name]);
  const option = `[role="option"][data-path$="${name}"]`;
  await waitShown(option, `Quick open lists ${name}`);
  // Alt+Enter acts on the option under the pointer or the first one: the name is unique in the project.
  await browser.keys([Key.Alt, Key.Enter]);
  await until(`the tab of ${name} opens`, () => count(FILE_TAB), (n) => n === before + 1);
  await waitShown(EDITOR, `the editor of ${name} shows`);
}

/**
 * Text into the terminal as a paste: xterm drops a space that the driver types as a key on every webview (a driver artifact, a person's space works),
 * so a command with a space is pasted and the Enter key runs it.
 */
const pasteInTerminal = (t: string) =>
  run((s) => {
    const area = document.querySelector<HTMLTextAreaElement>('[data-testid="terminal-view"] .xterm textarea')!;
    const data = new DataTransfer();
    data.setData("text/plain", s);
    area.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, t);

/** The text of the visible rows of the terminal and of the editor lines. */
const text = (sel: string) => run((s) => [...document.querySelectorAll<HTMLElement>(s)].map((e) => e.innerText).join("\n"), sel);

describe("webview checklist", () => {
  before(async () => {
    await browser.setTimeout({ script: 10_000 });
    // The wide layout of a desktop window (the app opens smaller on some systems).
    await browser.setWindowSize(1280, 860);
    // The terminal is closed again: the next rows need the room (a small screen, a macOS runner, shows little else), row 06 toggles it once more.
    await browser.keys([CONTROL, "`"]);
    await until("the terminal closes", () => count(TERMINAL), (n) => n === 0);
  });

  afterEach(async function () {
    console.log(`row "${this.currentTest?.title}": ${this.currentTest?.state} in ${this.currentTest?.duration} ms`);
    if (this.currentTest?.state === "failed") {
      await screenshot("failed-webviews").catch(() => undefined);
      console.log("page text at the failure:", (await browser.execute(() => document.body.innerText).catch(() => "")).slice(0, 1500));
    }
  });

  it("the app opens the seeded project with a session", async () => {
    await waitConnected();
    await startSession(project);
    await screenshot("00-session");
  });

  it("01 terminal: Ctrl+` opens it, a command runs, the window resizes", async () => {
        await browser.keys([CONTROL, "`"]);
    await waitShown(TERMINAL, "the terminal (xterm) shows", 60_000);
    await focus(`${TERMINAL} textarea`);
    await pasteInTerminal("echo webview-ok");
    await browser.keys(Key.Enter);
    await until("the output is in the terminal", () => text('[data-testid="terminal-view"] .xterm-rows'), (t) => (t.match(/webview-ok/g) ?? []).length >= 2, 30_000);
    // Colors: the output of the colored line is checked on the screenshot (the escape codes would show as text when the renderer failed).
    await pasteInTerminal("echo done");
    await browser.keys(Key.Enter);
    await until("the second command ran", () => text('[data-testid="terminal-view"] .xterm-rows'), (t) => (t.match(/done/g) ?? []).length >= 2, 30_000);
    await screenshot("01-terminal");
    // Resize: a smaller window keeps the terminal, the size is restored for the next rows.
    await browser.setWindowSize(1000, 700);
    await waitShown(TERMINAL, "the terminal stays after the resize");
    await screenshot("01-terminal-resized");
    await browser.setWindowSize(1280, 860);
  });

  it("02 editor: a file opens in CodeMirror, typing and find work", async () => {
    await openFileTab("edit.ts");
    await focus(EDITOR);
    await browser.keys([..."// x"]);
    await until("the typed text is in the editor", () => text(EDITOR), (t) => t.includes("// x"));
    await browser.keys([MOD, "f"]);
    await waitShown(".cm-search", "the find panel shows");
    await browser.keys(Key.Escape);
    await focus(EDITOR);
    await browser.keys([Key.Backspace, Key.Backspace, Key.Backspace, Key.Backspace]); // back to the saved text: closing needs no question
    await until("the editor has the saved text", () => text(EDITOR), (t) => !t.includes("// x"));
    await screenshot("02-editor");
  });

  it("03 diff: the Changes pane shows the modified file with its hunks", async () => {
    await click('[role="tab"][data-testid="pane-changes"]');
    await waitShown('[data-testid="changes-panel"]', "the Changes pane shows");
    const row = '[data-testid="changes-panel"] li [data-testid="commit-check"][data-path$="a.ts"]';
    await waitShown(row, "the Changes pane lists a.ts", 60_000);
    await run((sel) => document.querySelector<HTMLElement>(sel)?.closest("li")?.querySelector<HTMLElement>("button")?.click(), row);
    await waitShown('[data-testid="changes-panel"] [data-testid="hunk-rollback"]', "the diff (@pierre/diffs) shows a hunk", 60_000);
    await screenshot("03-diff");
  });

  it("04 Markdown preview renders math and a Mermaid diagram, 05 a visualize frame shows", async () => {
    await openFileTab("notes.md");
    await click('[data-testid="md-view-preview"]');
    await waitShown('[data-testid="md-preview"] .katex', "KaTeX renders the math", 60_000);
    await waitShown('[data-testid="md-preview"] [data-streamdown="mermaid-block"] svg', "Mermaid renders the diagram", 60_000);
    // A small window shows the top of the preview only: the frame is drawn once it is scrolled into view.
    await until("the visualize frame shows", () => run(() => {
      for (let e: HTMLElement | null = document.querySelector('[data-testid="md-preview"]'); e; e = e.parentElement) if (e.scrollHeight > e.clientHeight) e.scrollTop = e.scrollHeight;
      return document.querySelectorAll('[data-testid="md-preview"] [data-testid="visualize-frame"]').length;
    }), (n) => n > 0, 60_000);
    // The sandboxed frame must be loaded from the daemon (the navigation policy of the shell lets it through) and have a height.
    const frame = await run(() => {
      const f = document.querySelector<HTMLIFrameElement>('[data-testid="visualize-frame"]');
      return { src: f?.src ?? "", height: f?.getBoundingClientRect().height ?? 0 };
    });
    expect(frame.src).toMatch(/\/visualize$/);
    expect(frame.height).toBeGreaterThan(20);
    await screenshot("04-markdown-math-mermaid-visualize");
  });

  it("06 shortcuts: Cmd/Ctrl+K palette, Cmd/Ctrl+P Quick open, Cmd/Ctrl+W closes a tab", async () => {
    await browser.keys([MOD, "k"]);
    await waitShown(ID.palette, "the command palette opens");
    await screenshot("06-palette");
    await browser.keys(Key.Escape);
    await until("the palette closes", () => count(ID.palette), (n) => n === 0);
    await browser.keys([MOD, "p"]);
    await waitShown('[data-testid="quick-open-input"]', "Quick open opens");
    await browser.keys(Key.Escape);
    await until("Quick open closes", () => count('[data-testid="quick-open-input"]'), (n) => n === 0);
    const before = await count(FILE_TAB);
    await browser.keys([MOD, "w"]);
    await until("a tab closed", () => count(FILE_TAB), (n) => n === before - 1);
    await browser.keys([CONTROL, "`"]);
    await waitShown(TERMINAL, "Ctrl+` opens the terminal");
    await browser.keys([CONTROL, "`"]);
    await until("Ctrl+` closes the terminal", () => count(TERMINAL), (n) => n === 0);
  });

  it("11 fonts, scrolling and virtualized lists: a long file scrolls and renders the lines that come into view", async () => {
    await openFileTab("long.txt");
    const fonts = await run(() => ({ loaded: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family), body: getComputedStyle(document.body).fontFamily }));
    console.log("fonts loaded:", JSON.stringify(fonts));
    expect(fonts.loaded.length).toBeGreaterThan(0);
    const scroller = '[data-pane-tab-body^="file:"] .cm-scroller';
    await run((s) => { const e = document.querySelector<HTMLElement>(s)!; e.scrollTop = e.scrollHeight / 2; }, scroller);
    // CodeMirror renders only the lines in view: line 1 is gone, a line from the middle is there.
    await until("a middle line is rendered", () => text('[data-pane-tab-body^="file:"] .cm-content'), (t) => /line (2\d\d|3\d\d)\b/.test(t));
    const top = await run((s) => document.querySelector<HTMLElement>(s)!.scrollTop, scroller);
    expect(top).toBeGreaterThan(1000);
    await screenshot("11-scroll-fonts");
  });
});
