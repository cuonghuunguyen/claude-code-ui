// @module-tag user-visible
// @vitest-environment jsdom
import { flushSync, mount, unmount } from "svelte";
import type { EngineConfigResult } from "@claude-ui/protocol";
import { afterEach, expect, it } from "vitest";
import ClaudeConfigSection from "./claude-config-section.svelte";
import { q, settle } from "../composer/dialog-test-utils.ts";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

const keys: EngineConfigResult = {
  keys: [
    { key: "autoCompact", value: true, kind: "toggle", scope: "user" },
    { key: "language", value: "English", kind: "text", scope: "user" },
    { key: "outputStyle", value: "default", options: ["default", "Explanatory"], kind: "select", scope: "project" },
  ],
};
const sent: { type: string; key?: string; value?: string; cwd?: string }[] = [];
async function render(answer: (m: { type: string }) => unknown, cwd?: string) {
  sent.length = 0;
  app = mount(ClaudeConfigSection as never, {
    target: document.body,
    props: {
      cwd,
      request: async (m: { type: string }) => {
        sent.push(m);
        return answer(m);
      },
    },
  });
  await settle();
}

it("a toggle saves at once; a refusal of the CLI shows below the control and the old value stays", async () => {
  await render((m) => {
    if (m.type === "engineConfig.set") throw Object.assign(new Error("Compaction can't be turned off"), { code: "config_failed" });
    return keys;
  }, "/p");
  const toggle = q("claude-config-autoCompact-control")!;
  toggle.click();
  await settle();
  expect(sent.at(-1)).toEqual({ type: "engineConfig.set", cwd: "/p", key: "autoCompact", value: "false" });
  expect(q("claude-config-autoCompact")!.textContent).toContain("Compaction can't be turned off");
  expect(toggle.getAttribute("aria-checked")).toBe("true");
});

it("a text saves on blur; the output style shows only with a project", async () => {
  await render(() => keys);
  expect(q("claude-config-outputStyle")).toBeNull();
  const input = q("claude-config-language-control") as HTMLInputElement;
  input.value = "Vietnamese";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
  input.dispatchEvent(new FocusEvent("blur"));
  await settle();
  expect(sent.at(-1)).toEqual({ type: "engineConfig.set", key: "language", value: "Vietnamese" });
});

it("an emptied reply language is removed with the CLI's `default`", async () => {
  await render(() => keys);
  const input = q("claude-config-language-control") as HTMLInputElement;
  input.value = "";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
  input.dispatchEvent(new FocusEvent("blur"));
  await settle();
  expect(sent.at(-1)).toEqual({ type: "engineConfig.set", key: "language", value: "default" });
});

it("a key the project overrides says so under its control", async () => {
  await render(() => ({ keys: [{ key: "language", value: "English", kind: "text", scope: "user", overridden: true }, keys.keys[0]] }), "/p");
  expect(q("claude-config-language")!.textContent).toContain("This project's settings override it");
  expect(q("claude-config-autoCompact")!.textContent).not.toContain("override");
});

it("a daemon without the request shows no section", async () => {
  await render(() => {
    throw Object.assign(new Error("unknown message type"), { code: "unknown_type" });
  });
  expect(q("settings-claudeConfig")).toBeNull();
});
