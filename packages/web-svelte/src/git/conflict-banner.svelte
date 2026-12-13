<script lang="ts">
  // Conflict banner of the Changes tab (docs/spec.md "Layout"): an unfinished merge, rebase, cherry-pick, revert or am, or unmerged files
  // alone. Shows the conflicted files; Resolve with Claude fills the prompt box (never sends), Continue and Abort run in the daemon.
  import GitMergeIcon from "@lucide/svelte/icons/git-merge";
  import type { GitOperation } from "@claude-ui/protocol";
  import type { connect } from "@web/client.ts";
  import { ofRepo } from "@web/git-branch-menu-text.ts";
  import { runRemoteOp } from "@web/git-remote-ops.ts";
  import { joinPath } from "@web/paths.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { remoteOp } from "@/lib/runes/git-remote-ops.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  type Client = ReturnType<typeof connect>;
  const SHOWN = 10;
  /** The prompt "Resolve with Claude" inserts: the conflicted files (at most 50) and what Claude must not do. */
  const PROMPT_FILES = 50;

  type Props = {
    client: Client;
    /** The repository the operation belongs to. */
    cwd: string;
    exact?: boolean;
    operation: GitOperation;
    repoName?: string;
    /** Opens a conflicted file (absolute path). */
    onOpen: (path: string) => void;
    /** Gets the prompt text; absent: no Resolve button (the popup viewer has no prompt box). */
    onResolve?: (prompt: string) => void;
  };
  let { client, cwd, exact, operation, repoName, onOpen, onResolve }: Props = $props();

  const op = remoteOp(() => cwd);
  let abort = $state(false);
  const kind = $derived(operation.kind);
  const conflicted = $derived(operation.conflicted);
  const busy = $derived(op.current.running !== undefined);
  const of = (x: string) => ofRepo(x, repoName);
  const ex = $derived(exact ? { exact: true as const } : {});
  const resolve = () =>
    onResolve?.(
      t(kind === "conflict" ? "files.changes.resolvePromptConflict" : "files.changes.resolvePrompt", {
        kind,
        repo: cwd,
        files: conflicted.slice(0, PROMPT_FILES).join(", ") + (conflicted.length > PROMPT_FILES ? ` (+${conflicted.length - PROMPT_FILES})` : ""),
      }),
    );
  const next = () =>
    void runRemoteOp(
      client,
      { type: "git.continue", cwd, kind, ...ex },
      (r) => of(r.written?.operation ? t("files.changes.opStopped", { kind: r.written.operation.kind }) : kind === "conflict" ? t("files.changes.opMarked") : t("files.changes.opContinued", { kind })),
      of(kind === "conflict" ? t("files.changes.opMarking") : t("files.changes.opContinuing", { kind })),
    );
  const doAbort = () => {
    abort = false;
    runRemoteOp(client, { type: "git.abort", cwd, kind, ...ex }, of(t("files.changes.opAborted", { kind })), of(t("files.changes.opAborting", { kind })));
  };
  const btn = "max-md:h-11";
</script>

<div role="status" class="flex shrink-0 flex-col gap-2 border-b bg-secondary/40 px-3 py-2" data-testid="conflict-banner" data-kind={kind}>
  <div class="flex items-center gap-2 font-medium text-sm">
    <GitMergeIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <span data-testid="conflict-title">{t(`files.changes.op.${kind}`)}</span>
  </div>
  {#if conflicted.length > 0}
    <ul class="flex flex-wrap gap-1" data-testid="conflict-files">
      {#each conflicted.slice(0, SHOWN) as f (f)}
        <li class="min-w-0 max-w-full">
          <Button size="sm" variant="ghost" class="h-7 max-w-full justify-start px-2 font-mono text-xs max-md:h-11" title={t("files.changes.opOpen", { path: f })} onclick={() => onOpen(joinPath(cwd, f))}>
            <span class="truncate">{f}</span>
          </Button>
        </li>
      {/each}
      {#if conflicted.length > SHOWN}<li class="self-center text-muted-foreground text-xs">{t("files.changes.opMore", { count: conflicted.length - SHOWN })}</li>{/if}
    </ul>
  {/if}
  <div class="flex flex-wrap items-center gap-2">
    {#if conflicted.length > 0 && onResolve}
      <Button size="sm" variant="outline" class={btn} disabled={busy} onclick={resolve} data-testid="conflict-resolve">
        {t("files.changes.resolveWithClaude")}
      </Button>
    {/if}
    <div class="ml-auto flex items-center gap-2">
      <Button size="sm" variant="outline" class={btn} disabled={busy} onclick={() => (abort = true)} data-testid="conflict-abort">
        {t("files.changes.opAbort")}
      </Button>
      <Button size="sm" class={btn} disabled={busy} onclick={next} data-testid="conflict-continue">
        {kind === "conflict" ? t("files.changes.opMarkResolved") : t("files.changes.opContinue")}
      </Button>
    </div>
  </div>
  <ConfirmDialog
    open={abort}
    title={t("files.changes.opAbortTitle", { kind })}
    description={kind === "conflict" ? t("files.changes.opAbortConflictText") : t("files.changes.opAbortText", { kind })}
    confirm={t("files.changes.opAbort")}
    destructive
    onConfirm={doAbort}
    onCancel={() => (abort = false)}
    testId="conflict-abort"
  />
</div>
