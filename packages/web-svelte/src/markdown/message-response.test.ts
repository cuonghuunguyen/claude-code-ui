// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import MessageResponse from "./message-response.svelte";

let app: Record<string, unknown> | undefined;
const render = (props: Record<string, unknown>) => {
  const target = document.body.appendChild(document.createElement("div"));
  app = mount(MessageResponse, { target, props });
  flushSync();
  return target;
};
afterEach(() => {
  vi.unstubAllGlobals();
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

describe("MessageResponse", () => {
  it("draws a code fence still open mid-stream as an incomplete code block with the code so far", () => {
    const el = render({ children: "Intro\n\n```ts\nconst x = 1;\nconst y =", isAnimating: true });
    const block = el.querySelector<HTMLElement>('[data-streamdown="code-block"]');
    expect(block?.dataset.incomplete).toBe("true");
    expect(block?.dataset.language).toBe("ts");
    expect(block?.querySelector("code")?.textContent).toContain("const x = 1;");
    expect(el.querySelector("p")?.textContent).toBe("Intro");
  });

  it("shows an unclosed <details> as a card with the streaming hint, and no hint once the text is done", () => {
    const text = "<details>\n<summary>Plan</summary>\n\nStep **one**\n";
    let el = render({ children: text, isAnimating: true });
    expect(el.querySelector("[data-details]")?.textContent).toContain("Plan");
    expect(el.querySelector("[data-details-streaming]")).not.toBeNull();
    unmount(app!);
    el = render({ children: `${text}\n</details>\n`, mode: "static" });
    expect(el.querySelector("[data-details]")).not.toBeNull();
    expect(el.querySelector("[data-details-streaming]")).toBeNull();
  });

  it("lets one finger scroll the page over a mermaid chart and pinches it with two fingers", async () => {
    const svg = '<svg viewBox="0 0 400 200"><rect width="400" height="200"/></svg>';
    const mermaid = { getMermaid: () => ({ render: async () => ({ svg }) }) };
    // jsdom has no IntersectionObserver; the chart renders once it is near the viewport.
    vi.stubGlobal("IntersectionObserver", class { constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {} observe() { this.cb([{ isIntersecting: true }]); } disconnect() {} });
    const el = render({ children: "```mermaid\ngraph TD\n  A --> B\n```\n", mode: "static", plugins: { mermaid } });
    await vi.waitFor(() => expect(el.querySelector('[data-streamdown="mermaid"] svg')).not.toBeNull());
    const frame = el.querySelector<HTMLElement>('[data-streamdown="mermaid"] > div')!;
    const content = frame.querySelector<HTMLElement>('[role="application"]')!;
    const touch = (type: string, pts: [number, number][], left: [number, number][] = []) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      const list = pts.map(([clientX, clientY]) => ({ clientX, clientY }));
      Object.assign(e, { touches: type === "touchend" || type === "touchcancel" ? left.map(([clientX, clientY]) => ({ clientX, clientY })) : list, changedTouches: list });
      frame.dispatchEvent(e);
      flushSync();
      return e;
    };
    expect(frame.style.touchAction).toBe("pan-x pan-y");
    touch("touchstart", [[100, 100]]);
    expect(touch("touchmove", [[100, 40]]).defaultPrevented).toBe(false);
    expect(el.querySelector('[role="status"]')?.textContent).toContain("two fingers");
    touch("touchend", [[100, 40]]);
    const before = content.style.transform;
    expect(touch("touchstart", [[100, 100], [140, 100]]).defaultPrevented).toBe(true);
    expect(touch("touchmove", [[80, 100], [160, 100]]).defaultPrevented).toBe(true);
    expect(content.style.transform).not.toBe(before);
    expect(content.style.transform).toMatch(/scale\(/);
    // Pinch ends with one finger left: moving it must not show the "use two fingers" hint.
    touch("touchend", [[160, 100]], [[80, 100]]);
    touch("touchmove", [[80, 160]]);
    expect(el.querySelector('[role="status"]')).toBeNull();
  });

  it("reserves the height of math and mermaid while their plugins load", () => {
    const el = render({ children: "Before\n\n\\[\nx^2\n\\]\n\n```mermaid\ngraph TD\n  A --> B\n```\n", mode: "static" });
    expect(el.querySelector("p.min-h-14")?.textContent).toContain("x^2");
    expect(el.querySelector('[data-testid="mermaid-placeholder"]')?.getAttribute("aria-busy")).toBe("true");
  });
});
