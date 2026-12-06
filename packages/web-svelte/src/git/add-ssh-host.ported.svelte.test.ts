// @module-tag user-visible
// Ported from packages/web/src/add-ssh-host.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot } from "@/lib/test-root.svelte.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SideInfo } from "@claude-ui/protocol";
import OpenProjectDialog from "./open-project.svelte";

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => (root?.unmount(), (document.body.innerHTML = "")));

const local: SideInfo = { id: "local", label: "Linux", state: "ready" };
const host = (alias: string): SideInfo => ({ id: `ssh:${alias}`, label: `SSH: ${alias}`, state: "off" });
async function render(o: { ssh?: boolean; onAddSshHost?: (c: string) => Promise<string> } = {}) {
  localStorage.clear();
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const show = (sides: SideInfo[]) => act(async () => root!.render(OpenProjectDialog, { open: true, onOpenChange: () => {}, list: async () => [], onPick: async () => {}, sides: sides, ssh: o.ssh ?? true, onAddSshHost: o.onAddSshHost ?? (async () => "ssh:x") }));
  await show([local]);
  const q = <T extends HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
  const click = (el: HTMLElement | null) => act(async () => el!.click());
  const typeIn = async (id: string, v: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(q(id), v);
      q(id)!.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const submit = () => act(async () => void q("add-ssh-host-form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  const sshChip = () => [...document.querySelectorAll<HTMLElement>('[data-testid="side-kind"]')].find((k) => k.textContent === "SSH");
  const openDialog = async () => (await click(sshChip()!), await click(q("add-ssh-host")));
  return { q, click, typeIn, submit, sshChip, show, openDialog };
}

describe("Add SSH host dialog in Open project", () => {
  it("the SSH kind shows with no host in the config when the hub has ssh; its list has the Add SSH host… button, no inline form", async () => {
    const { q, click, sshChip } = await render();
    expect(sshChip()).toBeDefined();
    await click(sshChip()!);
    expect(q("container-row")).toBeNull();
    expect(q("add-ssh-host")!.textContent).toBe("Add SSH host…");
    expect(q("add-ssh-host-dialog")).toBeNull();
  });
  
  
  
  
  
  
});
