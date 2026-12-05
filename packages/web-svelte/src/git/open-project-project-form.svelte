<script lang="ts">
  // The footer of the New project and Clone dialogs: name, git init (new), the target path, progress and Cancel (clone), the daemon's refusal, and the button.
  import { cn } from "@web/lib/utils";
  import { withSep } from "@web/paths.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { FIELD, type ProjectMode } from "./open-project.types.ts";
  import type { ProjectFormState } from "./open-project-form.svelte.ts";

  let { mode, form, parent, side, sideLabel = "" }: { mode: ProjectMode; form: ProjectFormState; parent: string | undefined; side?: string; sideLabel?: string } = $props();
  const run = $derived(form.run);
  const running = $derived(form.running);
  const target = $derived(parent && form.name.trim() ? `${withSep(parent)}${form.name.trim()}` : undefined);
  const bad = $derived(form.touched.name && !form.name.trim());
  const empty = $derived(!form.name.trim() || (mode === "clone" && !form.url.trim()));
  const percent = $derived(run?.progress?.percent);
</script>

<form
  class="flex shrink-0 flex-col gap-2 border-t px-4 py-3"
  onsubmit={(e) => {
    e.preventDefault();
    if (parent && !running) void form.submit(parent, side, sideLabel);
  }}
  data-testid="project-form"
>
  <label class="flex flex-col gap-1 text-muted-foreground text-xs">
    {t("sidebar.op.nameLabel")}
    <input
      bind:this={form.nameRef}
      type="text"
      autocomplete="off"
      autocapitalize="none"
      spellcheck={false}
      value={form.name}
      readonly={running}
      oninput={(e) => (form.name = e.currentTarget.value)}
      onblur={() => form.touch("name")}
      aria-invalid={bad || undefined}
      aria-describedby={bad ? "project-name-error" : undefined}
      class={FIELD}
      data-testid="project-name"
    />
  </label>
  {#if bad}
    <p id="project-name-error" class="text-destructive text-xs">{t("sidebar.op.nameRequired")}</p>
  {/if}
  {#if mode === "new"}
    <label class="flex min-h-6 items-center gap-2 text-sm max-md:min-h-11">
      <input type="checkbox" checked={form.gitInit} onchange={(e) => (form.gitInit = e.currentTarget.checked)} class="size-4 accent-primary" data-testid="project-git-init" />
      {t("sidebar.op.gitInit")}
    </label>
  {/if}
  <p class="min-w-0 truncate text-muted-foreground text-xs" title={target} data-testid="project-target">
    {target ? t("sidebar.op.willCreate", { path: target }) : t("sidebar.op.pickParent")}
  </p>
  {#if running}
    <div class="flex flex-col gap-1" data-testid="clone-progress" role="status">
      <div role="progressbar" aria-label={t("sidebar.op.cloning", { name: form.name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} class="h-1.5 overflow-hidden rounded-full bg-secondary">
        <div class={cn("h-full rounded-full bg-primary", percent === undefined && "w-1/3 animate-pulse")} style={percent === undefined ? undefined : `width: ${percent}%`}></div>
      </div>
      <p class="truncate text-muted-foreground text-xs" title={run?.progress?.line}>{run?.progress?.line ?? t("sidebar.op.cloning", { name: form.name })}</p>
    </div>
  {/if}
  {#if form.error}
    <p role="alert" class="max-h-[min(6rem,20dvh)] select-text overflow-y-auto text-destructive text-sm [overflow-wrap:anywhere]" data-testid="project-error">{form.error}</p>
  {/if}
  <div class="flex justify-end gap-2">
    {#if running}
      <Button type="button" size="sm" variant="outline" disabled={run?.cancelling} onclick={form.cancel} data-testid="clone-cancel" class="max-md:h-11">{t("sidebar.op.cancelClone")}</Button>
    {/if}
    {#if !running}
      <Button type="submit" size="sm" disabled={!parent || empty} data-testid="project-submit" class="max-md:h-11">{mode === "new" ? t("sidebar.op.create") : t("sidebar.op.cloneAction")}</Button>
    {/if}
  </div>
</form>
