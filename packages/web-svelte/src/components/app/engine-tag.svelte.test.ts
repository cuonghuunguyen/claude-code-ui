// @vitest-environment jsdom
// @module-tag contract
// A session of a newer daemon can name an engine this web does not know: the tag shows its raw name.
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";
import EngineTag from "./engine-tag.svelte";

describe("engine tag", () => {
  it("shows the raw name of an unknown engine and no mark", () => {
    const target = document.createElement("div");
    const app = mount(EngineTag, { target, props: { engine: "other" as never } });
    flushSync();
    expect(target.textContent?.trim()).toBe("other");
    expect(target.querySelector("svg")).toBeNull();
    unmount(app);
  });
});
