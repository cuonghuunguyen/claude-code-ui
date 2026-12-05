// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import Host from "./raw-part-host.svelte";

const apps: Record<string, unknown>[] = [];
const render = (message: unknown, onLogin?: () => void) => {
  const el = document.body.appendChild(document.createElement("div"));
  apps.push(mount(Host, { target: el, props: { message, onLogin } }));
  flushSync();
  return el;
};
afterEach(() => {
  for (const a of apps.splice(0)) unmount(a);
  document.body.innerHTML = "";
});

describe("RawPart login", () => {
  it("authentication_failed shows the login button, a click opens the login", () => {
    const onLogin = vi.fn();
    const el = render({ type: "assistant", error: "authentication_failed" }, onLogin);
    const b = el.querySelector<HTMLButtonElement>('[data-testid="claude-login"]');
    expect(b?.textContent?.trim()).toBe("Log in to Claude");
    b!.click();
    expect(onLogin).toHaveBeenCalledOnce();
  });

  it("other errors, and a missing login handler, show no button", () => {
    expect(render({ error: "rate_limit" }, vi.fn()).querySelector('[data-testid="claude-login"]')).toBeNull();
    expect(render({ error: "authentication_failed" }).querySelector('[data-testid="claude-login"]')).toBeNull();
  });

  it("a message without an error shows its type and subtype", () => {
    expect(render({ type: "system", subtype: "init" }).textContent!.trim()).toBe("system/init");
  });
});
