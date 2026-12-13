// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import type { Label } from "@claude-ui/protocol";
import LabelDialog from "./label-dialog.svelte";
import { q, render, settle, typeInto } from "./settings-test-utils.svelte";

let view: ReturnType<typeof render> | undefined;
afterEach(() => view?.unmount());

async function setup(o: { label?: Label; onSave?: (l: Label | undefined) => Promise<void> } = {}) {
  const onSave = vi.fn(o.onSave ?? (async () => {}));
  const onClose = vi.fn();
  view?.unmount();
  view = render(LabelDialog, { open: true, title: "Name and icon of app", fallbackName: "app", label: o.label, onSave, onClose });
  await settle();
  const type = (id: string, v: string) => typeInto(q<HTMLInputElement>(id)!, v);
  const click = async (id: string) => {
    q(id)!.click();
    await settle();
  };
  const file = async (f: File) => {
    const i = q<HTMLInputElement>("label-file")!;
    Object.defineProperty(i, "files", { value: [f], configurable: true });
    i.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  };
  return { q, type, click, file, onSave, onClose };
}

it("Save sends the trimmed name and the emoji, then closes", async () => {
  const { type, click, onSave, onClose } = await setup();
  type("label-name", "  Shop ");
  await click("label-icon-emoji");
  type("label-emoji", "🛒");
  await click("label-save");
  expect(onSave).toHaveBeenCalledWith({ name: "Shop", icon: "🛒" });
  expect(onClose).toHaveBeenCalled();
});

it("Save with nothing set resets; Reset sends undefined and is disabled without a label", async () => {
  const a = await setup();
  expect(a.q<HTMLButtonElement>("label-reset")!.disabled).toBe(true);
  await a.click("label-save");
  expect(a.onSave).toHaveBeenCalledWith(undefined);
  const b = await setup({ label: { name: "Shop", icon: "🛒" } });
  expect(b.q<HTMLInputElement>("label-name")!.value).toBe("Shop");
  expect(b.q<HTMLInputElement>("label-emoji")!.value).toBe("🛒");
  await b.click("label-reset");
  expect(b.onSave).toHaveBeenCalledWith(undefined);
});

it("a daemon refusal shows inline and keeps the dialog open", async () => {
  const { type, click, q: find, onClose } = await setup({ onSave: async () => Promise.reject(new Error("Project names and icons must be x")) });
  type("label-name", "Shop");
  await click("label-save");
  expect(find("label-error")?.textContent).toBe("Project names and icons must be x");
  expect(find("label-error")?.getAttribute("role")).toBe("alert");
  expect(onClose).not.toHaveBeenCalled();
});

it("an image of a wrong type or over 10 MB is refused with a message", async () => {
  const { click, file, q: find } = await setup();
  await click("label-icon-image");
  await file(new File(["x"], "a.svg", { type: "image/svg+xml" }));
  expect(find("label-error")?.textContent).toContain("not a PNG");
  await file(new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.png", { type: "image/png" }));
  expect(find("label-error")?.textContent).toContain("10 MB");
  expect(find("label-crop")).toBeNull();
});

it("an image that cannot be decoded shows the decode error", async () => {
  URL.createObjectURL ??= () => "blob:x";
  URL.revokeObjectURL ??= () => {};
  const orig = globalThis.Image;
  globalThis.Image = class {
    onload?: () => void;
    onerror?: () => void;
    set src(_: string) {
      queueMicrotask(() => this.onerror?.());
    }
  } as never;
  try {
    const { click, file, q: find } = await setup();
    await click("label-icon-image");
    await file(new File(["x"], "a.png", { type: "image/png" }));
    expect(find("label-error")?.textContent).toContain("cannot be read");
  } finally {
    globalThis.Image = orig;
  }
});

it("opens with the name field focused", async () => {
  const { q: find } = await setup();
  expect(document.activeElement).toBe(find("label-name"));
});
