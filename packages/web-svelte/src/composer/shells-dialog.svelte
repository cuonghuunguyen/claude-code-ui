<script lang="ts">
  // Shells list (Claude Code /tasks): the session's background shells; one shell's output (live while it runs) and Kill.
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import type { Engine, ShellOutputResult } from "@claude-ui/protocol";
  import { duration } from "@web/duration.ts";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { inlineTasksOf, isRunningShell, shellInput, shellsOf, shellStatus, type Shell } from "@web/shells.ts";
  import type { SessionView } from "@web/store.ts";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import ToolBody from "@/transcript/tool-card-tool-body.svelte";
  import InlineRow from "./shells-dialog-inline-row.svelte";
  import Output from "./shells-dialog-output.svelte";
  import { ROW } from "./shells-dialog.types.ts";

  type Props = {
    open: boolean;
    view?: SessionView;
    /** The session's engine: who is told of a stopped shell or inline run. */
    engine?: Engine;
    onClose: () => void;
    output: (toolUseId: string) => Promise<ShellOutputResult>;
    kill: (toolUseId: string) => Promise<unknown>;
    /** Stops a background inline run (`session.stopSubagent`); without it a run has no Stop. */
    stopRun?: (toolUseId: string) => Promise<unknown>;
    /** Row click: the conversation shows the run's card. */
    showRun?: (toolUseId: string) => void;
  };
  let { open, view, output, kill, stopRun, showRun, onClose, engine = "claude" }: Props = $props();

  const label = (c: Shell) => shellInput(c).description || shellInput(c).command || "Bash";
  const runTime = (c: Shell, at: number) => (c.startedAt === undefined ? undefined : duration((c.endedAt ?? at) - c.startedAt));
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

  let selected = $state<string>();
  let confirm = $state(false);
  let killing = $state(false);
  let killError = $state<string>();
  // The shells this dialog killed: the CLI starts no turn for a killed shell, the model is told with the next message.
  let told = $state<string[]>([]);
  const shells = $derived(view ? shellsOf(view) : []);
  const inline = $derived(view ? inlineTasksOf(view) : []);
  const call = $derived(shells.find((c) => c.toolUseId === selected));
  // Now, re-read every second while a shell runs: running durations count up.
  const live = $derived(open && shells.some(isRunningShell));
  let now = $state(Date.now());
  $effect(() => {
    if (!live) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
  $effect(() => {
    if (open) return;
    selected = undefined;
    confirm = false;
  });
  const running = $derived(!!call && isRunningShell(call));
  // Killing ends when the part leaves running (the CLI's notification) or the request fails.
  $effect(() => {
    if (!running) killing = false;
  });
  const select = (id?: string) => ((selected = id), (killing = false), (killError = undefined));
</script>

<ConfigDialog title={t("files.shell.title")} {open} {onClose} testId="shells-dialog">
  {#if !call && !shells.length && !inline.length}
    <p data-testid="shells-empty" class="text-muted-foreground text-sm">
      {t("files.shell.empty")}
    </p>
  {/if}
  {#if !call && shells.length > 0 && inline.length > 0}<h3 class="px-2 pt-1 font-medium text-muted-foreground text-xs">{t("files.shell.sectionShells")}</h3>{/if}
  {#if !call && shells.length > 0}
    <ul class="flex flex-col gap-0.5">
      {#each shells as c (c.id)}
        {@const input = shellInput(c)}
        {@const time = runTime(c, now)}
        <li>
          <button type="button" data-testid="shell-row" data-status={c.status} class={ROW} onclick={() => select(c.toolUseId)}>
            <span class="flex min-w-0 flex-1 flex-col text-sm" title={input.command}>
              <span class="truncate">{label(c)}</span>
              {#if input.description}<code class="truncate text-muted-foreground text-xs">{input.command}</code>{/if}
              <span class="text-muted-foreground text-xs">
                {shellStatus(c.status)}{#if c.exitCode !== undefined}{` · ${t("files.shell.exit", { code: c.exitCode })}`}{/if}
              </span>
            </span>
            {#if time}<span class="shrink-0 text-muted-foreground text-xs tabular-nums">{time}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if !call && inline.length > 0}
    <section class="flex flex-col gap-1">
      <h3 class="px-2 pt-1 font-medium text-muted-foreground text-xs">{t("files.inline.section")}</h3>
      <ul class="flex flex-col gap-0.5">
        {#each inline as task (task.call.id)}
          <InlineRow {task} {engine} stop={stopRun} show={showRun} />
        {/each}
      </ul>
    </section>
  {/if}
  {#if selected && !call}
    <Button variant="ghost" onclick={() => select(undefined)}>
      {t("files.shell.back")}
    </Button>
    <p class="text-muted-foreground text-sm">{t("files.shell.gone")}</p>
  {/if}
  {#if call}
    <div class="flex items-center gap-2">
      <button
        type="button"
        aria-label={t("files.shell.back")}
        class="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:size-11"
        onclick={() => select(undefined)}
      >
        <ArrowLeftIcon aria-hidden="true" class="size-4" />
      </button>
      <span class="min-w-0 flex-1 truncate font-medium text-sm">{label(call)}</span>
      {#if running}
        <Button variant="destructive" data-testid="shell-kill" disabled={killing} class="max-md:h-11" onclick={() => (confirm = true)}>
          {killing ? t("files.shell.killing") : t("files.shell.kill")}
        </Button>
      {/if}
    </div>
    <div data-testid="shell-meta" class="text-muted-foreground text-xs tabular-nums">
      {shellStatus(call.status)}{#if call.exitCode !== undefined}{` · ${t("files.shell.exitCode", { code: call.exitCode })}`}{/if}{#if runTime(call, now)}{` · ${runTime(call, now)}`}{/if}
      {#if !running && told.includes(call.toolUseId)}
        <span data-testid="shell-told" class="block">
          {t("files.shell.told", { engine: ENGINE_NAME[engine] })}
        </span>
      {/if}
    </div>
    {#if killError}<Banner kind="error">{t("files.shell.killFailed", { error: killError })}</Banner>{/if}
    {#if call.text !== undefined}
      <!-- A bash mode shell: the card's own output, live through the part (no file read). -->
      <div data-testid="shell-output">
        <ToolBody {call} result={call.text ? { type: "tool_result", id: `${call.id}:result`, toolUseId: call.toolUseId, output: call.text, isError: call.status === "error" } : undefined} tail />
      </div>
    {:else}
      <Output {call} {output} />
    {/if}
    <ConfirmDialog
      open={confirm}
      title={t("files.shell.killTitle")}
      description={t("files.shell.killBody", { command: shellInput(call).command ?? "", engine: ENGINE_NAME[engine] })}
      confirm={t("files.shell.kill")}
      destructive
      testId="shell-kill"
      onCancel={() => (confirm = false)}
      onConfirm={() => {
        confirm = false;
        killing = true;
        killError = undefined;
        const id = call.toolUseId;
        kill(id).then(
          () => (told = [...told, id]),
          (e) => ((killing = false), (killError = message(e))),
        );
      }}
    />
  {/if}
</ConfigDialog>
