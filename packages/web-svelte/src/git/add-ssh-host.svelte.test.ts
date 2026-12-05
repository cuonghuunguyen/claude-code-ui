// @module-tag user-visible
import type { SideInfo } from "@claude-ui/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, click, key, q, render, settle, typeInto } from "./open-project-test-utils.svelte.ts";

afterEach(cleanup);

const local: SideInfo = { id: "local", label: "Linux", state: "ready" };
const host = (alias: string): SideInfo => ({ id: `ssh:${alias}`, label: `SSH: ${alias}`, state: "off" });
const sshChip = () => [...document.querySelectorAll<HTMLElement>('[data-testid="side-kind"]')].find((k) => k.textContent!.trim() === "SSH");
const setup = async (o: { ssh?: boolean; onAddSshHost?: (c: string) => Promise<string>; sides?: SideInfo[] } = {}) => {
  const props = await render({ list: async () => [], sides: o.sides ?? [local], ssh: o.ssh ?? true, onAddSshHost: o.onAddSshHost ?? (async () => "ssh:x") });
  const openDialog = async () => (await click(sshChip()!), await click(q("add-ssh-host")));
  const submit = async () => (q("add-ssh-host-form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })), await settle());
  return { props, openDialog, submit };
};

describe("Add SSH host dialog in Open project", () => {
  it("the SSH kind shows with no host in the config when the hub has ssh; its list has the Add SSH host button", async () => {
    await setup();
    expect(sshChip()).toBeDefined();
    await click(sshChip()!);
    expect(q("container-row")).toBeNull();
    expect(q("add-ssh-host")!.textContent!.trim()).toBe("Add SSH host…");
    expect(q("add-ssh-host-dialog")).toBeNull();
  });

  it("a hub without ssh: no SSH kind", async () => {
    await setup({ ssh: false });
    expect(sshChip()).toBeUndefined();
  });

  it("the button opens its own dialog: one input, nothing to add before a valid command, a preview of what was parsed", async () => {
    const { openDialog } = await setup();
    await openDialog();
    expect(q("add-ssh-host-dialog")!.getAttribute("aria-modal")).toBe("true");
    expect(document.querySelectorAll('[data-testid="add-ssh-host-dialog"] input')).toHaveLength(1);
    expect(q<HTMLButtonElement>("add-ssh-host-submit")!.disabled).toBe(true);
    expect(q("add-ssh-host-preview")).toBeNull();
    await typeInto(q<HTMLInputElement>("add-ssh-host-command"), "ssh dev@build.example.com -p 2222 -i ~/.ssh/key -J jump");
    const text = (k: string) => q(`add-ssh-host-preview-${k}`)?.textContent;
    expect([text("alias"), text("host"), text("user"), text("port"), text("key"), text("jump")]).toEqual(["build.example.com", "build.example.com", "dev", "2222", "~/.ssh/key", "jump"]);
    expect(q<HTMLButtonElement>("add-ssh-host-submit")!.disabled).toBe(false);
    await typeInto(q<HTMLInputElement>("add-ssh-host-command"), "ssh -X host");
    expect(q("add-ssh-host-invalid")!.textContent).toContain("-X is not supported");
    expect(q("add-ssh-host-preview")).toBeNull();
    expect(q<HTMLButtonElement>("add-ssh-host-submit")!.disabled).toBe(true);
  });

  it("targets are 44 px below md and the dialog is a full-height sheet below sm", async () => {
    const { openDialog } = await setup();
    await openDialog();
    expect(q("add-ssh-host-dialog")!.className).toContain("max-sm:h-dvh");
    for (const id of ["add-ssh-host-submit", "add-ssh-host-cancel", "add-ssh-host-command"]) expect(q(id)!.className).toContain("max-md:h-11");
  });

  it("Add sends the trimmed command, closes the dialog and the new host is the highlighted row of the list", async () => {
    let props!: Awaited<ReturnType<typeof setup>>["props"];
    const onAdd = vi.fn(async (_c: string) => ((props.sides = [local, host("a"), host("build.example.com")]), "ssh:build.example.com"));
    const s = await setup({ onAddSshHost: onAdd, sides: [local, host("a")] });
    props = s.props;
    await s.openDialog();
    await typeInto(q<HTMLInputElement>("add-ssh-host-command"), "  ssh dev@build.example.com -p 2222  ");
    await s.submit();
    expect(onAdd.mock.calls).toEqual([["ssh dev@build.example.com -p 2222"]]);
    expect(q("add-ssh-host-dialog")).toBeNull();
    await settle(80);
    const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="container-row"]')];
    expect(rows.map((x) => [x.textContent!.replace(/\s+/g, " ").trim(), x.getAttribute("aria-selected")])).toEqual([["a Not set up", "false"], ["build.example.com Not set up", "true"]]);
    // The keys of the list (arrows, Enter) work at once: the focus is on the filter, not on the Add button.
    expect(document.activeElement).toBe(q("container-filter"));
  });

  it("a refusal shows its reason inside the dialog and keeps the command for a retry; Cancel closes it", async () => {
    const onAdd = vi.fn(async (_c: string): Promise<string> => {
      throw new Error('The host "box" already exists in the ssh config. Pick another alias.');
    });
    const { openDialog, submit } = await setup({ onAddSshHost: onAdd });
    await openDialog();
    await typeInto(q<HTMLInputElement>("add-ssh-host-command"), "ssh box");
    await submit();
    expect(document.querySelector('[data-testid="add-ssh-host-dialog"] [role="alert"]')!.textContent).toContain("already exists");
    expect(q<HTMLInputElement>("add-ssh-host-command")!.value).toBe("ssh box");
    await typeInto(q<HTMLInputElement>("add-ssh-host-command"), "ssh box2");
    expect(document.querySelector('[data-testid="add-ssh-host-dialog"] [role="alert"]')).toBeNull();
    await click(q("add-ssh-host-cancel"));
    await settle(80);
    expect(q("add-ssh-host-dialog")).toBeNull();
    expect(q("add-ssh-host")).not.toBeNull();
  });

  it("Esc closes only the Add SSH host dialog and returns the focus to its button", async () => {
    const { openDialog } = await setup();
    await openDialog();
    await key(q("add-ssh-host-command"), "Escape");
    await settle(100);
    expect(q("add-ssh-host-dialog")).toBeNull();
    expect(q("open-project-dialog")).not.toBeNull();
    expect(document.activeElement).toBe(q("add-ssh-host"));
  });
});
