// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import type { Workspace } from "@claude-ui/protocol";
import WorkspaceDialog from "./workspace-dialog.svelte";
import { q, render, settle, typeInto } from "./settings-test-utils.svelte";

let view: ReturnType<typeof render> | undefined;
afterEach(() => view?.unmount());

const list: Workspace[] = [{ id: "a", name: "Backend", projects: [] }];

async function setup(onSave: (w: Workspace) => Promise<void> = async () => {}) {
  const save = vi.fn(onSave);
  const onClose = vi.fn();
  view = render(WorkspaceDialog, { open: true, list, projects: ["/work/api"], preticked: [], onSave: save, onClose });
  await settle();
  const submit = async () => {
    q("workspace-save")!.click();
    await settle();
  };
  return { save, onClose, submit, name: () => q<HTMLInputElement>("workspace-name")! };
}

it("an empty or taken name shows the error, focuses Name and saves nothing", async () => {
  const { save, submit, name } = await setup();
  await submit();
  expect(q("workspace-error")!.textContent).toBe("Enter a name.");
  typeInto(name(), " backend ");
  await submit();
  expect(q("workspace-error")!.textContent).toContain("A workspace with this name exists");
  expect(document.activeElement).toBe(name());
  expect(save).not.toHaveBeenCalled();
});

it("a failed save keeps the dialog and the typed values", async () => {
  const { onClose, submit, name } = await setup(async () => {
    throw new Error("refused by the daemon");
  });
  typeInto(name(), "Web");
  (document.querySelector('[data-testid="workspace-project"] input') as HTMLInputElement).click();
  await submit();
  expect(onClose).not.toHaveBeenCalled();
  expect(name().value).toBe("Web");
  expect(document.querySelector<HTMLInputElement>('[data-testid="workspace-project"] input')!.checked).toBe(true);
  expect(q("workspace-error")!.textContent).toBe("refused by the daemon");
});
