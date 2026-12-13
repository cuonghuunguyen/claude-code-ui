// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import ImageStrip from "./images.svelte";

const png = "data:image/png;base64,iVBORw0KGgo=";
let app: Record<string, unknown> | undefined;
const render = (props: { images: string[]; onRemove?: (i: number) => void }) => {
  app = mount(ImageStrip, { target: document.body, props });
  flushSync();
};
const thumb = (n: number) => document.querySelector<HTMLButtonElement>(`button[aria-label="View image ${n}"]`)!;
const box = () => document.querySelector<HTMLElement>('[data-testid="image-lightbox"]');
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

describe("ImageStrip", () => {
  it("has a remove button per image when removable", () => {
    render({ images: [png, png], onRemove: () => {} });
    expect(document.querySelectorAll('button[aria-label^="Remove image"]')).toHaveLength(2);
  });

  it("renders nothing without images", () => {
    render({ images: [] });
    expect(document.querySelector('[data-testid="image-strip"]')).toBeNull();
  });
});

describe("image lightbox", () => {
  it("opens the full image from the thumbnail button, closes with Close and Esc, and returns focus", { timeout: 60_000 }, async () => {
    render({ images: [png, png] });
    expect(thumb(1).tagName).toBe("BUTTON");
    expect(thumb(1).querySelector("img")!.getAttribute("alt")).toBe("Image 1");
    expect(box()).toBeNull();

    thumb(2).focus();
    thumb(2).click();
    flushSync();
    await wait(20);
    expect(box()).not.toBeNull();
    expect(box()!.querySelector("img")!.className).toContain("max-w-[90vw]");
    expect(box()!.querySelector("img")!.getAttribute("alt")).toBe("Image 2");
    expect(box()!.contains(document.activeElement)).toBe(true);

    document.querySelector<HTMLElement>('[aria-label="Close image"]')!.click();
    flushSync();
    await wait(50);
    expect(box()).toBeNull();
    expect(document.activeElement).toBe(thumb(2));

    thumb(1).focus();
    thumb(1).click();
    flushSync();
    await wait(20);
    expect(box()).not.toBeNull();
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    flushSync();
    await wait(50);
    expect(box()).toBeNull();
    expect(document.activeElement).toBe(thumb(1));
  });
});
