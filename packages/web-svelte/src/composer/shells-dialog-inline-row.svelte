<script lang="ts">
  import SquareIcon from "@lucide/svelte/icons/square";
  import type { Engine } from "@claude-ui/protocol";
  import { duration } from "@web/duration.ts";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { runMeta } from "@web/run-meta.ts";
  import { inlineStatus, isRunningInline, type InlineTask } from "@web/shells.ts";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { ROW } from "./shells-dialog.types.ts";

  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

  /** One background inline run: the row shows it in the conversation, Stop (running only) asks first. */
  type Props = {
    task: InlineTask;
    /** Who is told of a stopped run. */
    engine: Engine;
    stop?: (toolUseId: string) => Promise<unknown>;
    show?: (toolUseId: string) => void;
  };
  let { task, engine, stop, show }: Props = $props();
  let confirm = $state(false);
  let stopping = $state(false);
  let error = $state<string>();
  // The run this dialog stopped: the model gets no turn for it, it is told with the next message.
  let told = $state(false);
  const running = $derived(isRunningInline(task));
  // Stopping ends when the run leaves running (the daemon's final result) or the request fails.
  $effect(() => {
    if (!running) stopping = false;
  });
  const out = $derived(task.out);
  const meta = $derived(runMeta({ model: out?.model, turns: out?.turns !== undefined ? { used: out.turns } : undefined, usage: out?.tokens }));
  const time = $derived(out?.durationMs !== undefined ? duration(out.durationMs) : undefined);
  const title = $derived(task.title || t("session.run.inlineTask"));
</script>

<li data-testid="inline-row" data-status={task.status} class="flex flex-col">
  <div class="flex items-center gap-1">
    <button type="button" data-testid="inline-show" class="{ROW} min-w-0 flex-1" onclick={() => show?.(task.call.toolUseId)}>
      <span class="flex min-w-0 flex-1 flex-col text-sm">
        <span data-testid="inline-title" class="[overflow-wrap:anywhere] max-md:line-clamp-3 md:truncate">
          {title}
        </span>
        <span class="text-muted-foreground text-xs">{inlineStatus(task.status)}</span>
        {#if meta}<span class="text-muted-foreground text-xs tabular-nums [overflow-wrap:anywhere]">{meta}</span>{/if}
      </span>
      {#if time}<span class="shrink-0 text-muted-foreground text-xs tabular-nums">{time}</span>{/if}
    </button>
    {#if running && stop}
      <button
        type="button"
        data-testid="inline-stop"
        aria-label={t("files.inline.stop") + ": " + title}
        title={t("files.inline.stop")}
        disabled={stopping}
        class="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50 max-md:size-11 pointer-coarse:size-11"
        onclick={() => (confirm = true)}
      >
        <SquareIcon aria-hidden="true" class="size-3.5" />
      </button>
    {/if}
  </div>
  {#if !running && told}
    <span data-testid="inline-told" class="px-2 pb-1 text-muted-foreground text-xs">
      {t("files.inline.told", { engine: ENGINE_NAME[engine] })}
    </span>
  {/if}
  {#if error}<Banner kind="error">{t("files.inline.stopFailed", { error })}</Banner>{/if}
  {#if stop}
    <ConfirmDialog
      open={confirm}
      title={t("files.inline.stopTitle")}
      description={t("files.inline.stopBody", { title, engine: ENGINE_NAME[engine] })}
      confirm={t("files.inline.stop")}
      destructive
      testId="inline-stop"
      onCancel={() => (confirm = false)}
      onConfirm={() => {
        confirm = false;
        stopping = true;
        error = undefined;
        stop(task.call.toolUseId).then(
          () => (told = true),
          (e) => ((stopping = false), (error = message(e))),
        );
      }}
    />
  {/if}
</li>
