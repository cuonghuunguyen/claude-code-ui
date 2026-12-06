// @module-tag user-visible
// Ported from packages/web/src/about-settings.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { UpdateCheckResult } from "@claude-ui/protocol";
import AboutSection from "./about-settings.svelte";
import type { UpdateInfo } from "./update.ts";

const el = document.createElement("div");
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  localStorage.clear();
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
});

type Props = { update?: UpdateInfo; onCheckUpdate?: () => Promise<UpdateCheckResult>; request?: (m: never) => Promise<unknown> };
const render = (p: Props) => act(async () => root.render(AboutSection, { daemonVersion: "0.2.0", ...(p as object) }));
const row = () => el.querySelector<HTMLElement>('[data-testid="settings-about-updates"]');
const button = (label: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === label);
const available: UpdateInfo = { version: "0.2.1", current: "0.2.0" };

it("shows the available version even after Not yet hid the notice, and updates from here", async () => {
  localStorage.setItem("claude-ui.update.dismissed", "0.2.1");
  const request = vi.fn(async (m: { type: string }) => (m.type === "update.install" ? { installed: "0.2.1" } : { waitingFor: 0 }));
  await render({ update: available, onCheckUpdate: vi.fn(), request: request as never });
  expect(row()!.textContent).toContain("claude-ui 0.2.1 is available (you have 0.2.0).");
  button("Update and restart")!.click(); await settle();
  expect(request.mock.calls.map((c) => c[0])).toEqual([{ type: "update.install" }, { type: "update.restart" }]);
});

