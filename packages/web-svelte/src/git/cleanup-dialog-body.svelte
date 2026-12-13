<script lang="ts">
  import { SvelteSet } from "svelte/reactivity";
  import { untrack } from "svelte";
  import type { SessionListItem, SessionState, Worktree, WorktreeCachedResult, WorktreeStatusResult } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { cleanupCandidates, cleanupItems, confirmLabel, defaultSelection, filterRows, rowLabel, rowSafety, runCleanup, summaryText, type CleanupResult, type CleanupScope, type Filter, type Row } from "@web/cleanup.ts";
  import { trapTab } from "@web/focus-trap.ts";
  import { cn } from "@web/lib/utils";
  import { timeAgo } from "@web/sessions.ts";
  import { ARCHIVE_DAYS, daysLabel } from "@web/sidebar-menus.ts";
  import { projectName } from "@web/tabs.ts";
  import { Button } from "@/components/ui/button";
  import { DialogBackdrop, DialogDescription, DialogPopup, DialogPortal, DialogTitle } from "@/components/ui/dialog";
  import { SideLabel, SideState } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import RowItem from "./cleanup-dialog-row-item.svelte";

  type FetchState = { state: "fetching" } | { state: "done"; at: number } | { state: "failed"; reason: string };

  type Props = {
    scope: CleanupScope;
    list: SessionListItem[];
    worktrees: Record<string, Worktree[]>;
    state: (s: SessionListItem) => SessionState;
    request: <T>(m: Request) => Promise<T>;
    onClose: () => void;
    onDone: (result: CleanupResult) => void;
    onRemoving: (path: string, on: boolean) => void;
  };
  let { scope, list, worktrees, state: sessionState, request, onClose, onDone, onRemoving }: Props = $props();

  const describe = (s: CleanupScope) => (s.kind === "all" ? t("sidebar.cl.allProjects") : s.kind === "project" ? projectName(s.cwd) : s.kind === "repository" ? s.name : t("sidebar.cl.workersOf", { title: s.title }));

  const id = $props.id();
  // Frozen while open.
  const cands = untrack(() => cleanupCandidates(scope, list, worktrees, sessionState));
  let status = $state<Record<string, WorktreeStatusResult | { error: string }>>({});
  let cached = $state<Record<string, WorktreeStatusResult>>({});
  let override = $state<Record<string, boolean>>({});
  const deleteBranch = new SvelteSet<string>();
  let filter = $state<Filter>({ olderThan: 0, onlySafe: false });
  let ack = $state<number | undefined>();
  let phase = $state<"pick" | "run" | "done">("pick");
  let progress = $state(0);
  let result = $state<CleanupResult>();
  let closeRef = $state<HTMLButtonElement | null>(null);
  const now = Date.now();

  const repos = [...new Set(cands.worktrees.map((w) => w.project))];
  // Several Sides in scope: rows show their Side icon; a fetch line names its Side when the repositories share a name.
  const sideInfo = SideState.get().of;
  const sideShort = SideLabel.get();
  const multiSide = new Set(repos.map((r) => sideInfo(r)?.id)).size > 1;
  const repoName = (repo: string) => {
    const name = projectName(repo);
    const short = sideShort(repo)?.short;
    return short && repos.filter((r) => projectName(r) === name).length > 1 ? `${name} · ${short}` : name;
  };
  let fetches = $state<Record<string, FetchState>>({});
  let clock = $state(Date.now());
  const fetched = $derived(Object.values(fetches).some((f) => f.state === "done"));

  $effect(() => {
    const ask = request;
    return untrack(() => {
      let live = true;
      // One scan id per run of this effect: the daemon queues its statuses behind the status bar and drops them on `worktree.cancel`, and keeps a cancelled id cancelled.
      const scan = crypto.randomUUID();
      const scanRepo = (repo: string) => {
        for (const w of cands.worktrees.filter((x) => x.project === repo))
          ask<WorktreeStatusResult>({ type: "worktree.status", cwd: repo, path: w.path, scan }).then(
            (st) => live && (status = { ...status, [w.key]: st }),
            (e) => live && (status = { ...status, [w.key]: { error: (e as Error).message } }),
          );
      };
      // Per repository in parallel: fetch the default remote first (a failure only warns), then every status of it.
      for (const repo of repos) {
        // The last known statuses show at once (no git); the fresh ones replace them.
        ask<WorktreeCachedResult>({ type: "worktree.cached", cwd: repo, paths: cands.worktrees.filter((x) => x.project === repo).map((x) => x.path) }).then(
          (r) => live && (cached = { ...cached, ...Object.fromEntries(cands.worktrees.flatMap((w) => (r.statuses?.[w.path] ? [[w.key, r.statuses[w.path]!] as const] : []))) }),
          () => {},
        );
        fetches = { ...fetches, [repo]: { state: "fetching" } };
        ask({ type: "git.fetch", cwd: repo, defaultRemote: true })
          .then(
            () => live && (fetches = { ...fetches, [repo]: { state: "done", at: Date.now() } }),
            (e) => live && (fetches = { ...fetches, [repo]: { state: "failed", reason: (e as Error).message } }),
          )
          .then(() => live && scanRepo(repo));
      }
      return () => {
        live = false;
        // One scan id spans the repositories, which may sit on different Sides: each gets the cancel.
        for (const repo of repos) void ask({ type: "worktree.cancel", cwd: repo, scan }).catch(() => {});
      };
    });
  });

  $effect(() => {
    if (!fetched) return;
    const timer = setInterval(() => (clock = Date.now()), 1000);
    return () => clearInterval(timer);
  });

  const rows: Row[] = $derived([
    ...cands.worktrees.map((w): Row => {
      const s = status[w.key];
      return { kind: "worktree", ...w, ...(cached[w.key] && { cached: cached[w.key] }), ...(s && ("error" in s ? { error: s.error } : { status: s })) };
    }),
    ...cands.workers.map((w): Row => ({ kind: "worker", ...w })),
  ]);
  const defaults = $derived(defaultSelection(rows));
  const safetyOf = (r: Row) => rowSafety(r).safety;
  const isOn = (r: Row) => {
    const s = safetyOf(r);
    if (s === "blocked" || s === "checking") return false;
    return r.key in override ? override[r.key]! : defaults.has(r.key);
  };
  const visible = $derived(filterRows(rows, filter, now));
  const ticked = $derived(visible.filter(isOn));
  const n = $derived(ticked.length);
  const m = $derived(ticked.filter((r) => r.kind === "worktree" && safetyOf(r) === "has_work").length);
  const acked = $derived(m === 0 || ack === m);
  const busy = $derived(phase === "run");
  const set = (key: string, on: boolean) => (override = { ...override, [key]: on });

  $effect(() => {
    if (phase === "done") closeRef?.focus();
  });

  async function run() {
    phase = "run";
    progress = 0;
    const picked = ticked;
    // Every queued worktree shows Removing… in the sidebar from the start; each row clears when its own request ends.
    for (const r of picked) if (r.kind === "worktree") onRemoving(r.path, true);
    const marked = (msg: Parameters<typeof request>[0]) => (msg.type === "worktree.remove" ? request(msg).finally(() => onRemoving(msg.path, false)) : request(msg));
    const items = cleanupItems(picked, new Set(picked.map((r) => r.key)), { deleteBranch: new Set(deleteBranch) }, marked as never);
    const r = await runCleanup(items, (done) => (progress = done));
    // A worktree ticked (by "Also remove its worktree" or by default) that the filter hides is not removed: say so.
    for (const w of picked) {
      const wt = w.kind === "worker" && w.worktree ? rows.find((x) => x.kind === "worktree" && x.path === w.worktree) : undefined;
      if (wt && isOn(wt) && !visible.includes(wt)) r.notes.push(t("sidebar.cl.hiddenKept", { name: rowLabel(wt) }));
    }
    result = r;
    phase = "done";
    onDone(r);
  }

  const sections = $derived([
    { id: "worktrees", title: t("sidebar.cl.worktrees"), rows: visible.filter((r) => r.kind === "worktree") },
    { id: "workers", title: t("sidebar.cl.workers"), rows: visible.filter((r) => r.kind === "worker") },
  ]);
  const total = $derived(rows.length);
</script>

<DialogPortal>
  <DialogBackdrop class="fixed inset-0 z-50 bg-overlay" />
  <DialogPopup
    onkeydown={trapTab}
    class="-translate-x-1/2 fixed top-[max(48px,calc((100dvh-640px)/2))] left-1/2 z-50 flex max-h-[min(100dvh-96px,640px)] w-[min(100vw-24px,720px)] flex-col rounded-2xl border bg-card text-foreground shadow-floating outline-none max-sm:top-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-screen max-sm:rounded-none"
    data-testid="cleanup-dialog"
    aria-modal="true"
  >
    <div class="flex flex-col gap-0.5 px-4 pt-4 pb-2">
      <DialogTitle class="font-medium text-[15px] tracking-[-0.13px]">{t("sidebar.cl.title")}</DialogTitle>
      <DialogDescription class="text-muted-foreground text-sm">{describe(scope)}</DialogDescription>
      {#each repos as repo (repo)}
        {@const f = fetches[repo]}
        {#if f}
          {@const secs = f.state === "done" ? Math.max(0, Math.round((clock - f.at) / 1000)) : 0}
          {@const text = f.state === "fetching" ? t("sidebar.cl.fetching") : f.state === "done" ? t("sidebar.cl.fetched", { time: secs < 60 ? `${secs} s` : timeAgo(f.at, clock) }) : t("sidebar.cl.fetchFailed", { reason: f.reason })}
          <p role="status" data-testid="cleanup-fetch" class={cn("text-xs", f.state === "failed" ? "text-destructive" : "text-muted-foreground")}>
            {repos.length > 1 ? `${repoName(repo)}: ` : ""}
            {text}
          </p>
        {/if}
      {/each}
    </div>
    {#if phase === "done" && result}
      <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 py-2" data-testid="cleanup-summary">
        <p role="status" class="font-medium text-sm">
          {summaryText(result)}
        </p>
        {#if result.skipped.length > 0}
          <ul class="flex flex-col gap-1 text-sm">
            {#each result.skipped as s, i (i)}
              <li>
                <span class="font-medium">{s.label}</span>: <span class="text-muted-foreground">{s.reason}</span>
              </li>
            {/each}
          </ul>
        {/if}
        {#if result.notes.length > 0}
          <ul class="flex flex-col gap-1 text-muted-foreground text-sm">
            {#each result.notes as note, i (i)}
              <li>{note}</li>
            {/each}
          </ul>
        {/if}
      </div>
    {:else}
      {#if total > 0}
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-2 text-sm">
          <label class="flex items-center gap-2 max-md:min-h-11">
            <span>{t("sidebar.cl.olderThan")}</span>
            <select
              aria-label={t("sidebar.cl.olderThan")}
              data-testid="cleanup-older"
              disabled={busy}
              value={filter.olderThan}
              onchange={(e) => (filter = { ...filter, olderThan: Number(e.currentTarget.value) as Filter["olderThan"] })}
              class="h-8 rounded-md border border-border bg-background px-2 max-md:h-11"
            >
              <option value={0}>{t("sidebar.cl.any")}</option>
              {#each ARCHIVE_DAYS as d (d)}
                <option value={d}>{daysLabel(d)}</option>
              {/each}
            </select>
          </label>
          <label class="flex items-center gap-2 max-md:min-h-11">
            <input type="checkbox" data-testid="cleanup-only-safe" disabled={busy} checked={filter.onlySafe} onchange={(e) => (filter = { ...filter, onlySafe: e.currentTarget.checked })} />
            <span>{t("sidebar.cl.onlySafe")}</span>
          </label>
        </div>
      {/if}
      <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-2">
        {#if total === 0}<p class="py-4 text-muted-foreground text-sm">{t("sidebar.cl.nothing")}</p>{/if}
        {#each sections as sec (sec.id)}
          {#if sec.rows.length > 0}
            <section class="mb-2">
              <h3 class="py-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">{sec.title}</h3>
              <ul class="flex flex-col">
                {#each sec.rows as r (r.key)}
                  <RowItem
                    {r}
                    sideIcon={multiSide}
                    ids={`${id}-${r.key}`}
                    {now}
                    on={isOn(r)}
                    {busy}
                    {rows}
                    {safetyOf}
                    isOn={(x) => isOn(x) && visible.includes(x)}
                    shown={(x) => visible.includes(x)}
                    {set}
                    deleteBranch={deleteBranch.has(r.key)}
                    setDeleteBranch={(on) => (on ? deleteBranch.add(r.key) : deleteBranch.delete(r.key))}
                  />
                {/each}
              </ul>
            </section>
          {/if}
        {/each}
        {#if total > 0 && visible.length === 0}<p class="py-4 text-muted-foreground text-sm">{t("sidebar.cl.noRow")}</p>{/if}
      </div>
    {/if}
    <div class="flex flex-col gap-2 border-border border-t px-4 py-3">
      {#if busy}
        <p role="status" class="text-sm">
          {t("sidebar.cl.removingProgress", { current: Math.min(progress + 1, n), total: n })}
        </p>
      {/if}
      {#if phase === "pick" && m > 0}
        <label class="flex items-start gap-2 text-sm max-md:min-h-11">
          <input type="checkbox" data-testid="cleanup-ack" class="mt-1" checked={ack === m} onchange={(e) => (ack = e.currentTarget.checked ? m : undefined)} />
          <span>{t("sidebar.cl.ack", { count: m })}</span>
        </label>
      {/if}
      <div class="flex justify-end gap-2">
        {#if phase === "done"}
          <Button bind:ref={closeRef} onclick={onClose} class="max-md:h-11" data-testid="cleanup-close">
            {t("sidebar.close")}
          </Button>
        {:else}
          <Button variant="ghost" onclick={onClose} class="max-md:h-11" data-testid="cleanup-cancel">
            {t(busy ? "sidebar.close" : "sidebar.cancel")}
          </Button>
          <Button variant="destructive" disabled={busy || n === 0 || !acked} onclick={() => void run()} class="max-md:h-11" data-testid="cleanup-confirm">
            {confirmLabel(n, m)}
          </Button>
        {/if}
      </div>
    </div>
  </DialogPopup>
</DialogPortal>
