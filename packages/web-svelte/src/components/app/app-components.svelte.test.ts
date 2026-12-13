// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it, vi } from "vitest";
import Host from "./app-components-host.svelte";

const dialog = () => document.querySelector<HTMLElement>('[data-testid="host-dialog"]');

describe("app components", () => {
  it("ConfigDialog shows title, body and footer while open and asks the owner to close on Close; busy blocks it", () => {
    const onClose = vi.fn();
    const props = $state({ open: false, busy: false, onClose, on: false, onToggle: () => {} });
    const app = mount(Host, { target: document.body, props });
    flushSync();
    expect(dialog()).toBeNull();

    props.open = true;
    flushSync();
    expect(dialog()!.getAttribute("aria-modal")).toBe("true");
    expect(dialog()!.querySelector("h2")!.textContent).toBe("Plugins");
    expect(document.querySelector('[data-testid="body"]')!.textContent).toBe("Body");
    expect(document.querySelector('[data-testid="foot"]')).not.toBeNull();

    const close = dialog()!.querySelector<HTMLButtonElement>("button")!;
    props.busy = true;
    flushSync();
    expect(close.disabled).toBe(true);
    props.busy = false;
    flushSync();
    close.click();
    flushSync();
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount(app);
  });

  it("Switch is a role=switch button that reports the opposite value on click", () => {
    const onToggle = vi.fn();
    const props = $state({ open: false, onClose: () => {}, on: false, onToggle });
    const app = mount(Host, { target: document.body, props });
    flushSync();
    const sw = document.querySelector<HTMLButtonElement>('[data-testid="plugin-switch"]')!;
    expect(sw.getAttribute("role")).toBe("switch");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    sw.click();
    expect(onToggle).toHaveBeenCalledWith(true);
    props.on = true;
    flushSync();
    expect(sw.getAttribute("aria-checked")).toBe("true");
    unmount(app);
  });
});
