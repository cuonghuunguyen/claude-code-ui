// @module-tag user-visible
import { flushSync } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { SettingsResult } from "@claude-ui/protocol";
import OpenApp from "./open-app-settings.svelte";
import { q, render, settle, typeInto } from "./settings-test-utils.svelte";

let view: ReturnType<typeof render> | undefined;
afterEach(() => view?.unmount());

async function setup(fail?: { code: string; message: string }, hold?: Promise<void>, readOnly = false) {
  const request = vi.fn(async (_m: unknown) => {
    await hold;
    if (fail) throw Object.assign(new Error(fail.message), { code: fail.code });
    return {} as SettingsResult;
  });
  const onResult = vi.fn();
  const onError = vi.fn();
  view?.unmount();
  view = render(OpenApp, { editor: { command: "", name: "" }, saving: false, request, onResult, onError, readOnly });
  await settle();
  const input = (id: string) => q<HTMLInputElement>(id)!;
  const edit = async (id: string, v: string, how: "blur" | "enter" = "blur") => {
    const el = input(id);
    el.focus();
    typeInto(el, v);
    if (how === "blur") el.blur();
    else el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    flushSync();
    await settle();
  };
  return { q: input, edit, request, onResult, onError };
}

it("saves the trimmed command on blur and the name on Enter", async () => {
  const { edit, request, onResult } = await setup();
  await edit("settings-openapp-command", "  subl {path}  ");
  await edit("settings-openapp-name", "Sublime", "enter");
  expect(request.mock.calls.map((c) => c[0])).toEqual([
    { type: "settings.set", patch: { editor: { command: "subl {path}" } } },
    { type: "settings.set", patch: { editor: { name: "Sublime" } } },
  ]);
  expect(onResult).toHaveBeenCalledTimes(2);
});

it("sends nothing for an unchanged value", async () => {
  const { edit, request } = await setup();
  await edit("settings-openapp-command", "  ");
  expect(request).not.toHaveBeenCalled();
});

it("bad_settings keeps the draft and shows a linked alert; typing clears it", async () => {
  const { q: input, edit } = await setup({ code: "bad_settings", message: "Editor command must be one line" });
  await edit("settings-openapp-command", 'subl "x');
  const el = input("settings-openapp-command");
  const err = input("settings-openapp-command-error");
  expect(el.value).toBe('subl "x');
  expect(err.getAttribute("role")).toBe("alert");
  expect(err.textContent).toBe("Editor command must be one line");
  expect(el.getAttribute("aria-invalid")).toBe("true");
  expect(el.getAttribute("aria-describedby")).toContain(err.id);
  typeInto(el, 'subl "x"');
  expect(q("settings-openapp-command-error")).toBeNull();
});

it("not_local shows the fixed copy; another failure goes to onError", async () => {
  const a = await setup({ code: "not_local", message: "x" });
  await a.edit("settings-openapp-command", "subl");
  expect(a.q("settings-openapp-command-error").textContent).toBe("Only a browser on the daemon machine can change the editor command.");
  const b = await setup({ code: "disconnected", message: "gone" });
  await b.edit("settings-openapp-command", "subl");
  expect(b.onError).toHaveBeenCalledWith("gone");
});

it("inputs are disabled while the section's own save is pending", async () => {
  let release = () => {};
  const { q: input, edit } = await setup(undefined, new Promise<void>((r) => (release = r)));
  await edit("settings-openapp-command", "subl");
  expect(input("settings-openapp-command").disabled).toBe(true);
  expect(input("settings-openapp-name").disabled).toBe(true);
  release();
  await settle();
  expect(input("settings-openapp-command").disabled).toBe(false);
});

it("readOnly (a browser not on the daemon machine): fields disabled, one line says why", async () => {
  const { q: input } = await setup(undefined, undefined, true);
  expect(input("settings-openapp-command").disabled).toBe(true);
  expect(input("settings-openapp-name").disabled).toBe(true);
  expect(input("settings-openapp-readonly").textContent).toBe("The editor command can be changed only from a browser on the daemon machine.");
});
