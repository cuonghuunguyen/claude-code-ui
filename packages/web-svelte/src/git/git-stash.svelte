<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  // The Graph tab's stash section (docs/spec.md "Layout", Graph tab; wire `git.stashList` and the writes): list, push dialog, apply, pop, drop with a confirm.
  import { untrack } from "svelte";
  import type { GitStash, GitStashListResult } from "@claude-ui/protocol";
  import type { connect, RequestError } from "@web/client.ts";
  import { ofRepo } from "@web/git-branch-menu-text.ts";
  import type { OpReply, StashRequest } from "@web/git-remote-ops.ts";
  import { dateFormat } from "@web/i18n.ts";
  import { timeAgo } from "@web/sessions.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import LocalHistoryHint from "./local-history-hint.svelte";

  type Client = ReturnType<typeof connect>;
  const when = (time: number) => (Date.now() / 1000 - time < 7 * 86400 ? timeAgo(time * 1000) : dateFormat().format(new Date(time * 1000)));
  const INPUT = "h-8 w-full rounded-md border bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
  type Verb = "Apply" | "Pop" | "Drop";
  const ACTION = {
    Apply: { done: "files.graph.stashApplied", running: "files.graph.stashApplying" },
    Pop: { done: "files.graph.stashPopped", running: "files.graph.stashPopping" },
    Drop: { done: "files.graph.stashDropped", running: "files.graph.stashDropping" },
  } as const;
  const TYPE = { Apply: "git.stashApply", Pop: "git.stashPop", Drop: "git.stashDrop" } as const;

  type Props = {
    client: Client;
    cwd: string;
    exact?: boolean;
    repoName?: string;
    version: number;
    busy: boolean;
    onRun: (msg: StashRequest, done: string | ((r: OpReply) => string), running: string) => void;
    open: boolean;
    /** Counts the palette's Stash asks: each opens the message dialog. */
    pushAsk?: number;
  };
  let { client, cwd, exact, repoName, version, busy, onRun, open, pushAsk = 0 }: Props = $props();

  const of = (x: string) => ofRepo(x, repoName);
  const ex = $derived(exact ? { exact: true as const } : {});
  let stashes = $state<GitStash[]>();
  let error = $state<string>();
  let push = $state<{ message: string; untracked: boolean }>();
  let drop = $state<GitStash>();
  let gen = 0;
  $effect(() => {
    if (pushAsk) push = { message: "", untracked: false };
  });
  // The list of another repository must not stay actionable.
  $effect(() => {
    void cwd;
    untrack(() => (stashes = undefined));
  });
  $effect(() => {
    void version;
    const [isOpen, at, c, e] = [open, cwd, client, ex];
    if (!isOpen) return;
    const id = ++gen;
    c.request<GitStashListResult>({ type: "git.stashList", cwd: at, ...e }).then(
      (r) => id === gen && ((stashes = r.stashes ?? []), (error = undefined)),
      (err: RequestError) => id === gen && (error = err.message),
    );
  });
  const ref = (s: GitStash) => `stash@{${s.index}}`;
  const act = (verb: Verb, s: GitStash) => {
    const at = of(ref(s));
    const { done, running } = ACTION[verb];
    const stop = verb === "Drop" ? undefined : t("files.graph.stashStopped", { verb: t(running), target: at });
    onRun({ type: TYPE[verb], cwd, ...ex, index: s.index, hash: s.hash }, (r) => (stop && r.written?.operation ? stop : t(done, { target: at })), `${t(running)} ${at}…`);
  };
  const confirmPush = () => {
    const p = push;
    push = undefined;
    if (p) onRun({ type: "git.stashPush", cwd, ...ex, ...(p.message.trim() && { message: p.message.trim() }), ...(p.untracked && { includeUntracked: true }) }, of(t("files.graph.stashed")), `${of(t("files.graph.stashing"))}…`);
  };
  const confirmDrop = () => {
    const s = drop;
    drop = undefined;
    if (s) act("Drop", s);
  };
</script>

{#if open}
  <div class="flex max-h-48 shrink-0 flex-col gap-1 overflow-y-auto border-b px-3 py-2 text-sm" data-testid="stash-section">
    <div class="flex items-center gap-2">
      <span class="flex-1 font-medium">{t("files.graph.stashes")}{stashes ? ` (${stashes.length})` : ""}</span>
      <Button size="sm" variant="outline" class="max-md:h-11" disabled={busy} onclick={() => (push = { message: "", untracked: false })} data-testid="stash-push">
        {t("files.graph.stashPush")}
      </Button>
    </div>
    {#if error}<p class="text-destructive" role="alert">{error}</p>{/if}
    {#if stashes?.length === 0}<p class="text-muted-foreground">{t("files.graph.noStashes")}</p>{/if}
    {#each stashes ?? [] as s (s.hash)}
      <div class="flex items-center gap-2" data-testid="stash-row" data-hash={s.hash}>
        <span class="shrink-0 font-mono text-muted-foreground text-xs">{ref(s)}</span>
        <span class="min-w-0 flex-1 truncate" title={s.message}>{s.message}</span>
        <span class="shrink-0 text-muted-foreground text-xs max-md:hidden">{when(s.time)}</span>
        <Button size="sm" variant="ghost" class="max-md:h-11" disabled={busy} onclick={() => act("Apply", s)} data-testid="stash-apply">{t("files.graph.stashApply")}</Button>
        <Button size="sm" variant="ghost" class="max-md:h-11" disabled={busy} onclick={() => act("Pop", s)} data-testid="stash-pop">{t("files.graph.stashPop")}</Button>
        <Button size="sm" variant="ghost" class="text-destructive max-md:h-11" disabled={busy} onclick={() => (drop = s)} data-testid="stash-drop">{t("files.graph.stashDrop")}</Button>
      </div>
    {/each}
    <ConfirmDialog open={!!push} title={t("files.graph.stashTitle")} description={t("files.graph.stashPushText")} confirm={t("files.graph.stashConfirm")} onConfirm={confirmPush} onCancel={() => (push = undefined)} testId="git-stash-push">
      <input
        {@attach focusOnMount}
        value={push?.message ?? ""}
        oninput={(e) => {
          const message = e.currentTarget.value;
          push = push && { ...push, message };
        }}
        onkeydown={(e) => e.key === "Enter" && confirmPush()}
        placeholder={t("files.graph.stashMessage")}
        aria-label={t("files.graph.stashMessage")}
        maxlength={4096}
        class={INPUT}
        data-testid="stash-message"
      />
      <label class="flex items-center gap-2 text-sm max-md:min-h-11">
        <input
          type="checkbox"
          checked={push?.untracked ?? false}
          onchange={(e) => {
            const untracked = e.currentTarget.checked;
            push = push && { ...push, untracked };
          }}
          data-testid="stash-untracked"
        />
        {t("files.graph.stashUntracked")}
      </label>
    </ConfirmDialog>
    <ConfirmDialog open={!!drop} destructive title={t("files.graph.stashDropTitle", { target: drop ? ref(drop) : "" })} description={`${drop?.message ?? ""}. ${t("files.graph.stashDropText")}`} confirm={t("files.graph.stashDrop")} onConfirm={confirmDrop} onCancel={() => (drop = undefined)} testId="git-stash-drop">
      <LocalHistoryHint trigger={!!drop} open={!!drop} />
    </ConfirmDialog>
  </div>
{/if}
