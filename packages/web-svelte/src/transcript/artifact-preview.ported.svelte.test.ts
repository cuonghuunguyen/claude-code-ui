// @module-tag user-visible
// Ported from packages/web/src/artifact-preview.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, constant, createRoot, h, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import ArtifactFrame from "./artifact-preview-artifact-frame.svelte";
import FilePageFrame from "./artifact-preview-file-page-frame.svelte";
import ArtifactPreview from "./artifact-preview.svelte";
import { ArtifactConnectedContext, ArtifactOpenedContext, ArtifactPreviewContext, ArtifactTabContext, type ArtifactPreviewLoader } from "@/lib/context.ts";

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
let n = 0;
const ok = () => vi.fn<ArtifactPreviewLoader>(async () => ({ url: `/artifact/${"a".repeat(32)}/p.html?v=${++n}`, size: 1, mtime: n }));
// The contexts are set once when a card mounts: `connected` is a reactive box (the app's connection state); a new loader or part is a new card.
const link = $state({ current: true });
let shown: { loader: ArtifactPreviewLoader | undefined; partId: string } | undefined;
const mount = async (loader: ArtifactPreviewLoader | undefined, _unused = 0, partId = `toolu_${n++}`, connected = true) => {
  const same = shown && shown.loader === loader && shown.partId === partId;
  if (shown && !same) {
    root.render(null); await settle();
  }
  shown = { loader, partId };
  link.current = connected;
  // The same card again (only the connection changed): the box is all it reads; a rerender of a ported test would also re-run the effects of unchanged props.
  if (same) return void (await settle());
  root.render(WithContext, { setup: () => ArtifactConnectedContext.set(link), child: h(WithContext, { setup: () => ArtifactPreviewContext.set(loader), child: h(ArtifactPreview, { partId: partId, title: "T" }) }) }); await settle();
};
const button = (label: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement | undefined;
const click = async (label: string) => void (await act(async () => button(label)!.click()));
afterEach(async () => {
  shown = undefined;
  await act(async () => root.render(null));
});

describe("ArtifactPreview", () => {
  

  

  

  

  it("names the supporting files the preview cannot load", async () => {
    await mount(vi.fn<ArtifactPreviewLoader>(async () => ({ url: "/artifact/n/p.html", size: 1, mtime: 1, unavailable: ["a.css", "img/b.png"] })));
    await click("Show preview");
    expect(el.textContent).toContain("2 supporting files not loaded: a.css, img/b.png");
    expect(el.textContent).toContain("Local file, shown offline");
  });

  it("names one file in the singular and shortens a long list to three names", async () => {
    await mount(vi.fn<ArtifactPreviewLoader>(async () => ({ url: "/artifact/n/p.html", size: 1, mtime: 1, unavailable: ["only.css"] })));
    await click("Show preview");
    expect(el.textContent).toContain("1 supporting file not loaded: only.css");
    await click("Hide preview");
    await mount(vi.fn<ArtifactPreviewLoader>(async () => ({ url: "/artifact/n/p.html", size: 1, mtime: 1, unavailable: ["a", "b", "c", "d", "e"] })));
    await click("Show preview");
    expect(el.textContent).toContain("5 supporting files not loaded: a, b, c, …");
  });

  

  

  

  

  it("a request cut by a dropped connection is asked again on reconnect", async () => {
    const loader = vi
      .fn<ArtifactPreviewLoader>()
      .mockRejectedValueOnce(new Error("disconnected"))
      .mockResolvedValue({ url: "/artifact/n/p.html?v=9", size: 1, mtime: 9 });
    await mount(loader, 0, "toolu_pd");
    await click("Show preview");
    expect(el.textContent).toContain("disconnected");
    await mount(loader, 0, "toolu_pd", false);
    await mount(loader, 0, "toolu_pd", true);
    expect(loader).toHaveBeenCalledTimes(2);
    expect(el.querySelector("iframe")!.getAttribute("src")).toContain("v=9");
  });

  it("another failure shows its message and is not asked again on reconnect", async () => {
    const loader = vi.fn(async () => Promise.reject(Object.assign(new Error("larger than 16 MiB: /t/a.html"), { code: "too_large" })));
    await mount(loader, 0, "toolu_pe");
    await click("Show preview");
    expect(el.textContent).toContain("Preview not available: larger than 16 MiB: /t/a.html");
    await mount(loader, 0, "toolu_pe", false);
    await mount(loader, 0, "toolu_pe", true);
    expect(loader).toHaveBeenCalledTimes(1);
  });
});

const frameOf = (loader: ArtifactPreviewLoader | undefined, partId: string, o: { connected?: boolean; fill?: boolean; onTitle?: (t: string) => void } = {}) => (
  h(WithContext, { setup: () => ArtifactConnectedContext.set(constant(o.connected ?? true)), child: h(WithContext, { setup: () => ArtifactPreviewContext.set(loader), child: h(ArtifactFrame, { partId: partId, title: "T", fill: o.fill, onTitle: o.onTitle }) }) })
);
const mountFrame = (...a: Parameters<typeof frameOf>) => act(async () => root.render(frameOf(...a)));

describe("ArtifactFrame (GH-400)", () => {
  

  

  it("a card remount in the same ArtifactOpenedContext stays open; a fresh one is collapsed", async () => {
    const loader = ok();
    const card = (set: Set<string>) => (
      h(WithContext, { setup: () => ArtifactOpenedContext.set(set), child: h(WithContext, { setup: () => ArtifactPreviewContext.set(loader), child: h(ArtifactPreview, { partId: "toolu_f7", title: "T" }) }) })
    );
    const set = new Set<string>();
    root.render(card(set)); await settle();
    await click("Show preview");
    root.render(null); await settle();
    root.render(card(set)); await settle();
    expect(el.querySelector("iframe")).not.toBeNull();
    root.render(null); await settle();
    root.render(card(new Set())); await settle();
    expect(button("Show preview")).toBeDefined();
  });

  it("Open in tab shows only with ArtifactTabContext, in both card states, 44 px, and passes the part id", async () => {
    const loader = ok();
    const onTab = vi.fn();
    const card = (tab?: (p: string) => void) => (
      h(WithContext, { setup: () => ArtifactTabContext.set(tab), child: h(WithContext, { setup: () => ArtifactPreviewContext.set(loader), child: h(ArtifactPreview, { partId: "toolu_f8", title: "T" }) }) })
    );
    root.render(card()); await settle();
    expect(button("Open in tab")).toBeUndefined();
    root.render(null); await settle();
    root.render(card(onTab)); await settle();
    expect(button("Open in tab")!.className).toMatch(/min-h-11/);
    expect(button("Open in tab")!.className).toMatch(/md:min-h-0/);
    await click("Open in tab");
    expect(onTab).toHaveBeenCalledWith("toolu_f8");
    expect(loader).not.toHaveBeenCalled();
    await click("Show preview");
    expect(button("Open in tab")).toBeDefined();
    await click("Open in tab");
    expect(onTab).toHaveBeenCalledTimes(2);
  });
});

