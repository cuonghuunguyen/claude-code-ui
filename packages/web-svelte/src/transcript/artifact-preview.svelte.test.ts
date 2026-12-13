// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import Host from "./artifact-preview-host.svelte";

type Loader = (id: string) => Promise<never>;
const apps: object[] = [];
let n = 0;
const ok = () => vi.fn<Loader>(async () => ({ url: `/artifact/${"a".repeat(32)}/p.html?v=${++n}`, size: 1, mtime: n }) as never);
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
const show = async (props: Record<string, unknown>) => {
  const state = $state(props);
  const app = mount(Host, { target: document.body, props: state as never });
  apps.push(app);
  await settle();
  return { state, app };
};
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
const click = async (label: string) => {
  button(label)!.click();
  await settle();
};
const frame = () => document.querySelector("iframe");
afterEach(() => {
  while (apps.length) unmount(apps.pop()!);
  document.body.innerHTML = "";
});

describe("ArtifactPreview", () => {
  it("collapsed by default: a Show preview button, no request", async () => {
    const load = ok();
    await show({ load });
    expect(button("Show preview")).toBeDefined();
    expect(load).not.toHaveBeenCalled();
    expect(frame()).toBeNull();
  });

  it("Show preview loads the URL into a sandboxed iframe without same-origin; the offline note names what is blocked; no missing-file note", async () => {
    const load = ok();
    await show({ load, partId: "toolu_a" });
    await click("Show preview");
    expect(load).toHaveBeenCalledWith("toolu_a");
    const f = frame()!;
    expect(f.getAttribute("sandbox")).toBe("allow-scripts");
    expect(f.getAttribute("src")).toMatch(/\/p\.html\?v=\d+$/);
    expect(f.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(f.hasAttribute("allow")).toBe(false);
    expect(f.getAttribute("title")).toBe("Preview: T");
    expect(document.body.textContent).toContain("Local file, shown offline: network requests, remote scripts, images, fonts and links are blocked.");
    expect(document.body.textContent).not.toContain("not loaded");
  });

  it('a gone file shows "Preview not available: file is gone"', async () => {
    await show({ load: vi.fn(async () => Promise.reject(Object.assign(new Error("x"), { code: "not_found" }))) });
    await click("Show preview");
    expect(document.body.textContent).toContain("Preview not available: file is gone");
    expect(frame()).toBeNull();
  });

  it("Hide preview removes the frame; Reload asks again", async () => {
    const load = ok();
    await show({ load });
    await click("Show preview");
    await click("Reload");
    expect(load).toHaveBeenCalledTimes(2);
    await click("Hide preview");
    expect(frame()).toBeNull();
    expect(button("Show preview")).toBeDefined();
  });

  it("names the supporting files the preview cannot load, in the singular and shortened to three names", async () => {
    await show({ load: vi.fn<Loader>(async () => ({ url: "/artifact/n/p.html", unavailable: ["a.css", "img/b.png"] }) as never) });
    await click("Show preview");
    expect(document.body.textContent).toContain("2 supporting files not loaded: a.css, img/b.png");
    unmount(apps.pop()!);
    document.body.innerHTML = "";
    await show({ load: vi.fn<Loader>(async () => ({ url: "/artifact/n/p.html", unavailable: ["only.css"] }) as never) });
    await click("Show preview");
    expect(document.body.textContent).toContain("1 supporting file not loaded: only.css");
    unmount(apps.pop()!);
    document.body.innerHTML = "";
    await show({ load: vi.fn<Loader>(async () => ({ url: "/artifact/n/p.html", unavailable: ["a", "b", "c", "d", "e"] }) as never) });
    await click("Show preview");
    expect(document.body.textContent).toContain("5 supporting files not loaded: a, b, c, …");
  });

  it("without the context nothing renders", async () => {
    await show({});
    expect(document.body.querySelector("button")).toBeNull();
  });

  it("buttons are 44 px below md", async () => {
    await show({ load: ok() });
    expect(button("Show preview")!.className).toMatch(/min-h-11/);
    expect(button("Show preview")!.className).toMatch(/md:min-h-0/);
    await click("Show preview");
    for (const l of ["Hide preview", "Reload"]) {
      expect(button(l)!.className).toMatch(/min-h-11/);
      expect(button(l)!.className).toMatch(/md:min-h-0/);
    }
  });

  it("Reload remounts the frame even when the URL is unchanged", async () => {
    await show({ load: vi.fn<Loader>(async () => ({ url: "/artifact/same/p.html?v=1" }) as never) });
    await click("Show preview");
    const before = frame();
    await click("Reload");
    expect(frame()).not.toBe(before);
  });

  it("a reconnect while open asks for a fresh URL", async () => {
    const load = ok();
    const { state } = await show({ load, partId: "toolu_rc" });
    await click("Show preview");
    const first = frame()!.getAttribute("src");
    state.connected = false;
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    state.connected = true;
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(frame()!.getAttribute("src")).not.toBe(first);
  });

  it("a request cut by a dropped connection is asked again on reconnect; another failure is not", async () => {
    const load = vi.fn<Loader>().mockRejectedValueOnce(new Error("disconnected")).mockResolvedValue({ url: "/artifact/n/p.html?v=9" } as never);
    const { state } = await show({ load, partId: "toolu_pd" });
    await click("Show preview");
    expect(document.body.textContent).toContain("disconnected");
    state.connected = false;
    await settle();
    state.connected = true;
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(frame()!.getAttribute("src")).toContain("v=9");

    unmount(apps.pop()!);
    document.body.innerHTML = "";
    const bad = vi.fn(async () => Promise.reject(Object.assign(new Error("larger than 16 MiB: /t/a.html"), { code: "too_large" })));
    const second = await show({ load: bad, partId: "toolu_pe" });
    await click("Show preview");
    expect(document.body.textContent).toContain("Preview not available: larger than 16 MiB: /t/a.html");
    second.state.connected = false;
    await settle();
    second.state.connected = true;
    await settle();
    expect(bad).toHaveBeenCalledTimes(1);
  });

  it("a controlled open follows the prop", async () => {
    const { state } = await show({ load: ok(), kind: "controlled", open: true });
    expect(document.body.textContent).toContain("Hide preview");
    state.open = false;
    await settle();
    expect(document.body.textContent).toContain("Show preview");
  });
});

describe("ArtifactFrame", () => {
  it("onTitle gets the title of the reply", async () => {
    const onTitle = vi.fn();
    await show({ kind: "frame", load: vi.fn<Loader>(async () => ({ url: "/artifact/n/p.html", title: "Sales" }) as never), partId: "toolu_f5", onTitle });
    expect(onTitle).toHaveBeenCalledWith("Sales");
  });

  it("card and frame of one part request on their own; hiding the card keeps the frame; a frame does not open the card", async () => {
    const load = ok();
    const opened = new Set<string>();
    await show({ kind: "both", load, opened, partId: "toolu_f6" });
    expect(load).toHaveBeenCalledTimes(1); // the frame only: the card is collapsed
    expect(button("Show preview")).toBeDefined();
    expect(opened.has("toolu_f6")).toBe(false);
    await click("Show preview");
    expect(load).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll("iframe")).toHaveLength(2);
    await click("Hide preview");
    expect(load).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll("iframe")).toHaveLength(1);
    expect(document.querySelector("#tab iframe")).not.toBeNull();
  });

  it("a card remount in the same opened set stays open; a fresh one is collapsed", async () => {
    const load = ok();
    const set = new Set<string>();
    await show({ load, opened: set, partId: "toolu_f7" });
    await click("Show preview");
    unmount(apps.pop()!);
    document.body.innerHTML = "";
    await show({ load, opened: set, partId: "toolu_f7" });
    expect(frame()).not.toBeNull();
    unmount(apps.pop()!);
    document.body.innerHTML = "";
    await show({ load, opened: new Set(), partId: "toolu_f7" });
    expect(button("Show preview")).toBeDefined();
  });

  it("Open in tab shows only with the tab context, in both card states, 44 px, and passes the part id", async () => {
    const load = ok();
    await show({ load, partId: "toolu_f8" });
    expect(button("Open in tab")).toBeUndefined();
    unmount(apps.pop()!);
    document.body.innerHTML = "";
    const onTab = vi.fn();
    await show({ load, tab: onTab, partId: "toolu_f8" });
    expect(button("Open in tab")!.className).toMatch(/min-h-11/);
    expect(button("Open in tab")!.className).toMatch(/md:min-h-0/);
    await click("Open in tab");
    expect(onTab).toHaveBeenCalledWith("toolu_f8");
    expect(load).not.toHaveBeenCalled();
    await click("Show preview");
    expect(button("Open in tab")).toBeDefined();
    await click("Open in tab");
    expect(onTab).toHaveBeenCalledTimes(2);
  });
});

describe("FilePageFrame", () => {
  it("a page outside the project folder says that its files do not load", async () => {
    await show({ kind: "file", request: async () => ({ url: `/artifact/${"a".repeat(32)}/a.html?v=1`, size: 1, mtime: 1, outside: true }) });
    expect(document.body.textContent).toContain("Files next to this page do not load: it is outside the project folder.");
    expect(frame()).not.toBeNull();
  });

  it("a deleted or too large file gives the Preview not available line, no frame", async () => {
    await show({ kind: "file", request: () => Promise.reject({ code: "not_found", message: "file is gone: /p/a.html" }) });
    expect(document.querySelector("[role=alert]")?.textContent?.trim()).toBe("Preview not available: file is gone");
    unmount(apps.pop()!);
    document.body.innerHTML = "";
    await show({ kind: "file", request: () => Promise.reject({ code: "too_large", message: "larger than 16 MiB: /p/a.html" }) });
    expect(document.querySelector("[role=alert]")?.textContent?.trim()).toBe("Preview not available: larger than 16 MiB: /p/a.html");
    expect(frame()).toBeNull();
  });
});

describe("ArtifactLinkMenu", () => {
  const link = () => document.querySelector<HTMLAnchorElement>('a[href="https://claude.ai/artifact/abc"]')!;
  const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
  const press = (init: MouseEventInit = {}) => {
    const e = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
    link().dispatchEvent(e);
    flushSync();
    return e;
  };

  it("a plain click opens Preview / Open in tab / Open on claude.ai", async () => {
    await show({ kind: "link", load: ok(), tab: () => {} });
    const e = press();
    expect(e.defaultPrevented).toBe(true);
    await new Promise((r) => setTimeout(r, 30));
    expect(items().map((i) => i.dataset.testid)).toEqual(["artifact-link-preview", "artifact-link-tab", "artifact-link-claude"]);
    const a = items()[2] as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe("https://claude.ai/artifact/abc");
    expect(a.target).toBe("_blank");
    expect(a.rel).toContain("noopener");
  });

  it("Preview expands the inline preview; Open in tab calls the tab context with the part id", async () => {
    const tab = vi.fn();
    await show({ kind: "link", load: ok(), tab });
    expect(document.querySelector("[data-testid=artifact-preview-toggle]")).not.toBeNull();
    press();
    await new Promise((r) => setTimeout(r, 30));
    items()[0]!.click();
    await settle();
    expect(document.querySelector("[data-testid=artifact-preview-toggle]")).toBeNull();
    expect(document.body.textContent).toContain("Hide preview");
    press();
    await new Promise((r) => setTimeout(r, 30));
    items()[1]!.click();
    await settle();
    expect(tab).toHaveBeenCalledWith("p1");
  });

  it("Ctrl / Cmd / Shift / Alt click is not intercepted", async () => {
    await show({ kind: "link", load: ok(), tab: () => {} });
    for (const m of ["ctrlKey", "metaKey", "shiftKey", "altKey"]) expect(press({ [m]: true }).defaultPrevented).toBe(false);
    expect(items()).toEqual([]);
  });

  it("without the tab context the link is a plain new-tab link", async () => {
    await show({ kind: "link", load: ok() });
    expect(press().defaultPrevented).toBe(false);
    expect(link().getAttribute("aria-haspopup")).toBeNull();
  });
});
