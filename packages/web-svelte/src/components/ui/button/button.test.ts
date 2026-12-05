// @module-tag contract
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";
import { cn } from "@web/lib/utils";
import { Badge } from "../badge";
import { Separator } from "../separator";
import { Button, buttonVariants } from "./index";

const host = () => document.body.appendChild(document.createElement("div"));

describe("Button / Badge / Separator", () => {
  it("Button keeps the React DOM: type=button, data-slot, cva classes, class merge", () => {
    const target = host();
    const app = mount(Button, { target, props: { variant: "outline", size: "icon-sm", class: "extra", "aria-label": "x" } });
    flushSync();
    const el = target.querySelector("button")!;
    expect(el.getAttribute("type")).toBe("button");
    expect(el.dataset.slot).toBe("button");
    expect(el.className).toBe(cn(buttonVariants({ variant: "outline", size: "icon-sm", class: "extra" })));
    expect(el.className).toContain("size-7");
    unmount(app);
  });

  it("disabled Button emits disabled + data-disabled", () => {
    const target = host();
    const app = mount(Button, { target, props: { disabled: true } });
    flushSync();
    const el = target.querySelector("button")!;
    expect(el.disabled).toBe(true);
    expect(el.hasAttribute("data-disabled")).toBe(true);
    unmount(app);
  });

  it("Badge and Separator emit slot / orientation data attributes", () => {
    const target = host();
    const badge = mount(Badge, { target, props: { variant: "secondary" } });
    const sep = mount(Separator, { target, props: { orientation: "vertical" } });
    flushSync();
    expect(target.querySelector("span")!.dataset).toMatchObject({ slot: "badge", variant: "secondary" });
    const s = target.querySelector("[data-slot=separator]")!;
    expect(s.hasAttribute("data-vertical")).toBe(true);
    expect(s.hasAttribute("data-horizontal")).toBe(false);
    unmount(badge);
    unmount(sep);
  });
});
