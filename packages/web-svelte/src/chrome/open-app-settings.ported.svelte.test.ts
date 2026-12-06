// @module-tag user-visible
// Ported from packages/web/src/open-app-settings.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import type { SettingsResult } from "@claude-ui/protocol";
import OpenAppSection from "./open-app-settings.svelte";
import { customEditor } from "@web/open-external-menu.ts";

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => (act(() => root?.unmount()), (document.body.innerHTML = "")));

const type = (el: HTMLInputElement, v: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
async function setup(fail?: { code: string; message: string }, hold?: Promise<void>, readOnly = false) {
  const request = vi.fn(async (_m: unknown) => {
    await hold;
    if (fail) throw Object.assign(new Error(fail.message), { code: fail.code });
    return {} as SettingsResult;
  });
  const onResult = vi.fn();
  const onError = vi.fn();
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root!.render(OpenAppSection, { editor: { command: "", name: "" }, saving: false, request: request as never, onResult: onResult, onError: onError, readOnly: readOnly }); await settle();
  const q = (id: string) => document.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!;
  const edit = async (id: string, v: string, how: "blur" | "enter" = "blur") => {
    const input = q(id);
    await (input.focus(), type(input, v)); await settle();
    await (how === "blur" ? input.blur() : void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))); await settle();
  };
  return { q, edit, request, onResult, onError };
}

it("customEditor labels by name, else program name; none without a command", () => {
  expect(customEditor({ command: 'subl {path}', name: "" })).toEqual([{ id: "custom", label: "subl" }]);
  expect(customEditor({ command: '"C:\\Program Files\\Sublime Text\\subl.exe" {path}', name: "" })).toEqual([{ id: "custom", label: "subl" }]);
  expect(customEditor({ command: "subl", name: "My Editor" })).toEqual([{ id: "custom", label: "My Editor" }]);
  expect(customEditor({ command: "", name: "X" })).toEqual([]);
});

it("readOnly (a browser not on the daemon machine, GH-1021): fields disabled, one line says why", async () => {
  const { q } = await setup(undefined, undefined, true);
  expect(q("settings-openapp-command").disabled).toBe(true);
  expect(q("settings-openapp-name").disabled).toBe(true);
  expect(q("settings-openapp-readonly").textContent).toBe("The editor command can be changed only from a browser on the daemon machine.");
});
