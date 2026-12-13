// @module-tag user-visible
// Ported from packages/web/src/visualize-block.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, constant, createRoot, h, settle, type Element as El } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MessageResponse from "./message-response.svelte";
import VisualizeBlock from "./visualize-block.svelte";
import VisualizeFence from "./visualize-fence.svelte";
import { ANSWER_MAX } from "./index.ts";
import { CwdContext, VisualizeAnswerContext, VisualizeContext, VisualizeReadContext } from "@/lib/context.ts";

// jsdom has no IntersectionObserver: every block is "near".
beforeEach(() => {
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = class {
    constructor(private cb: (e: { target: Element; isIntersecting: boolean }[]) => void) {}
    observe(target: Element) {
      this.cb([{ target, isIntersecting: true }]);
    }
    unobserve() {}
    disconnect() {}
  };
});
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => (act(() => root?.unmount()), (document.body.innerHTML = "")));
async function mount(node: El) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root!.render(node); await settle();
  return el;
}
const frameOf = (el: Element) => el.querySelector<HTMLIFrameElement>('[data-testid="visualize-frame"]')!;
/** A message from `source` to the window, as the frame would post it. */
const from = (source: unknown, data: unknown) => act(async () => void window.dispatchEvent(new MessageEvent("message", { source: source as Window, data })));

it("an incomplete fence is a placeholder: no frame, no highlighted code", async () => {
  const el = await mount(h(VisualizeFence, { code: "<p>x</p>", isIncomplete: true, language: "visualize" }));
  expect(el.querySelector("iframe")).toBeNull();
  expect(el.querySelector('[data-testid="visualize-pending"]')).not.toBeNull();
  expect(el.textContent).not.toContain("<p>x</p>");
});

it("a fence holding only an .html path draws the file's content read through the context", async () => {
  const read = vi.fn(async () => "<p>from file</p>");
  const el = await mount(
    h(WithContext, {
      setup: () => (CwdContext.set(constant("/home/u/proj")), VisualizeReadContext.set(read)),
      child: h(VisualizeFence, { code: "/tmp/s/visualize/chart.html\n", isIncomplete: false, language: "visualize" }),
    }),
  );
  // The session cwd goes along: it picks the side holding the uploads folder (WSL with SSH or Docker also running).
  expect(read).toHaveBeenCalledWith("/tmp/s/visualize/chart.html", "/home/u/proj");
  const f = frameOf(el);
  const post = vi.fn();
  Object.defineProperty(f, "contentWindow", { value: { postMessage: post } });
  await from(f.contentWindow, { v: 1, type: "ready" });
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "render", html: "<p>from file</p>" }), "*");
});

it("a file visualization keeps its frame when the session or the connection updates: no new read, no reload", { tags: ["regression"] }, async () => {
  // The app's reader reads the connection's state (client, sides) and the folder comes from the session object; both change on every session event.
  let session = $state({ cwd: "/home/u/proj", state: "idle" });
  let sides = $state.raw<Record<string, string>>({});
  const read = vi.fn(async (_path: string, cwd: string) => (void Object.hasOwn(sides, cwd), "<p>from file</p>"));
  const el = await mount(
    h(WithContext, {
      setup: () => (CwdContext.set({ get current() { return session.cwd; } }), VisualizeReadContext.set(read)),
      child: h(VisualizeFence, { code: "/tmp/s/visualize/chart.html\n", isIncomplete: false, language: "visualize" }),
    }),
  );
  const frame = frameOf(el);
  await act(() => ((session = { cwd: "/home/u/proj", state: "running" }), (sides = {})));
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
  expect(frameOf(el)).toBe(frame);
});

it("an unreadable visualization file shows the path and error, no frame", async () => {
  const el = await mount(
    h(WithContext, { setup: () => VisualizeReadContext.set(async () => Promise.reject(new Error("not_found"))), child: h(VisualizeFence, { code: "C:\\s\\v.html", isIncomplete: false, language: "visualize" }) }),
  );
  expect(el.querySelector("iframe")).toBeNull();
  expect(el.querySelector('[data-testid="visualize-error"]')?.textContent).toContain("not_found");
});

it("a complete fence is a frame of /visualize with exactly allow-scripts", async () => {
  const el = await mount(h(VisualizeFence, { code: "<p>x</p>", isIncomplete: false, language: "visualize" }));
  const f = frameOf(el);
  expect(f.getAttribute("sandbox")).toBe("allow-scripts");
  expect(f.getAttribute("src")).toBe("/visualize");
  expect(f.getAttribute("referrerpolicy")).toBe("no-referrer");
});

it("only the frame's own messages count: ready posts the code, height is clamped, junk is ignored", async () => {
  const el = await mount(h(VisualizeBlock, { code: "<p>hi</p>" }));
  const f = frameOf(el);
  const post = vi.fn();
  Object.defineProperty(f, "contentWindow", { value: { postMessage: post } });
  await from({}, { v: 1, type: "ready" }); // another window
  expect(post).not.toHaveBeenCalled();
  await from(f.contentWindow, { v: 2, type: "ready" }); // wrong version
  expect(post).not.toHaveBeenCalled();
  await from(f.contentWindow, { v: 1, type: "ready" });
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ v: 1, type: "render", html: "<p>hi</p>" }), "*");
  await from(f.contentWindow, { v: 1, type: "height", height: 5000 });
  expect(frameOf(el).style.height).toBe("800px");
  await from(f.contentWindow, { v: 1, type: "height", height: "x" });
  await from(f.contentWindow, { v: 1, type: "height", height: Infinity });
  expect(frameOf(el).style.height).toBe("800px");
  await from(f.contentWindow, { v: 1, type: "height", height: 120 });
  expect(frameOf(el).style.height).toBe("120px");
});

it("a theme change re-sends the colours with the scheme to the frame", async () => {
  document.documentElement.classList.remove("dark");
  const el = await mount(h(VisualizeBlock, { code: "<p>hi</p>" }));
  const f = frameOf(el);
  const post = vi.fn();
  Object.defineProperty(f, "contentWindow", { value: { postMessage: post } });
  await act(async () => {
    document.documentElement.classList.add("dark");
    await new Promise((r) => setTimeout(r, 0)); // MutationObserver
  });
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ v: 1, type: "theme", vars: expect.objectContaining({ "--scheme": "dark" }) }), "*");
  document.documentElement.classList.remove("dark");
});

it("the frame gets the theme tokens and --chart-1..8 from the colour theme's syntax and status colours", async () => {
  const root = document.documentElement.style;
  root.setProperty("--card", "#123456");
  root.setProperty("--syntax-function", "#0000aa");
  root.setProperty("--info", "#00aaaa");
  const el = await mount(h(VisualizeBlock, { code: "<p>hi</p>" }));
  const f = frameOf(el);
  const post = vi.fn();
  Object.defineProperty(f, "contentWindow", { value: { postMessage: post } });
  await from(f.contentWindow, { v: 1, type: "ready" });
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "render", vars: expect.objectContaining({ "--card": "#123456", "--chart-1": "#0000aa", "--chart-8": "#00aaaa" }) }), "*");
  for (const n of ["--card", "--syntax-function", "--info"]) root.removeProperty(n);
});

it("Show code swaps the frame for the source and back", async () => {
  const el = await mount(h(VisualizeBlock, { code: "<p>src</p>" }));
  const btn = () => el.querySelector<HTMLElement>('[data-testid="visualize-show-code"]')!;
  btn().click(); await settle();
  expect(el.querySelector("iframe")).toBeNull();
  expect(el.textContent).toContain("<p>src</p>");
  expect(btn().getAttribute("aria-pressed")).toBe("true");
  btn().click(); await settle();
  expect(frameOf(el)).not.toBeNull();
});

it("Expand opens a fullscreen frame that gets the code; Escape closes it; Download saves a standalone page with the theme tokens", async () => {
  document.documentElement.style.setProperty("--card", "#123456");
  const el = await mount(h(VisualizeBlock, { code: "<p>big</p>", name: "chart.html" }));
  el.querySelector<HTMLElement>('[data-testid="visualize-expand"]')!.click(); await settle();
  const big = document.querySelector<HTMLIFrameElement>('[data-testid="visualize-frame-expanded"]')!;
  expect(big.getAttribute("sandbox")).toBe("allow-scripts");
  const post = vi.fn();
  Object.defineProperty(big, "contentWindow", { value: { postMessage: post } });
  await from(big.contentWindow, { v: 1, type: "ready" });
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "render", html: "<p>big</p>" }), "*");
  await from(big.contentWindow, { v: 1, type: "height", height: 300 }); // the expanded frame never sizes the inline block
  expect(frameOf(el).style.height).toBe("48px");

  const saved: Blob[] = [];
  const url = vi.spyOn(URL, "createObjectURL").mockImplementation((b) => (saved.push(b as Blob), "blob:x"));
  let name = "";
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    name = this.download;
  });
  document.querySelector<HTMLElement>('[data-testid="visualize-fullscreen"] [data-testid="visualize-download"]')!.click(); await settle();
  await vi.waitFor(() => expect(saved).toHaveLength(1)); // the kit is a lazy import
  expect(name).toBe("chart.html");
  const page = await saved[0]!.text();
  expect(page).toMatch(/^<!doctype html>/);
  expect(page).toContain("--card:#123456;");
  expect(page).toContain("<p>big</p>");
  // GH-1146: the component kit travels with the page, so v-* markup stays styled and charts draw.
  expect(page).toContain('customElements.get(n))customElements.define(n,c)');
  expect(page).toContain('"v-bars"');
  expect(page).toContain("v-card");
  url.mockRestore();
  click.mockRestore();
  document.documentElement.style.removeProperty("--card");

  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); await settle();
  expect(document.querySelector('[data-testid="visualize-fullscreen"]')).toBeNull();
});

it("MessageResponse: the setting on draws the frame, off shows the fence as code", async () => {
  const md = "```visualize\n<p>chart</p>\n```";
  const on = await mount(
    h(WithContext, { setup: () => VisualizeContext.set(constant(true)), child: h(MessageResponse, { mode: "static", children: md }) }),
  );
  expect(frameOf(on)).not.toBeNull();
  root?.unmount(); await settle();
  const off = await mount(h(MessageResponse, { mode: "static", children: md }));
  expect(off.querySelector("iframe")).toBeNull();
  expect(off.textContent).toContain("chart");
});

it("in a question card the frame's answer message fills the answer; too long or not a string is ignored; elsewhere nothing", async () => {
  const fill = vi.fn();
  const el = await mount(
    h(WithContext, { setup: () => VisualizeAnswerContext.set(fill), child: h(VisualizeBlock, { code: "<p>q</p>" }) }),
  );
  const f = frameOf(el);
  Object.defineProperty(f, "contentWindow", { value: { postMessage: vi.fn() } });
  await from({}, { v: 1, type: "answer", text: "spoof" }); // another window
  await from(f.contentWindow, { v: 1, type: "answer", text: 3 });
  await from(f.contentWindow, { v: 1, type: "answer", text: "x".repeat(ANSWER_MAX + 1) });
  expect(fill).not.toHaveBeenCalled();
  await from(f.contentWindow, { v: 1, type: "answer", text: "threshold 40%" });
  expect(fill).toHaveBeenCalledWith("threshold 40%");
  expect(el.querySelector('[data-testid="visualize-show-code"]')).toBeNull(); // no source toggle in a question card
  root?.unmount(); await settle();
  const plain = await mount(h(VisualizeBlock, { code: "<p>q</p>" }));
  const g = frameOf(plain);
  Object.defineProperty(g, "contentWindow", { value: { postMessage: vi.fn() } });
  await from(g.contentWindow, { v: 1, type: "answer", text: "x" }); // no context: no throw
});
