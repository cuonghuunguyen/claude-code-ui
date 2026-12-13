<script lang="ts">
  // Status bar under the prompt box: git branch + diff, session token totals, background shells (click: the shells list). Model, context, mode and plan limits live in the prompt toolbar and titlebar.
  import { untrack } from "svelte";
  import type { GitStatus } from "@claude-ui/protocol";
  import { inlineTasksOf, isRunningInline } from "@web/shells.ts";
  import { backgroundTasks, tokens, totals } from "@web/status-totals.ts";
  import type { SessionView } from "@web/store.ts";
  import { AddonStatusContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { phone as phoneRune } from "@/lib/runes/narrow.svelte";
  import Field from "./status-bar-field.svelte";

  interface Props {
    view: SessionView;
    git?: () => Promise<GitStatus | null>;
    onShells?: () => void;
    /** The session's addon status entries (addon name -> text); default: the app's, by `sessionId`. */
    addonStatus?: Record<string, string>;
    sessionId?: string;
  }

  // ponytail: polls git every 5s while shown; a daemon-side watcher if many tabs or big repos make it slow.
  const GIT_POLL_MS = 5_000;

  let { view, git, onShells, addonStatus, sessionId }: Props = $props();

  // Changes of the cwd: on mount, at each session state change (turn end), and every GIT_POLL_MS for edits outside Claude.
  let status = $state<GitStatus | null>(null);
  const on = $derived(!!git);
  $effect(() => {
    if (!on) return;
    void view.state;
    // A new function each parent render (streaming) must not refetch: read it untracked, and only `on` and the state re-run this.
    let live = true;
    const read = () => untrack(() => git)!().then((s) => live && (status = s), () => {});
    read();
    const timer = setInterval(() => document.visibilityState === "visible" && read(), GIT_POLL_MS);
    return () => ((live = false), clearInterval(timer));
  });

  const sum = $derived(totals(view));
  const inline = $derived(inlineTasksOf(view).filter(isRunningInline).length);
  const tasks = $derived(backgroundTasks(view, inline));
  // Phone (below sm): one short row. The token totals are in the context ring's breakdown (GH-166).
  const phone = phoneRune();
  const tokensShown = $derived(sum && !phone.current);
  // No field has data (outside a git repo before the first turn): no row.
  const fromApp = AddonStatusContext.get();
  const entries = $derived(Object.entries(addonStatus ?? (sessionId ? fromApp.current[sessionId] : undefined) ?? {}));
</script>

{#if status || tokensShown || tasks || entries.length}
  <div data-testid="status-bar" data-part="status-bar" class="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-1 text-muted-foreground text-xs tabular-nums max-sm:flex-nowrap max-sm:overflow-hidden max-sm:whitespace-nowrap">
    {#if status}
      <Field field="branch">{status.branch}</Field>
      <Field field="diff">(<span class="text-success">+{status.added}</span>,<span class="text-destructive">-{status.removed}</span>)</Field>
    {/if}
    {#if tokensShown && sum}
      <Field field="in">{t("app.status.in", { tokens: tokens(sum.input) })}</Field>
      <Field field="out">{t("app.status.out", { tokens: tokens(sum.output) })}</Field>
      <Field field="cached">{t("app.status.cached", { tokens: tokens(sum.cached) })}</Field>
    {/if}
    {#each entries as [name, text] (name)}
      <Field field={`addon-${name}`}><span class="max-w-48 truncate" title={`${name}: ${text}`} data-testid={`addon-status-${name}`}>{text}</span></Field>
    {/each}
    {#if tasks > 0}
      <Field field="shells" label={t(inline ? "app.status.tasksLabel" : "app.status.shellsLabel")} onOpen={onShells}>{t(inline ? "app.status.tasks" : "app.status.shells", { count: tasks })}</Field>
    {/if}
    <!-- The count as one phrase; a status region outside the button keeps the button's accessible name its visible text (WCAG 2.5.3). -->
    {#if inline > 0}
      <span role="status" aria-atomic="true" class="sr-only">{t("app.status.tasksRunning", { count: tasks })}</span>
    {/if}
  </div>
{/if}
