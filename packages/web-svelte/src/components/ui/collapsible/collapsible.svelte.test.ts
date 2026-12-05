// @module-tag contract
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";
import Host from "./collapsible-host.svelte";

describe("Collapsible", () => {
  it("maps bits-ui state to Base UI attributes and keeps a closed panel out of the DOM", () => {
    const target = document.body.appendChild(document.createElement("div"));
    const props = $state({ open: false });
    const app = mount(Host, { target, props });
    flushSync();
    expect(target.querySelector(".root")!.hasAttribute("data-closed")).toBe(true);
    expect(target.querySelector(".trg")!.hasAttribute("data-panel-open")).toBe(false);
    expect(target.querySelector("#inner")).toBeNull();

    props.open = true;
    flushSync();
    const root = target.querySelector(".root")!;
    expect(root.hasAttribute("data-open")).toBe(true);
    expect(root.hasAttribute("data-state")).toBe(false);
    expect(target.querySelector(".trg")!.hasAttribute("data-panel-open")).toBe(true);
    expect(target.querySelector(".panel")!.hasAttribute("data-open")).toBe(true);
    expect(target.querySelector("#inner")).not.toBeNull();
    unmount(app);
  });
});
