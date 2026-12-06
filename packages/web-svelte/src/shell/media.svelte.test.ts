// @module-tag user-visible
// @module-tag regression
// Ported from packages/web/src/media.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, createRoot, h, settle } from "@/lib/test-root.svelte.ts";
import { omittedImage } from "@claude-ui/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import ImageStrip from "@/transcript/images.svelte";
import { loadMedia, restoreImages } from "@web/media.ts";
import { mediaSrc } from "@/lib/runes/media.svelte.ts";
import { MediaContext } from "@/lib/context.ts";
import ToolBody from "@/transcript/tool-card-tool-body.svelte";

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => act(() => root.render(null)));
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

const png = "data:image/png;base64,AAA";

describe("tool_result image left out of a snapshot", () => {
  const read = (loader?: (id: string, i: number) => Promise<string>) => (
    h(WithContext, { setup: () => MediaContext.set(loader), child: h(ToolBody, { call: { type: "tool_call", id: "t1", toolUseId: "t1", tool: "Read", input: { file_path: "/w/a.png" }, status: "done" } as never, result: { type: "tool_result", id: "t1:result", toolUseId: "t1", isError: false, output: [{ type: "text", text: "x" }, { type: "image", source: { type: "omitted", media_type: "image/png", bytes: 1600 } }] } as never }) })
  );

  it("shows its type and size and loads through MediaContext", async () => {
    const loader = vi.fn(async () => png);
    root.render(read(loader)); await settle();
    await flush();
    expect(el.textContent).toContain("image/png, 1.6 KB");
    expect(el.querySelector("img")?.getAttribute("src")).toBe(png);
    expect(loader).toHaveBeenCalledExactlyOnceWith("t1:result", 1);
  });

  it("without a loader shows only its caption", async () => {
    root.render(read()); await settle();
    expect(el.textContent).toContain("image/png, 1.6 KB");
    expect(el.querySelector("img")).toBeNull();
  });
});

describe("ImageStrip with an omitted image", () => {
  it("shows a sized placeholder while loading, then the image; inline images need no load", async () => {
    let done!: (u: string) => void;
    const loader = vi.fn(() => new Promise<string>((r) => (done = r)));
    root.render(WithContext, { setup: () => MediaContext.set(loader), child: h(ImageStrip, { images: [omittedImage("image/png", 1000), png], partId: "u-strip" }) }); await settle();
    expect(el.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(el.querySelectorAll("img")).toHaveLength(1);
    await done("data:image/png;base64,BBB"); await settle();
    expect(el.querySelectorAll("img")).toHaveLength(2);
    expect(loader).toHaveBeenCalledExactlyOnceWith("u-strip", 0);
  });
});

describe("failed and loading states", () => {
  it("a Read image shows a fixed-size Loading image box, then a notice with Retry that requests it again", async () => {
    let fail = true;
    const loader = vi.fn(async () => { if (fail) throw new Error("no"); return png; });
    root.render(WithContext, { setup: () => MediaContext.set(loader), child: h(ToolBody, { call: { type: "tool_call", id: "t9", toolUseId: "t9", tool: "Read", input: { file_path: "/w/b.png" }, status: "done" } as never, result: { type: "tool_result", id: "t9:result", toolUseId: "t9", isError: false, output: [{ type: "image", source: { type: "omitted", media_type: "image/png", bytes: 1600 } }] } as never }) }); await settle();
    const box = el.querySelector<HTMLElement>('[data-testid="media-placeholder"]')!;
    expect(box.className).toMatch(/\bh-52\b/);
    await flush();
    expect(el.textContent).toContain("Image could not be loaded");
    const retry = [...el.querySelectorAll("button")].find((b) => b.textContent === "Retry")!;
    expect(retry.className).toContain("min-h-11");
    expect(retry.getAttribute("aria-label")).toBe("Retry loading /w/b.png");
    expect(box.getAttribute("role")).toBe("group");
    fail = false;
    retry.click(); await settle();
    await flush();
    expect(loader).toHaveBeenCalledTimes(2);
    expect(el.querySelector("img")?.getAttribute("src")).toBe(png);
  });

  it("a prompt thumbnail that failed shows the notice and loads after Retry", async () => {
    let fail = true;
    const loader = vi.fn(async () => { if (fail) throw new Error("no"); return png; });
    root.render(WithContext, { setup: () => MediaContext.set(loader), child: h(ImageStrip, { images: [omittedImage("image/png", 1000)], partId: "u-fail" }) }); await settle();
    await flush();
    expect(el.textContent).toContain("Image could not be loaded");
    expect(el.querySelector("img")).toBeNull();
    fail = false;
    [...el.querySelectorAll("button")].find((b) => b.textContent === "Retry")!.click(); await settle();
    await flush();
    expect(loader).toHaveBeenCalledTimes(2);
    expect(el.querySelectorAll("img").length).toBeGreaterThan(0);
  });
});

describe("useMediaSrc", () => {
  const stops: (() => void)[] = [];
  afterEach(() => {
    for (const s of stops.splice(0)) s();
  });
  /** `<i data-src>` of an omitted image `id` of part `id`, loaded by `loader`; returns the stop of its scope. */
  function probe(loader: (id: string, i: number) => Promise<string>, id: string) {
    const i = document.createElement("i");
    el.append(i);
    const stop = $effect.root(() => {
      const m = mediaSrc(
        () => loader,
        () => id,
        () => 0,
        () => true,
      );
      $effect(() => void (i.dataset.src = m.src ?? ""));
    });
    stops.push(stop);
    return stop;
  }
  it("loads each part payload once and retries after a failure", async () => {
    const loader = vi.fn(async () => png);
    probe(loader, "same");
    probe(loader, "same");
    await settle();
    await flush();
    expect(loader).toHaveBeenCalledTimes(1);
    expect([...el.querySelectorAll("i")].map((i) => i.dataset.src)).toEqual([png, png]);
    for (const s of stops.splice(0)) s();
    el.replaceChildren();

    const bad = vi.fn(async () => { throw new Error("no"); });
    const stop = probe(bad, "flaky");
    await settle();
    await flush();
    stop();
    el.replaceChildren();
    probe(bad, "flaky");
    await settle();
    await flush();
    expect(bad).toHaveBeenCalledTimes(2);
  });
});

describe("media cache by size, restoreImages", () => {
  it("restoreImages reads a loaded image from the cache, and rejects naming the image that failed", async () => {
    const loader = vi.fn(async () => png);
    await loadMedia(loader, "rw", 1);
    const images = [png, omittedImage("image/png", 5)];
    expect(await restoreImages(images, "rw", loader)).toEqual([png, png]);
    expect(loader).toHaveBeenCalledTimes(1);
    await expect(restoreImages([omittedImage("image/png", 5)], "rw-bad", vi.fn(async () => { throw new Error("x"); }))).rejects.toThrow(/Image 1 could not be loaded/);
    await expect(restoreImages([omittedImage("image/png", 5)], "rw-none", undefined)).rejects.toThrow(/Image 1/);
  });
});
