// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import MessageResponse from "./message-response.svelte";

let app: Record<string, unknown> | undefined;
const render = (props: Record<string, unknown>) => {
  const target = document.body.appendChild(document.createElement("div"));
  app = mount(MessageResponse, { target, props });
  flushSync();
  return target;
};
afterEach(() => {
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

  it("reserves the height of math and mermaid while their plugins load", () => {
    const el = render({ children: "Before\n\n\\[\nx^2\n\\]\n\n```mermaid\ngraph TD\n  A --> B\n```\n", mode: "static" });
    expect(el.querySelector("p.min-h-14")?.textContent).toContain("x^2");
    expect(el.querySelector('[data-testid="mermaid-placeholder"]')?.getAttribute("aria-busy")).toBe("true");
  });
});
