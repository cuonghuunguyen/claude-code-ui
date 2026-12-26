<script lang="ts">
  // Commit box of the Changes tab, Uncommitted mode (docs/spec.md "Layout"): the message, Amend, Commit and Commit and Push of the checked files.
  import { untrack } from "svelte";
  import SparklesIcon from "@lucide/svelte/icons/sparkles";
  import SquareIcon from "@lucide/svelte/icons/square";
  import type { GitBranchInfo, GitBranchResult, GitCommitMessageResult, GitCommitResult, GitLogResult } from "@claude-ui/protocol";
  import type { connect } from "@web/client.ts";
  import { COMMIT_ASK_EVENT, takeCommitAsk } from "@web/commit-ask.ts";
  import { commitGeneratorOf } from "@web/commit-generator.ts";
  import { commitPaths } from "@web/git-changes.ts";
  import { engineName } from "@web/engine-name.ts";
  import { ofRepo } from "@web/git-branch-menu-text.ts";
  import { runRemoteOp } from "@web/git-remote-ops.ts";
  import { cn } from "@web/lib/utils";
  import { askSettings } from "@web/settings-group.ts";
  import { IS_MAC } from "@web/shortcuts.ts";
  import { Button } from "@/components/ui/button";
  import { commitGeneratorState } from "@/lib/runes/commit-generator.svelte";
  import { remoteOp } from "@/lib/runes/git-remote-ops.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import BranchDialog from "./git-branch-menu-branch-dialog.svelte";

  // Keys scoped to the box: Mod+Enter commit, Alt+M amend (IntelliJ). The app keys Commit and Push are in shortcuts.ts.
  const KEYS = IS_MAC ? { commit: "⌘↩", amend: "⌥M" } : { commit: "Ctrl+Enter", amend: "Alt+M" };

  type Client = ReturnType<typeof connect>;
  type Row = { path: string; rel?: string; oldPath?: string; nested?: unknown; dirtyOnly?: boolean };

  type Props = {
    client: Client;
    /** The repository the commit goes to. */
    cwd: string;
    exact?: boolean;
    repoName?: string;
    /** The project folder: the key of the per-project commit message instruction. */
    project?: string;
    /** Every listed row that can have a checkbox. */
    rows: Row[];
    /** Checked rows, by `path`. */
    checked: ReadonlySet<string>;
    onChecked: (next: Set<string>) => void;
    /** HEAD's full hash (`git.diff` `base`); none before the first commit: no Amend. */
    base?: string;
    /** After a successful commit (the file tree and the status refresh). */
    onCommitted?: () => void;
    /** Rollback of the checked rows' paths (the panel opens the dialog). */
    onRollback?: (paths: string[]) => void;
  };
  let { client, cwd, exact, repoName, project, rows, checked, onChecked, base, onCommitted, onRollback }: Props = $props();

  const op = remoteOp(() => cwd);
  const running = $derived(op.current.running);
  let message = $state("");
  let amend = $state(false);
  // What the user typed before Amend replaced it with HEAD's message.
  let typed = "";
  let push = $state<GitBranchInfo>();
  let gen = 0;
  // Claude is writing the message: the box is read-only, so a reply never replaces text typed meanwhile.
  let writing = $state(false);
  let writeError = $state("");
  let write = 0;
  // GH-984: the engine of this Project and whether OpenCode has no model (the daemon says so too: settings here may be stale).
  const generator = commitGeneratorState();
  const eff = $derived(commitGeneratorOf(generator.current, project ?? cwd));
  let refused = $state(false);
  const noModel = $derived((eff.engine === "opencode" && !eff.openCodeModel) || refused);
  // Named after the reply: the OpenCode fallback (not the chosen engine) and Codex.
  let writtenBy = $state<string>();
  $effect(() => {
    void [eff.engine, eff.openCodeModel, cwd];
    refused = false;
  });
  /** The cwd of the running generation: a cancel goes to the Side that runs it, and `cwd` may have changed since. */
  let writingNow: string | undefined;
  const paths = $derived(commitPaths(rows, checked));
  const busy = $derived(running !== undefined);
  const ready = $derived(!busy && !writing && !!message.trim() && (paths.length > 0 || amend));
  const of = (x: string) => ofRepo(x, repoName);
  /** Ignores the running generation's reply and tells the daemon to stop it. */
  const stopWriting = () => {
    write++;
    const at = writingNow;
    if (at === undefined) return;
    writingNow = undefined;
    writing = false;
    client.request({ type: "git.commitMessageCancel", cwd: at }).catch(() => {});
  };
  // A message belongs to one repository.
  $effect(() => {
    void cwd;
    untrack(() => {
      message = "";
      amend = false;
      push = undefined;
      writeError = "";
      writtenBy = undefined;
      gen++;
      stopWriting();
    });
  });
  $effect(() => () => untrack(stopWriting));
  let boxEl: HTMLDivElement | undefined;
  let messageEl: HTMLTextAreaElement | undefined;
  // App keys Commit (focus the message) and Push (the push dialog of HEAD's branch); only a shown box answers.
  $effect(() => {
    const c = client;
    const at = cwd;
    const ex = exact ? { exact: true as const } : {};
    const take = () => {
      if (!boxEl?.isConnected || boxEl.checkVisibility?.() === false) return;
      const what = takeCommitAsk();
      if (what === "commit") messageEl?.focus();
      if (what !== "push") return;
      c.request<GitLogResult>({ type: "git.log", cwd: at, ...ex, limit: 1 })
        .then((l) => (l.log?.head ? c.request<GitBranchResult>({ type: "git.branch", cwd: at, ...ex, ref: l.log.head }) : undefined))
        .then(
          (r) => {
            const info = r?.branch;
            if (info?.push) push = info;
            else writeError = info?.why?.push ?? t("files.changes.noBranchToPush");
          },
          (e: Error) => (writeError = e.message),
        );
    };
    take();
    addEventListener(COMMIT_ASK_EVENT, take);
    return () => removeEventListener(COMMIT_ASK_EVENT, take);
  });
  const generate = () => {
    const id = ++write;
    writingNow = cwd;
    writing = true;
    writeError = "";
    writtenBy = undefined;
    client.request<GitCommitMessageResult>({ type: "git.commitMessage", cwd, ...(exact && { exact: true as const }), paths, ...(project && { project }) }).then(
      (r) => {
        if (id !== write) return;
        writingNow = undefined;
        writing = false;
        message = r.message;
        writtenBy = r.fellBack || r.engine === "codex" ? engineName(r.engine ?? "opencode") : undefined;
      },
      (e: Error & { code?: string }) => {
        if (id !== write) return;
        writingNow = undefined;
        writing = false;
        if (e.code === "commit_model_missing") refused = true;
        else if (e.code !== "cancelled") writeError = e.message;
      },
    );
  };

  const toggleAmend = (on: boolean) => {
    const id = ++gen;
    if (!on) {
      amend = false;
      message = typed;
      return;
    }
    typed = message;
    amend = true;
    if (!base) return;
    client.request<GitCommitResult>({ type: "git.commit", cwd, ...(exact && { exact: true as const }), hash: base }).then(
      (r) => id === gen && (message = r.commit.message.replace(/\s+$/, "")),
      () => {},
    );
  };
  const commit = (andPush: boolean) => {
    if (!ready) return;
    const text = (r: { committed?: { hash: string; push?: GitBranchInfo } | null }) => {
      const done = of(t("files.changes.committed", { hash: (r.committed?.hash ?? "").slice(0, 7) }));
      const why = r.committed?.push && !r.committed.push.push ? r.committed.push.why?.push : undefined;
      return why ? t("files.changes.commitNoPush", { text: done, why }) : done;
    };
    runRemoteOp(
      client,
      { type: "git.commitFiles", cwd, ...(exact && { exact: true as const }), paths, message, ...(amend && { amend: true }), ...(andPush && { push: true }) },
      text,
      `${of(t("files.changes.committing"))}`,
      (r) => {
        message = "";
        amend = false;
        onChecked(new Set());
        onCommitted?.();
        if (andPush && r.committed?.push?.push) push = r.committed.push;
      },
    );
  };
  const generateLabel = $derived(t("files.changes.generateWith", { engine: engineName(eff.engine) }));
  const all = $derived(rows.length > 0 && rows.every((r) => checked.has(r.path)));
  const some = $derived(rows.some((r) => checked.has(r.path)));
  const box = "size-4 accent-primary focus-visible:outline-2 focus-visible:outline-ring";
  let checkAllEl: HTMLInputElement | undefined;
  $effect(() => {
    if (checkAllEl) checkAllEl.indeterminate = some && !all;
  });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      commit(false);
    } else if (e.code === "KeyM" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      if (base && !busy && !writing) toggleAmend(!amend);
    }
  };
</script>

<div class="flex shrink-0 flex-col gap-2 border-b px-3 py-2" onkeydown={onKeyDown} bind:this={boxEl} role="presentation" data-testid="commit-box">
  <div class="relative">
    <textarea
      bind:this={messageEl}
      bind:value={message}
      rows={2}
      readonly={writing}
      aria-busy={writing}
      placeholder={t("files.changes.commitMessage")}
      aria-label={t("files.changes.commitMessage")}
      class="max-h-40 min-h-14 w-full resize-y rounded-md bg-secondary/60 py-1.5 pr-12 pl-2 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring md:pr-9"
      data-testid="commit-message"
      data-part="commit-message"
    ></textarea>
    <Button
      size="icon"
      variant="ghost"
      class="absolute top-0.5 right-0.5 size-11 md:size-7"
      disabled={writing ? false : paths.length === 0 || busy || noModel}
      onclick={writing ? stopWriting : generate}
      aria-label={writing ? t("files.changes.generateStop") : generateLabel}
      title={writing ? t("files.changes.generateStop") : generateLabel}
      data-testid="commit-generate"
    >
      {#if writing}<SquareIcon class="size-3.5 animate-pulse" />{:else}<SparklesIcon class="size-4" />{/if}
    </Button>
  </div>
  {#if noModel}
    <p class="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs" data-testid="commit-generate-nomodel">
      <span class="text-warning">{t("files.changes.generateNoModel")}</span>
      <button type="button" onclick={() => askSettings("files")} class="flex h-6 items-center rounded-md px-1 underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="commit-generate-settings">
        {t("files.changes.generateOpenSettings")}
      </button>
    </p>
  {/if}
  {#if writtenBy && !writeError}
    <p role="status" class="text-muted-foreground text-xs" data-testid="commit-generated-with">
      {t("files.changes.generatedWith", { engine: writtenBy })}
    </p>
  {/if}
  {#if writeError}
    <p role="alert" class="text-destructive text-xs" data-testid="commit-generate-error">
      {writeError}
    </p>
  {/if}
  <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
    <label class="flex min-h-11 items-center gap-2 text-sm md:min-h-7">
      <input
        type="checkbox"
        class={box}
        checked={all}
        bind:this={checkAllEl}
        disabled={rows.length === 0 || busy}
        onchange={() => onChecked(all ? new Set() : new Set(rows.map((r) => r.path)))}
        aria-label={t("files.changes.checkAll")}
        data-testid="commit-check-all"
      />
      <span class="text-muted-foreground" data-testid="commit-count">
        {t("files.changes.checkedCount", { n: rows.filter((r) => checked.has(r.path)).length, m: rows.length })}
      </span>
    </label>
    <label class={cn("flex min-h-11 items-center gap-2 text-sm md:min-h-7", !base && "opacity-50")} title={`${t("files.changes.amend")} (${KEYS.amend})`}>
      <input type="checkbox" class={box} checked={amend} disabled={!base || busy || writing} onchange={(e) => toggleAmend(e.currentTarget.checked)} aria-keyshortcuts="Alt+M" data-testid="commit-amend" />
      {t("files.changes.amend")}
    </label>
    <div class="ml-auto flex items-center gap-2">
      <Button size="sm" variant="outline" class="max-md:h-11" disabled={busy || !paths.length} onclick={() => onRollback?.(paths)} data-testid="rollback-button">
        {t("files.changes.rollback")}
      </Button>
      <Button size="sm" variant="outline" class="max-md:h-11" disabled={!ready} onclick={() => commit(true)} data-testid="commit-and-push">
        {t("files.changes.commitAndPush")}
      </Button>
      <Button size="sm" class="max-md:h-11" disabled={!ready} onclick={() => commit(false)} title={`${t("files.changes.commit")} (${KEYS.commit})`} aria-keyshortcuts={IS_MAC ? "Meta+Enter" : "Control+Enter"} data-testid="commit-button">
        {t("files.changes.commit")}
      </Button>
    </div>
  </div>
  <span role="status" class="sr-only">{running ?? ""}</span>
  <BranchDialog dialog={push && { kind: "push", info: push }} {cwd} {exact} {repoName} onRun={(msg, done, running) => void runRemoteOp(client, msg, done, running)} onClose={() => (push = undefined)} />
</div>
