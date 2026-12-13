<script lang="ts">
  import { LOCAL_SIDE, type SideInfo } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { saveLabel } from "@web/labels.ts";
  import { sideStatus, sideTitle } from "@web/side-info.ts";
  import { cn } from "@web/lib/utils";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import LabelIcon from "@/components/app/label-icon.svelte";
  import Switch from "@/components/app/switch.svelte";
  import { labels } from "@/lib/runes/labels.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import LabelDialog from "./label-dialog.svelte";

  /** The Sides group: per WSL distro and container, "Start with Claude UI" and "Update automatically" (daemon side.prefs); every machine incl. this one has a custom name and icon. */
  let { sides, request, onError }: { sides: SideInfo[]; request: <T>(msg: Request) => Promise<T>; onError: (m: string) => void } = $props();
  const labelsRune = labels();
  const names = $derived(labelsRune.current.sides);
  let editing = $state<SideInfo>();
  const rows = $derived(sides.filter((x) => x.id !== LOCAL_SIDE));
  const set = (side: string, patch: { start?: boolean; update?: boolean }) => void request({ type: "side.prefs", side, ...patch }).catch((e: Error) => onError(e.message));
  const dotOf = (state: SideInfo["state"]) => (state === "ready" ? "bg-success" : state === "starting" || state === "reconnecting" ? "animate-pulse bg-warning motion-reduce:animate-none" : state === "error" ? "bg-destructive" : "bg-muted-foreground/40");
</script>

<section aria-labelledby="settings-sides" class="flex flex-col" data-testid="settings-sides">
  <h3 id="settings-sides" class="pb-1 font-medium text-[13px] text-muted-foreground">
    {t("settings.sides.title")}
  </h3>
  {#if rows.length}
    <div aria-hidden="true" class="grid grid-cols-[1fr_5.5rem_5.5rem] gap-3 border-t pt-2 pb-1 text-center text-muted-foreground text-xs">
      <span></span>
      <span>{t("settings.sides.colStart")}</span>
      <span>{t("settings.sides.colUpdate")}</span>
    </div>
  {/if}
  {#each sides as r (r.id)}
    {@const local = r.id === LOCAL_SIDE}
    {@const title = sideTitle(r, names)}
    {@const st = local ? undefined : sideStatus(r)}
    {@const status = local ? "" : r.state === "ready" ? (r.updatePending ? t("side.updatePending") : t("settings.sides.running")) : (st?.text ?? "")}
    {@const sub = title !== r.label ? [r.label, status].filter(Boolean).join(" · ") : status}
    {@const icon = names[r.id]?.icon}
    <div class={cn("grid items-center gap-3 border-t py-2 max-md:min-h-11", local && !rows.length ? "grid-cols-1" : "grid-cols-[1fr_5.5rem_5.5rem]")} data-testid="settings-side-{r.id}">
      <div class="flex min-w-0 items-start gap-2">
        {#if local}<span aria-hidden="true" class="mt-1.5 size-2 shrink-0"></span>{:else}<span aria-hidden="true" class={cn("mt-1.5 size-2 shrink-0 rounded-full", dotOf(r.state))}></span>{/if}
        {#if icon}<LabelIcon {icon} class="mt-0.5 size-4 text-[13px]" />{/if}
        <div class="min-w-0 flex-1">
          <span class="block truncate text-sm" {title} data-testid="settings-side-name">{title}</span>
          {#if sub}<span class={cn("block break-words text-xs", r.state === "error" ? "text-destructive" : "text-muted-foreground")}>{sub}</span>{/if}
          {#if !local && r.state !== "ready" && st?.action === "retry"}
            <button type="button" onclick={() => void request({ type: "side.start", side: r.id }).catch((e: Error) => onError(e.message))} class="mt-1 h-6 rounded-md border px-2 text-foreground text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-side-retry-{r.id}">
              {t("side.retry")}
            </button>
          {/if}
          {#if !local && st?.action === "updateRemote"}
            <button type="button" onclick={() => void request({ type: "side.updateRemote", side: r.id }).catch((e: Error) => onError(e.message))} class="mt-1 h-6 rounded-md border px-2 text-foreground text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-side-update-remote-{r.id}">
              {t("side.update")}
            </button>
          {/if}
        </div>
        <button type="button" aria-label={t("settings.sides.edit", { name: title })} title={t("sidebar.menu.rename")} onclick={() => (editing = r)} class="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:size-11" data-testid="settings-side-edit-{r.id}">
          <PencilIcon class="size-3.5" />
        </button>
      </div>
      {#if !local}
        <div class="flex justify-center">
          <Switch on={!!r.autoStart} label={t("settings.sides.startLabel", { name: title })} held={false} onToggle={(on) => set(r.id, { start: on })} title={t("settings.sides.start")} testId="settings-side-start-{r.id}" />
        </div>
        <div class="flex justify-center">
          <Switch on={r.autoUpdate !== false} label={t("settings.sides.updateLabel", { name: title })} held={!r.autoStart} onToggle={(on) => set(r.id, { update: on })} title={r.autoStart ? t("settings.sides.update") : t("settings.sides.needsStart")} testId="settings-side-update-{r.id}" />
        </div>
      {/if}
    </div>
  {/each}
  {#if !rows.length}<p class="border-t py-2 text-muted-foreground text-sm">{t("settings.sides.empty")}</p>{/if}
  <p class="pt-1 text-muted-foreground text-xs">{t("settings.sides.hint")}</p>
  <LabelDialog
    open={!!editing}
    title={t("label.machineTitle", { name: editing ? sideTitle(editing, names) : "" })}
    fallbackName={editing?.label ?? ""}
    label={editing && Object.hasOwn(names, editing.id) ? names[editing.id] : undefined}
    onSave={(l) => saveLabel(request, "sides", editing!.id, l)}
    onClose={() => (editing = undefined)}
  />
</section>
