<script lang="ts">
  // Graph tab (docs/spec.md "Layout"): the commit history of the selected repository: lanes, filters, Fetch, details, per-file diff.
  // `hidden`: the tab is not showing; the panel stays mounted and keeps its list (docs/spec.md "Layout", Graph tab).
  // `exact`: `cwd` is a repository top from `git.repos` (every request carries `exact: true`); `onRefresh`: Refresh also re-reads the repository list.
  // `repoName`: names the repository in remote result and running texts. `toolbar`: first in the filter row (the repository selector).
  // `repos`, `onShowRepo`: a submodule entry of a commit that the list holds offers "Show graph of <path>".
  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import CloudDownloadIcon from "@lucide/svelte/icons/cloud-download";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import RotateCwIcon from "@lucide/svelte/icons/rotate-cw";
  import SearchIcon from "@lucide/svelte/icons/search";
  import type { GitCommit, GitCommitDetail, GitCommitResult, FsReadResult, GitFileChange, GitLogResult, GitRefsResult, GitRepo } from "@claude-ui/protocol";
  import type { RequestError } from "@web/client.ts";
  import { ofRepo } from "@web/git-branch-model.ts";
  import { noteRefs } from "@web/git-refs.ts";
  import { emptyGraph, layoutPage, type GraphRow, type GraphState } from "@web/git-graph.ts";
  import { ALL, GRAPH_LIST_WIDTH_KEY, HEAD, INPUT, loadListWidth, PAGE, saveListWidth, short } from "@web/git-graph-panel-model.ts";
  import { ackGraphFocus } from "@web/graph-focus.ts";
  import { cn } from "@web/lib/utils";
  import { runRemoteOp, type OpReply, type StashRequest } from "@web/git-remote-ops.ts";
  import type { RemoteRequest } from "@web/git-requests.ts";
  import { pathKey } from "@web/file-tree-model.ts";
  import { joinPath } from "@web/paths.ts";
  import { untrack, type Snippet } from "svelte";
  import { Button } from "@/components/ui/button";
  import { graphFocus } from "@/lib/runes/graph-focus.svelte";
  import { remoteOp } from "@/lib/runes/git-remote-ops.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { narrow } from "@/lib/runes/narrow.svelte";
  import { panelAsk } from "@/lib/runes/panel-ask.svelte";
  import { dark } from "@/lib/runes/theme.svelte";
  import type { Client } from "./git-branch-menu.types";
  import BranchMenu from "./git-branch-menu.svelte";
  import BranchPopup from "./git-branch-popup.svelte";
  import ListResizer from "./changes-panel-list-resizer.svelte";
  import CommitRows from "./git-graph-panel-commit-rows.svelte";
  import CompareView from "./git-graph-panel-compare-view.svelte";
  import Details from "./git-graph-panel-details.svelte";
  import FileView from "./git-graph-panel-file-view.svelte";
  import GitOpResult from "./git-op-result.svelte";
  import StashSection from "./git-stash.svelte";

  type Props = { client: Client; cwd: string; hidden?: boolean; exact?: boolean; onRefresh?: () => void; repoName?: string; toolbar?: Snippet; repos?: GitRepo[]; onShowRepo?: (rel: string) => void };
  let { client, cwd, hidden = false, exact = false, onRefresh, repoName, toolbar, repos, onShowRepo }: Props = $props();

  type Page = { commits: GitCommit[]; rows: GraphRow[]; state: GraphState };
  const NO_PAGE: Page = { commits: [], rows: [], state: emptyGraph() };

  const ex = $derived(exact ? { exact: true as const } : {});
  const isNarrow = narrow();
  const isDark = dark();
  const ROW = $derived(isNarrow.current ? 44 : 28);
  let text = $state("");
  let author = $state("");
  let ref = $state(HEAD);
  let q = $state.raw({ text: "", author: "" });
  $effect(() => {
    const tx0 = text;
    const au0 = author;
    const timer = setTimeout(() => {
      const tx = tx0.trim();
      const au = au0.trim();
      // The same filter keeps the same object: the fetch effect does not run again (one git.log per open).
      if (q.text !== tx || q.author !== au) q = { text: tx, author: au };
    }, 300);
    return () => clearTimeout(timer);
  });
  let page = $state.raw<Page>(NO_PAGE);
  const commits = $derived(page.commits);
  const rows = $derived(page.rows);
  let more = $state(false);
  let loading = $state(true);
  let error = $state<string>();
  let notGit = $state(false);
  let branches = $state.raw<string[]>([]);
  let reload = $state(0);
  let stashOpen = $state(false);
  // GH-722: the palette's Stash opens the stash section with its message dialog (the message field has focus).
  let stashAsk = $state(0);
  panelAsk(
    () => "stash",
    () => {
      stashOpen = true;
      stashAsk += 1;
    },
  );
  // The branch HEAD points to, from the first page (absent when detached: no branch in the list).
  let head = $state<string>();
  // The refs stamp of the loaded first page. On return to the tab, a fresh stamp (git.refs: file stats, no git process) is
  // compared with it: the list reloads when they differ, or when either is unknown (an older daemon, a failed request).
  let loadedRefs: string | undefined;
  // svelte-ignore state_referenced_locally
  let wasHidden = hidden;
  // A panel that mounts hidden (a repository switch made elsewhere) reads nothing until it shows.
  let started = false;
  $effect(() => {
    const h = hidden;
    const returned = wasHidden && !h;
    wasHidden = h;
    if (!returned) return;
    return untrack(() => {
      let live = true;
      client.request<GitRefsResult>({ type: "git.refs", cwd, ...ex }).then(
        (r) => {
          if (!live) return;
          noteRefs(cwd, r.refs ?? undefined);
          if (!r.refs || !loadedRefs || r.refs !== loadedRefs) reload += 1;
        },
        () => live && (reload += 1),
      );
      return () => void (live = false);
    });
  });
  // Set by the Refresh button: that read skips the daemon's caches.
  let freshNext = false;
  let gen = 0;
  // A remote operation (Fetch, Push, Pull) of this repository: one at a time; its result line shows under the filter row until the next one or Dismiss. Kept per repository path, not in this panel.
  const remote = remoteOp(() => cwd);
  const op = $derived(remote.current.running);
  const settled = $derived(remote.current.settled);
  const runRemote = (msg: RemoteRequest | StashRequest, done: string | ((r: OpReply) => string), running: string, onFail?: (e: RequestError) => boolean, onDone?: () => void) => void (!notGit && runRemoteOp(client, msg, done, running, onDone && (() => onDone()), onFail));
  // Success or failure, the list reloads.
  // svelte-ignore state_referenced_locally
  let lastSettled = settled;
  $effect(() => {
    const s = settled;
    if (s === lastSettled) return;
    lastSettled = s;
    freshNext = true;
    untrack(() => (reload += 1));
  });
  const of = (x: string) => ofRepo(x, repoName);
  const filter = (skip: number) => ({ type: "git.log" as const, cwd, ...ex, skip, limit: PAGE, ...(ref !== ALL && { ref }), ...(q.author && { author: q.author }), ...(q.text && { text: q.text }) });

  const fetchFirst = () => {
    if (hidden && !started) return;
    started = true;
    const id = ++gen;
    loading = true;
    error = undefined;
    const fresh = freshNext;
    freshNext = false;
    client.request<GitLogResult>({ ...filter(0), ...(fresh && { fresh: true }) }).then(
      (r) => {
        if (id !== gen) return;
        loading = false;
        notGit = r.log === null;
        const cs = r.log?.commits ?? [];
        const l = layoutPage(cs, emptyGraph());
        page = { commits: cs, rows: l.rows, state: l.state };
        more = r.log?.more ?? false;
        if (r.log?.branches) {
          branches = r.log.branches;
          head = r.log.head;
          loadedRefs = r.log.refs;
          noteRefs(cwd, r.log.refs);
        }
      },
      (e: RequestError) => id === gen && ((loading = false), (error = e.message), (page = NO_PAGE), (more = false)),
    );
  };
  $effect(() => {
    void [cwd, ref, q, reload];
    untrack(fetchFirst);
  });
  const loadMore = () => {
    const id = gen;
    loading = true;
    client.request<GitLogResult>(filter(commits.length)).then(
      (r) => {
        if (id !== gen) return;
        loading = false;
        // Only the new commits are laid out, continuing the lanes of the loaded ones.
        const p = page;
        const have = new Set(p.commits.map((c) => c.hash));
        const add = (r.log?.commits ?? []).filter((x) => !have.has(x.hash));
        const l = layoutPage(add, p.state);
        page = { commits: [...p.commits, ...add], rows: [...p.rows, ...l.rows], state: l.state };
        more = r.log?.more ?? false;
      },
      (e: RequestError) => id === gen && ((loading = false), (error = e.message), (more = false)),
    );
  };

  const filtered = $derived(!!(q.text || q.author));
  let selected = $state<string>();
  // Annotate: show one commit (the filter finds it by hash), select it once the list holds it.
  const focus = graphFocus(() => cwd);
  let wanted: string | undefined;
  $effect(() => {
    const f = focus.current;
    if (!f) return;
    untrack(() => {
      ref = HEAD;
      author = "";
      text = f.hash;
      wanted = f.hash;
      ackGraphFocus(cwd, f);
    });
  });
  $effect(() => {
    const cs = commits;
    if (wanted && cs.some((c) => c.hash === wanted)) {
      selected = wanted;
      wanted = undefined;
    }
  });
  const index = $derived(commits.findIndex((c) => c.hash === selected));
  let scroller = $state<HTMLDivElement>();
  let listRef = $state<HTMLDivElement | null>(null);
  let listWidth = $state(loadListWidth(GRAPH_LIST_WIDTH_KEY));
  $effect(() => saveListWidth(listWidth, GRAPH_LIST_WIDTH_KEY));
  let rowsApi = $state<{ scrollToIndex: (i: number) => void }>();
  const select = (i: number) => {
    const c = commits[Math.max(0, Math.min(i, commits.length - 1))];
    if (!c) return;
    selected = c.hash;
    rowsApi?.scrollToIndex(commits.indexOf(c));
  };
  const onKey = (e: KeyboardEvent) => {
    const next = { ArrowDown: index + 1, ArrowUp: index < 0 ? 0 : index - 1, Home: 0, End: commits.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    select(next);
  };

  // Details of the selected commit and, once a file is clicked, its diff.
  let detail = $state.raw<GitCommitDetail>();
  let detailError = $state<string>();
  let file = $state.raw<GitFileChange>();
  // Compare with Local: shown in the details pane in place of the commit's details; Back, another selected commit or a repository switch (remount) ends it.
  let compare = $state.raw<{ hash: string; base: string; before: boolean }>();
  const onCompare = (hash: string, base: string, before: boolean) => {
    selected = hash;
    compare = { hash, base, before };
  };
  $effect(() => {
    const s = selected;
    untrack(() => {
      if (compare && compare.hash !== s) compare = undefined;
    });
  });
  $effect(() => {
    const sel = selected;
    const dir = cwd;
    detail = undefined;
    detailError = undefined;
    file = undefined;
    if (!sel) return;
    let live = true;
    client.request<GitCommitResult>({ type: "git.commit", cwd: dir, ...untrack(() => ex), hash: sel }).then(
      (r) => live && (detail = r.commit),
      (e: RequestError) => live && (detailError = e.message),
    );
    return () => void (live = false);
  });
  /** Both sides of one commit file: the first parent's content and the commit's (an added file asks only the commit side). */
  const commitSides = (d: GitCommitDetail, f: GitFileChange) => {
    const read = (hash: string, path: string) => client.request<FsReadResult>({ type: "git.fileAt", cwd, ...ex, hash, path }).then((r) => r.content);
    return Promise.all([f.status === "A" || !d.parents[0] ? "" : read(d.parents[0], f.oldPath ?? f.path), f.status === "D" ? "" : read(d.hash, f.path)]).then(([before, after]) => ({ before, after }));
  };

  const headLabel = $derived(head && branches.includes(head) ? `${HEAD} (${short(head)})` : HEAD);
  const showRepo = (f: GitFileChange) => repos?.find((r) => !r.outsideRoots && pathKey(r.path) === pathKey(joinPath(cwd, f.path)))?.rel;
  const refresh = () => {
    freshNext = true;
    reload += 1;
    onRefresh?.();
  };
</script>

<div class={cn("@container min-h-0 flex-1 flex-col", hidden ? "hidden" : "flex")} data-testid="graph-panel" data-part="graph-panel">
  <div class="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5 max-md:py-2">
    {@render toolbar?.()}
    <BranchPopup
      {client}
      {cwd}
      {exact}
      {repoName}
      busy={!!op}
      onRun={runRemote}
      {branches}
      {head}
      value={ref}
      label={ref === ALL ? t("files.graph.allBranches") : ref === HEAD ? headLabel : short(ref)}
      {headLabel}
      allLabel={t("files.graph.allBranches")}
      onChange={(v) => (ref = v)}
    />
    <label class="relative flex min-w-32 flex-1 items-center">
      <SearchIcon class="pointer-events-none absolute left-2 size-4 text-faint" aria-hidden="true" />
      <input type="search" bind:value={text} placeholder={t("files.graph.textOrHash")} aria-label={t("files.graph.textOrHash")} class={cn(INPUT, "pl-8")} data-testid="graph-filter-text" />
    </label>
    <input type="search" bind:value={author} placeholder={t("files.graph.author")} aria-label={t("files.graph.author")} class={cn(INPUT, "w-32 flex-none")} data-testid="graph-filter-author" />
    <Button
      size="icon-sm"
      variant="ghost"
      class="max-md:size-11 aria-disabled:pointer-events-none aria-disabled:opacity-50"
      aria-disabled={!!op || notGit}
      onclick={() => runRemote({ type: "git.fetch", cwd, ...ex }, of(t("files.graph.fetched")), `${of(t("files.graph.fetching"))}…`)}
      title={t("files.graph.fetchAll")}
      aria-label={t("files.graph.fetch")}
      aria-busy={!!op}
      data-testid="graph-fetch"
    >
      {#if op}<LoaderCircleIcon class="animate-spin motion-reduce:animate-none" />{:else}<CloudDownloadIcon />{/if}
    </Button>
    <Button size="icon-sm" variant="ghost" class="max-md:size-11" aria-pressed={stashOpen} onclick={() => (stashOpen = !stashOpen)} title={t("files.graph.stashes")} aria-label={t("files.graph.stashes")} data-testid="graph-stashes">
      <ArchiveIcon />
    </Button>
    <Button size="icon-sm" variant="ghost" class="max-md:size-11" onclick={refresh} title={t("files.graph.refresh")} aria-label={t("files.graph.refresh")}>
      <RotateCwIcon />
    </Button>
  </div>
  <span role="status" class="sr-only">
    {op ?? ""}
  </span>
  <GitOpResult {cwd} />
  {#if !notGit}
    <StashSection {client} {cwd} {exact} {repoName} version={reload} busy={!!op} onRun={runRemote} open={stashOpen} pushAsk={stashAsk} />
  {/if}
  {#if notGit}
    <p class="m-auto p-4 text-muted-foreground">{t("files.graph.notGit")}</p>
  {:else}
    <div class="flex min-h-0 flex-1 flex-col @2xl:flex-row">
      <div bind:this={listRef} class={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", selected && listWidth && "@2xl:w-(--list-w) @2xl:flex-none")} style={selected && listWidth ? `--list-w: min(${listWidth}px, calc(100% - 240px))` : undefined}>
        {#if error}
          <p class="p-3 text-destructive" role="alert">
            {error}
          </p>
        {/if}
        {#if !error && !commits.length && !loading}
          <p class="m-auto p-4 text-muted-foreground">{filtered || (ref !== ALL && ref !== HEAD) ? t("files.graph.noMatch") : t("files.graph.noCommits")}</p>
        {/if}
        <BranchMenu {client} {cwd} {exact} {repoName} busy={!!op} onRun={runRemote} hash={() => selected} tagsOf={(h) => commits.find((c) => c.hash === h)?.refs ?? []} {onCompare}>
          {#snippet children({ props })}
            <div
              {...props}
              bind:this={scroller}
              role="listbox"
              aria-label={t("files.graph.commits")}
              tabindex="0"
              aria-activedescendant={selected && index >= 0 ? `commit-${selected}` : undefined}
              onkeydown={(e) => {
                onKey(e);
                props.onkeydown?.(e);
              }}
              class="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              data-testid="commit-list"
            >
              <CommitRows bind:this={rowsApi} scroller={() => scroller} {commits} {rows} {selected} {filtered} h={ROW} {more} canLoad={more && !loading} onLoadMore={loadMore} onPick={(h) => (selected = h)} />
            </div>
          {/snippet}
        </BranchMenu>
        {#if loading}<p class="absolute right-3 bottom-2 rounded bg-card px-2 text-muted-foreground text-xs">{t("files.graph.loading")}</p>{/if}
      </div>
      {#if selected}
        <div class="hidden @2xl:contents">
          <ListResizer list={listRef} width={listWidth} onResize={(w) => (listWidth = w)} testId="graph-list-resizer" />
        </div>
        <div class={cn("flex min-h-0 min-w-0 flex-col overflow-auto @max-2xl:border-t @2xl:border-l", file || compare ? "@max-2xl:max-h-3/4" : "@max-2xl:max-h-1/2", listWidth ? "@2xl:flex-1" : file || compare ? "@2xl:w-3/5" : "@2xl:w-80", "shrink-0")} data-testid="commit-details">
          {#if compare}
            {#key compare.base}
              <CompareView {client} {cwd} {ex} {compare} {reload} dark={isDark.current} narrow={isNarrow.current} onBack={() => (compare = undefined)} />
            {/key}
          {/if}
          {#if !compare && detailError}<p class="p-3 text-destructive">{detailError}</p>{/if}
          {#if !compare && !detail && !detailError}<p class="p-3 text-muted-foreground">{t("files.graph.loading")}</p>{/if}
          {#if !compare && detail}
            {@const d = detail}
            {#if file}
              {@const f = file}
              <FileView file={f} load={() => commitSides(d, f)} loadKey={d.hash} back={t("files.graph.commit")} dark={isDark.current} narrow={isNarrow.current} onBack={() => (file = undefined)} />
            {:else}
              <Details
                detail={d}
                refs={commits.find((c) => c.hash === d.hash)?.refs ?? d.refs}
                loaded={commits}
                onSelect={(h) => select(commits.findIndex((c) => c.hash === h))}
                onFile={(f) => (file = f)}
                {showRepo}
                {onShowRepo}
                {client}
                {cwd}
                {exact}
                {repoName}
                busy={!!op}
                onRun={runRemote}
                {onCompare}
              />
            {/if}
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</div>
