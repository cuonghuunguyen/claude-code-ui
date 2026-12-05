// @module-tag contract
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";
import Host from "./dialog-host.svelte";

describe("Dialog", () => {
  it("renders Portal > Backdrop + Popup with Base UI data attributes, an h2 title, and nothing while closed", async () => {
    const props = $state({ open: false });
    const app = mount(Host, { target: document.body, props });
    flushSync();
    expect(document.querySelector(".popup")).toBeNull();

    props.open = true;
    flushSync();
    const popup = document.querySelector(".popup")!;
    const backdrop = document.querySelector(".backdrop")!;
    expect(popup.getAttribute("role")).toBe("dialog");
    expect(popup.hasAttribute("data-open")).toBe(true);
    expect(popup.hasAttribute("data-state")).toBe(false);
    expect(backdrop.hasAttribute("data-open")).toBe(true);
    expect(document.querySelector("h2.ttl")!.textContent).toBe("Title");
    // starting-style is set for one frame after mount, then removed
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    await new Promise((r) => setTimeout(r, 0));
    expect(popup.hasAttribute("data-starting-style")).toBe(false);
    unmount(app);
  });
});
