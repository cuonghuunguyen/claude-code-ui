<script lang="ts">
  import { LABEL_EMOJI_MAX, LABEL_NAME_MAX, type Workspace, type Worktree } from "@claude-ui/protocol";
  import { trapTab } from "@web/focus-trap.ts";
  import { projectName } from "@web/tabs.ts";
  import { saveCheck } from "@web/workspace-check.ts";
  import { memberOf } from "@web/workspaces.ts";
  import { Button } from "@/components/ui/button";
  import { DialogBackdrop, DialogPopup, DialogPortal, DialogTitle } from "@/components/ui/dialog";
  import { focusOnMount } from "@/lib/focus-on-mount";
  import { t } from "@/lib/runes/i18n.svelte";
  import ProjectAvatar from "./tabs-bar-project-avatar.svelte";

  type Props = {
    workspace?: Workspace;
    list: Workspace[];
    projects: string[];
    worktrees?: Record<string, Worktree[]>;
    preticked: string[];
    sideOf?: (cwd: string) => string | undefined;
    onSave: (w: Workspace) => Promise<void>;
    onDelete?: () => void;
    onClose: () => void;
    /** Where the focus goes on close: the menu item that opened the dialog is gone. */
    finalFocus?: () => HTMLElement | boolean | null;
  };
  let { workspace, list, projects, worktrees = {}, preticked, sideOf, onSave, onDelete, onClose, finalFocus }: Props = $props();

  const INPUT = "h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
  const covers = (rows: string[], cwd: string) => memberOf({ id: "", name: "", projects: rows }, cwd, worktrees);

  // Undefined = not typed: the field follows the saved workspace, which another client may change while the dialog is open.
  let nameEdit = $state<string>();
  let iconEdit = $state<string>();
  const name = $derived(nameEdit ?? workspace?.name ?? "");
  const icon = $derived(iconEdit ?? workspace?.icon ?? "");
  // Only what the user changed: the saved list and the rows may change while the dialog is open (another client, a Side that comes back).
  let changed = $state.raw<ReadonlyMap<string, boolean>>(new Map());
  const ticked = $derived(new Set(projects.filter((p) => changed.get(p) ?? (workspace ? memberOf(workspace, p, worktrees) : preticked.includes(p)))));
  let filter = $state("");
  let error = $state("");
  let busy = $state(false);
  let nameEl = $state<HTMLInputElement>();
  const rows = $derived(projects.filter((p) => !filter.trim() || `${projectName(p)} ${p}`.toLowerCase().includes(filter.trim().toLowerCase())));

  const tick = (cwd: string, on: boolean) => (changed = new Map([...changed, [cwd, on]]));

  /** The saved members less the unticked rows, and the other ticked rows. A member without a row stays. */
  function members() {
    const off = projects.filter((p) => changed.get(p) === false);
    const kept = (workspace?.projects ?? []).filter((p) => !covers(off, p));
    return [...kept, ...projects.filter((p) => ticked.has(p) && !covers(kept, p))];
  }

  async function save() {
    const problem = saveCheck(list, { id: workspace?.id, name });
    if (problem) {
      error = t(problem === "name" ? "workspace.errorName" : "workspace.errorDuplicate");
      nameEl?.focus();
      return;
    }
    busy = true;
    try {
      // Not crypto.randomUUID: a plain-http LAN page has none.
      const id = workspace?.id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      await onSave({ id, name: name.trim(), ...(icon.trim() ? { icon: icon.trim() } : {}), projects: members() });
      onClose();
    } catch (e) {
      error = (e as Error).message;
      busy = false;
    }
  }
</script>

<DialogPortal>
  <DialogBackdrop class="fixed inset-0 z-50 bg-overlay" />
  <DialogPopup
    {finalFocus}
    onkeydown={trapTab}
    class="-translate-x-1/2 fixed top-[max(48px,calc((100dvh-560px)/2))] left-1/2 z-50 flex max-h-[min(100dvh-96px,640px)] w-[min(100vw-24px,420px)] flex-col rounded-2xl border bg-card text-foreground shadow-floating outline-none max-sm:top-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-screen max-sm:rounded-none"
    data-testid="workspace-dialog"
    aria-modal="true"
  >
    <div class="px-4 pt-4 pb-2">
      <DialogTitle class="break-words font-medium text-[15px] tracking-[-0.13px] [overflow-wrap:anywhere]">{(workspace ? t("workspace.edit", { name: workspace.name }) : t("workspace.new")).replace(/…$/, "")}</DialogTitle>
    </div>
    <form class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-2" id="workspace-form" onsubmit={(e) => (e.preventDefault(), !busy && void save())}>
      <label class="flex flex-col gap-1 text-sm">
        {t("workspace.name")}
        <input bind:this={nameEl} bind:value={() => name, (v) => (nameEdit = v)} maxlength={LABEL_NAME_MAX} {@attach focusOnMount} class={INPUT} aria-invalid={!!error} data-testid="workspace-name" />
      </label>
      {#if error}
        <p role="alert" class="text-destructive text-sm" data-testid="workspace-error">{error}</p>
      {/if}
      <label class="flex flex-col gap-1 text-sm">
        {t("workspace.icon")}
        <input bind:value={() => icon, (v) => (iconEdit = v)} maxlength={LABEL_EMOJI_MAX} class={INPUT} data-testid="workspace-icon" />
      </label>
      <fieldset class="flex min-w-0 flex-col gap-1">
        <legend class="pb-1 text-sm">{t("workspace.projects")}</legend>
        {#if projects.length >= 8}
          <input bind:value={filter} aria-label={t("workspace.filter")} placeholder={t("workspace.filter")} class={INPUT} data-testid="workspace-filter" />
        {/if}
        {#each rows as cwd (cwd)}
          <label class="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-1 text-sm hover:bg-accent max-md:min-h-11" data-testid="workspace-project" data-cwd={cwd}>
            <input type="checkbox" class="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-ring" checked={ticked.has(cwd)} onchange={(e) => tick(cwd, e.currentTarget.checked)} />
            <ProjectAvatar {cwd} />
            <span class="flex min-w-0 flex-col">
              <span class="truncate">{projectName(cwd)}</span>
              <span class="truncate text-muted-foreground text-xs">{cwd}{sideOf?.(cwd) ? ` · ${sideOf(cwd)}` : ""}</span>
            </span>
          </label>
        {/each}
        <p class="text-muted-foreground text-xs" data-testid="workspace-count">{t("workspace.selected", { count: ticked.size })}</p>
      </fieldset>
    </form>
    <div class="flex flex-wrap justify-between gap-2 border-t px-4 py-3">
      {#if onDelete}
        <Button variant="ghost" type="button" disabled={busy} onclick={onDelete} class="text-destructive max-md:h-11" data-testid="workspace-delete">{t("workspace.delete")}</Button>
      {/if}
      <div class="ml-auto flex gap-2">
        <Button variant="ghost" type="button" onclick={onClose} class="max-md:h-11" data-testid="workspace-cancel">{t("label.cancel")}</Button>
        <Button type="submit" form="workspace-form" disabled={busy} class="max-md:h-11" data-testid="workspace-save">{t("label.save")}</Button>
      </div>
    </div>
  </DialogPopup>
</DialogPortal>
