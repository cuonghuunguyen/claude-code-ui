// Graph tab (docs/spec.md "Layout"): the commit history of the selected repository: lanes, filters, Fetch, details, per-file diff.
import { cloneElement, memo, Suspense, useCallback, type ReactElement, type ReactNode, useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { GitCommit, GitRepo, GitCommitDetail, GitCommitResult, GitDiff, GitDiffResult, GitFileChange, GitLogResult, GitRefsResult, FsReadResult } from "@claude-ui/protocol";
import { observeElementRect, useVirtualizer } from "@tanstack/react-virtual";
import { MultiFileDiff } from "./diffs.tsx";
import { ArchiveIcon, ArrowLeftIcon, CloudDownloadIcon, GitCommitHorizontalIcon, LoaderCircleIcon, RotateCwIcon, SearchIcon, TagIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { connect, RequestError } from "./client.ts";
import { KindBadge, ListResizer, loadListWidth, saveListWidth, StatsText, useNarrow } from "./changes-panel.tsx";
import { FileIcon } from "./file-icon.tsx";
import { pathKey } from "./file-tree-model.ts";
import { repoRoot } from "./diff-mode.ts";
import { gitEol } from "./git-changes.ts";
import { readFailure } from "./files.ts";
import { dateFormat } from "./i18n.ts";
import { useT } from "./i18n-react.ts";
import { emptyGraph, layoutPage, type GraphRow, type GraphState } from "./git-graph.ts";
import { BranchMenu, ofRepo, type RemoteRequest } from "./git-branch-menu.tsx";
import { BranchPopup } from "./git-branch-popup.tsx";
import { GitOpResult } from "./git-op-result.tsx";
import { StashSection } from "./git-stash.tsx";
import { usePanelAsk } from "./panel-ask-react.ts";
import { runRemoteOp, type OpReply, type StashRequest } from "./git-remote-ops.ts";
import { useRemoteOp } from "./git-remote-ops-react.ts";
import { joinPath } from "./paths.ts";
import { RepoSelector } from "./repo-selector.tsx";
import { repoLabel, selectorVisible, type RepoList } from "./repo-choice.ts";
import { useSelectedRepo } from "./repo-choice-react.ts";
import { noteRefs } from "./git-refs.ts";
import { ackGraphFocus } from "./graph-focus.ts";
import { useGraphFocus } from "./graph-focus-react.ts";
import { timeAgo } from "./sessions.ts";
import { useColorTheme, useDark } from "./theme-react.ts";
import { diffThemes } from "./code-palette.ts";
import { DIFF_OPTIONS } from "./tool-card.tsx";

type Client = ReturnType<typeof connect>;
const PAGE = 200;
const LANE_W = 14;
const ALL = "all";
const HEAD = "HEAD";
const short = (ref: string) => ref.replace(/^refs\/(heads|remotes|tags)\//, "");
const DATETIME: Intl.DateTimeFormatOptions = { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" };
const when = (c: { time: number }) => (Date.now() / 1000 - c.time < 7 * 86400 ? timeAgo(c.time * 1000) : dateFormat().format(new Date(c.time * 1000)));
// Same as the changes pane's diff style choice (no toggle here).
const storedStyle = (): "unified" | "split" => {
  try {
    return localStorage.getItem("claude-ui.diffStyle") === "unified" ? "unified" : "split";
  } catch {
    return "split";
  }
};

// Tinted chips (tokens in index.css, 4.5:1 text in both themes): local branch green, remote purple, HEAD yellow; tags keep the neutral border.
const REF_LOCAL = "border-transparent bg-[color-mix(in_srgb,var(--ref-local)_18%,transparent)] text-ref-local";
const REF_REMOTE = "border-transparent bg-[color-mix(in_srgb,var(--ref-remote)_18%,transparent)] text-ref-remote";
const REF_HEAD = "border-transparent bg-[color-mix(in_srgb,var(--ref-head)_18%,transparent)] text-ref-head";

function RefChips({ refs }: { refs: string[] }) {
  // refs[0] === "HEAD": attached, the branch after it is HEAD's; HEAD later in the list: detached.
  const head = refs[0] === "HEAD";
  const names = refs.filter((r) => r !== "HEAD");
  return (
    <>
      {refs.includes("HEAD") && (!head || !names.length) && <Chip className={cn(REF_HEAD, "font-semibold")}>{HEAD}</Chip>}
      {names.map((r, i) => (
        <Chip key={r} data-ref={r} title={short(r)} className={cn(head && i === 0 ? REF_HEAD : r.startsWith("refs/heads/") ? REF_LOCAL : r.startsWith("refs/remotes/") && REF_REMOTE, head && i === 0 && "font-semibold")}>
          {r.startsWith("refs/tags/") && <TagIcon className="size-3" aria-hidden />}
          <span className="truncate">{short(r)}</span>
        </Chip>
      ))}
    </>
  );
}
// title: a long name is cut at max-w-40; hover shows it whole.
const Chip = ({ children, className, title, "data-ref": ref }: { children: React.ReactNode; className?: string; title?: string; "data-ref"?: string }) => (
  <span className={cn("inline-flex min-w-0 max-w-40 shrink-0 items-center gap-0.5 overflow-hidden rounded border px-1 text-xs", className)} title={title} data-testid="commit-ref" data-ref={ref}>
    {children}
  </span>
);

/** The lanes of one row, drawn with SVG: input lines from the top, parent lines to the bottom, the node. One path per lane color. */
const GraphCell = memo(function GraphCell({ row, head, h }: { row: GraphRow; head: boolean; h: number }) {
  const x = (i: number) => LANE_W / 2 + i * LANE_W;
  const col = (n: number) => `var(--graph-${n + 1})`;
  const mid = h / 2;
  const curve = (i: number, j: number) => `M ${x(i)} 0 C ${x(i)} ${mid}, ${x(j)} ${mid}, ${x(j)} ${h} `;
  const width = Math.max(row.input.length, row.output.length, row.col + 1) * LANE_W;
  const byColor: Record<number, string> = {};
  const add = (color: number, d: string) => void (byColor[color] = (byColor[color] ?? "") + d);
  // A lane waiting for this commit ends at its node; any other lane goes on, to its index in `output`.
  row.input.forEach((l, i) => add(l.color, row.through[i]! < 0 ? `M ${x(i)} 0 L ${x(row.col)} ${mid} ` : curve(i, row.through[i]!)));
  for (const j of row.edges) add(row.output[j]!.color, `M ${x(row.col)} ${mid} L ${x(j)} ${h} `);
  return (
    <svg width={width} height={h} className="shrink-0" aria-hidden fill="none" strokeWidth={1.5} data-testid="commit-graph">
      {Object.entries(byColor).map(([c, d]) => (
        <path key={c} d={d} stroke={col(Number(c))} />
      ))}
      <circle cx={x(row.col)} cy={mid} r={head ? 4.5 : 3.5} fill={head ? "var(--card)" : col(row.color)} stroke={col(row.color)} />
      {head && <circle cx={x(row.col)} cy={mid} r={2} fill={col(row.color)} stroke="none" />}
    </svg>
  );
});

type RowProps = { c: GitCommit; row: GraphRow; start: number; on: boolean; filtered: boolean; h: number; setsize: number; posinset: number; onPick: (hash: string) => void };
const CommitRow = memo(function CommitRow({ c, row, start, on, filtered, h, setsize, posinset, onPick }: RowProps) {
  return (
    <div
      id={`commit-${c.hash}`}
      role="option"
      aria-selected={on}
      aria-setsize={setsize}
      aria-posinset={posinset}
      onClick={() => onPick(c.hash)}
      className={cn("absolute top-0 left-0 flex w-full cursor-pointer items-center gap-2 px-2 text-sm hover:bg-accent", on && "bg-secondary")}
      style={{ height: h, transform: `translateY(${start}px)` }}
      data-testid="commit-row"
      data-hash={c.hash}
    >
      {!filtered && <GraphCell row={row} head={c.refs.includes("HEAD")} h={h} />}
      <RefChips refs={c.refs} />
      <span className="min-w-0 flex-1 truncate">{c.subject}</span>
      <span className="hidden max-w-32 shrink-0 truncate text-muted-foreground @md:inline">{c.author}</span>
      <span className="shrink-0 text-muted-foreground text-xs" title={dateFormat(DATETIME).format(new Date(c.time * 1000))}>
        {when(c)}
      </span>
      <span className="shrink-0 font-mono text-muted-foreground text-xs">{c.hash.slice(0, 7)}</span>
    </div>
  );
});

type CommitRowsApi = { scrollToIndex: (i: number) => void };
/** The virtualized rows of the commit list. Owns the virtualizer: a scroll re-renders this component only, not the Graph panel (toolbar, branch popup, dialogs). */
const CommitRows = memo(function CommitRows({ scroller, api, commits, rows, selected, filtered, h, more, canLoad, onLoadMore, onPick }: {
  scroller: React.RefObject<HTMLDivElement | null>; api: React.Ref<CommitRowsApi>; commits: GitCommit[]; rows: GraphRow[]; selected?: string;
  filtered: boolean; h: number; more: boolean; canLoad: boolean; onLoadMore: () => void; onPick: (hash: string) => void;
}) {
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => h, overscan: 10, useFlushSync: false, initialRect: { width: 0, height: window.innerHeight },
    // Zero size (jsdom, a hidden tab) keeps the last size.
    observeElementRect: (inst, cb) => observeElementRect(inst, (r) => void (r.height && cb(r))),
  });
  useEffect(() => v.measure(), [h]);
  useImperativeHandle(api, () => ({ scrollToIndex: (i) => v.scrollToIndex(i, { align: "auto" }) }), [v]);
  const items = v.getVirtualItems();
  const last = items.at(-1)?.index ?? -1;
  const load = useEffectEvent(onLoadMore);
  useEffect(() => {
    if (canLoad && last >= rows.length - 20) load();
  }, [last, canLoad, rows.length]);
  return (
    <div className="relative w-full" style={{ height: v.getTotalSize() }}>
      {items.map((it) => {
        const c = commits[it.index]!;
        return <CommitRow key={c.hash} c={c} row={rows[it.index]!} start={it.start} on={c.hash === selected} filtered={filtered} h={h} setsize={more ? -1 : commits.length} posinset={it.index + 1} onPick={onPick} />;
      })}
    </div>
  );
});

type Page = { commits: GitCommit[]; rows: GraphRow[]; state: GraphState };
const NO_PAGE: Page = { commits: [], rows: [], state: emptyGraph() };

// Commit list width after a drag, per browser; unset: the details pane keeps its default width.
const GRAPH_LIST_WIDTH_KEY = "claude-ui.graphListWidth";

/** `hidden`: the tab is not showing; the panel stays mounted and keeps its list (docs/spec.md "Layout", Graph tab). */
/** `exact`: `cwd` is a repository top from `git.repos` (every request carries `exact: true`); `onRefresh`: Refresh also re-reads the repository list. `repoName`: names the repository in remote result and running texts. `toolbar`: first in the filter row (the repository selector). `repos`, `onShowRepo`: a submodule entry of a commit that the list holds offers "Show graph of <path>". */
export function GraphPanel({ client, cwd, hidden = false, exact = false, onRefresh, repoName, toolbar, repos, onShowRepo }: { client: Client; cwd: string; hidden?: boolean; exact?: boolean; onRefresh?: () => void; repoName?: string; toolbar?: ReactNode; repos?: GitRepo[]; onShowRepo?: (rel: string) => void }) {
  const tr = useT();
  const ex = exact ? { exact: true as const } : {};
  const narrow = useNarrow();
  const dark = useDark();
  const ROW = narrow ? 44 : 28;
  const [text, setText] = useState("");
  const [author, setAuthor] = useState("");
  const [ref, setRef] = useState(HEAD);
  const [q, setQ] = useState({ text: "", author: "" });
  useEffect(() => {
    const t = setTimeout(() => {
      const tx = text.trim();
      const au = author.trim();
      // The same filter keeps the same object: the fetch effect does not run again (one git.log per open).
      setQ((p) => (p.text === tx && p.author === au ? p : { text: tx, author: au }));
    }, 300);
    return () => clearTimeout(t);
  }, [text, author]);
  const [page, setPage] = useState<Page>(NO_PAGE);
  const { commits, rows } = page;
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [notGit, setNotGit] = useState(false);
  const [branches, setBranches] = useState<string[]>([]);
  const [reload, setReload] = useState(0);
  const [stashOpen, setStashOpen] = useState(false);
  // GH-722: the palette's Stash opens the stash section with its message dialog (the message field has focus).
  const [stashAsk, setStashAsk] = useState(0);
  usePanelAsk("stash", () => (setStashOpen(true), setStashAsk((n) => n + 1)));
  // The branch HEAD points to, from the first page (absent when detached: no branch in the list).
  const [head, setHead] = useState<string>();
  // The refs stamp of the loaded first page. On return to the tab, a fresh stamp (git.refs: file stats, no git process) is
  // compared with it: the list reloads when they differ, or when either is unknown (an older daemon, a failed request).
  const [loadedRefs, setLoadedRefs] = useState<string>();
  const wasHidden = useRef(hidden);
  // A panel that mounts hidden (a repository switch made elsewhere) reads nothing until it shows.
  const started = useRef(false);
  useEffect(() => {
    const returned = wasHidden.current && !hidden;
    wasHidden.current = hidden;
    if (!returned) return;
    let live = true;
    client.request<GitRefsResult>({ type: "git.refs", cwd, ...ex }).then(
      (r) => {
        if (!live) return;
        noteRefs(cwd, r.refs ?? undefined);
        if (!r.refs || !loadedRefs || r.refs !== loadedRefs) setReload((n) => n + 1);
      },
      () => live && setReload((n) => n + 1),
    );
    return () => void (live = false);
  }, [hidden]);
  // Set by the Refresh button: that read skips the daemon's caches.
  const freshNext = useRef(false);
  const gen = useRef(0);
  // A remote operation (Fetch, Push, Pull) of this repository: one at a time; its result line shows under the filter row until the next one or Dismiss. Kept per repository path, not in this panel.
  const { running: op, settled } = useRemoteOp(cwd);
  const runRemote = (msg: RemoteRequest | StashRequest, done: string | ((r: OpReply) => string), running: string, onFail?: (e: RequestError) => boolean, onDone?: () => void) => void (!notGit && runRemoteOp(client, msg, done, running, onDone && (() => onDone()), onFail));
  // Success or failure, the list reloads.
  const lastSettled = useRef(settled);
  useEffect(() => {
    if (settled === lastSettled.current) return;
    lastSettled.current = settled;
    freshNext.current = true;
    setReload((n) => n + 1);
  }, [settled]);
  const of = (x: string) => ofRepo(x, repoName);
  const filter = (skip: number) => ({ type: "git.log" as const, cwd, ...ex, skip, limit: PAGE, ...(ref !== ALL && { ref }), ...(q.author && { author: q.author }), ...(q.text && { text: q.text }) });

  useEffect(() => {
    if (hidden && !started.current) return;
    started.current = true;
    const id = ++gen.current;
    setLoading(true);
    setError(undefined);
    const fresh = freshNext.current;
    freshNext.current = false;
    client.request<GitLogResult>({ ...filter(0), ...(fresh && { fresh: true }) }).then(
      (r) => {
        if (id !== gen.current) return;
        setLoading(false);
        setNotGit(r.log === null);
        const cs = r.log?.commits ?? [];
        const l = layoutPage(cs, emptyGraph());
        setPage({ commits: cs, rows: l.rows, state: l.state });
        setMore(r.log?.more ?? false);
        if (r.log?.branches) {
          setBranches(r.log.branches);
          setHead(r.log.head);
          setLoadedRefs(r.log.refs);
          noteRefs(cwd, r.log.refs);
        }
      },
      (e: RequestError) => id === gen.current && (setLoading(false), setError(e.message), setPage(NO_PAGE), setMore(false)),
    );
  }, [cwd, ref, q, reload]);
  const loadMore = () => {
    const id = gen.current;
    setLoading(true);
    client.request<GitLogResult>(filter(commits.length)).then(
      (r) => {
        if (id !== gen.current) return;
        setLoading(false);
        // Only the new commits are laid out, continuing the lanes of the loaded ones.
        setPage((p) => {
          const have = new Set(p.commits.map((c) => c.hash));
          const add = (r.log?.commits ?? []).filter((x) => !have.has(x.hash));
          const l = layoutPage(add, p.state);
          return { commits: [...p.commits, ...add], rows: [...p.rows, ...l.rows], state: l.state };
        });
        setMore(r.log?.more ?? false);
      },
      (e: RequestError) => id === gen.current && (setLoading(false), setError(e.message), setMore(false)),
    );
  };

  const filtered = !!(q.text || q.author);
  const [selected, setSelected] = useState<string>();
  // Annotate: show one commit (the filter finds it by hash), select it once the list holds it.
  const focus = useGraphFocus(cwd);
  const wanted = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focus) return;
    setRef(HEAD);
    setAuthor("");
    setText(focus.hash);
    wanted.current = focus.hash;
    ackGraphFocus(cwd, focus);
  }, [focus]);
  useEffect(() => {
    if (wanted.current && commits.some((c) => c.hash === wanted.current)) (setSelected(wanted.current), (wanted.current = undefined));
  }, [commits]);
  const index = commits.findIndex((c) => c.hash === selected);
  const scroller = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [listWidth, setListWidth] = useState(() => loadListWidth(GRAPH_LIST_WIDTH_KEY));
  useEffect(() => saveListWidth(listWidth, GRAPH_LIST_WIDTH_KEY), [listWidth]);
  const rowsApi = useRef<CommitRowsApi>(null);
  const pick = useCallback((hash: string) => setSelected(hash), []);
  const select = (i: number) => {
    const c = commits[Math.max(0, Math.min(i, commits.length - 1))];
    if (!c) return;
    setSelected(c.hash);
    rowsApi.current?.scrollToIndex(commits.indexOf(c));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const next = { ArrowDown: index + 1, ArrowUp: index < 0 ? 0 : index - 1, Home: 0, End: commits.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    select(next);
  };

  // Details of the selected commit and, once a file is clicked, its diff.
  const [detail, setDetail] = useState<GitCommitDetail>();
  const [detailError, setDetailError] = useState<string>();
  const [file, setFile] = useState<GitFileChange>();
  // Compare with Local: shown in the details pane in place of the commit's details; Back, another selected commit or a repository switch (remount) ends it.
  const [compare, setCompare] = useState<{ hash: string; base: string; before: boolean }>();
  const onCompare = (hash: string, base: string, before: boolean) => (setSelected(hash), setCompare({ hash, base, before }));
  useEffect(() => setCompare((c) => (c && c.hash === selected ? c : undefined)), [selected]);
  useEffect(() => {
    setDetail(undefined);
    setDetailError(undefined);
    setFile(undefined);
    if (!selected) return;
    let live = true;
    client.request<GitCommitResult>({ type: "git.commit", cwd, ...ex, hash: selected }).then(
      (r) => live && setDetail(r.commit),
      (e: RequestError) => live && setDetailError(e.message),
    );
    return () => void (live = false);
  }, [selected, cwd]);

  const row = ROW;
  const headLabel = head && branches.includes(head) ? `${HEAD} (${short(head)})` : HEAD;
  return (
    <div className={cn("@container min-h-0 flex-1 flex-col", hidden ? "hidden" : "flex")} data-testid="graph-panel" data-part="graph-panel">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5 max-md:py-2">
        {toolbar}
        <BranchPopup client={client} cwd={cwd} exact={exact} repoName={repoName} busy={!!op} onRun={runRemote} branches={branches} head={head} value={ref} label={ref === ALL ? tr("files.graph.allBranches") : ref === HEAD ? headLabel : short(ref)} headLabel={headLabel} allLabel={tr("files.graph.allBranches")} onChange={setRef} />
        <label className="relative flex min-w-32 flex-1 items-center">
          <SearchIcon className="pointer-events-none absolute left-2 size-4 text-faint" aria-hidden />
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr("files.graph.textOrHash")} aria-label={tr("files.graph.textOrHash")} className={cn(INPUT, "pl-8")} data-testid="graph-filter-text" />
        </label>
        <input type="search" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder={tr("files.graph.author")} aria-label={tr("files.graph.author")} className={cn(INPUT, "w-32 flex-none")} data-testid="graph-filter-author" />
        <Button size="icon-sm" variant="ghost" className="max-md:size-11 aria-disabled:pointer-events-none aria-disabled:opacity-50" aria-disabled={!!op || notGit} onClick={() => runRemote({ type: "git.fetch", cwd, ...ex }, of(tr("files.graph.fetched")), `${of(tr("files.graph.fetching"))}…`)} title={tr("files.graph.fetchAll")} aria-label={tr("files.graph.fetch")} aria-busy={!!op} data-testid="graph-fetch">
          {op ? <LoaderCircleIcon className="animate-spin motion-reduce:animate-none" /> : <CloudDownloadIcon />}
        </Button>
        <Button size="icon-sm" variant="ghost" className="max-md:size-11" aria-pressed={stashOpen} onClick={() => setStashOpen((o) => !o)} title={tr("files.graph.stashes")} aria-label={tr("files.graph.stashes")} data-testid="graph-stashes">
          <ArchiveIcon />
        </Button>
        <Button size="icon-sm" variant="ghost" className="max-md:size-11" onClick={() => ((freshNext.current = true), setReload((n) => n + 1), onRefresh?.())} title={tr("files.graph.refresh")} aria-label={tr("files.graph.refresh")}>
          <RotateCwIcon />
        </Button>
      </div>
      <span role="status" className="sr-only">
        {op ?? ""}
      </span>
      <GitOpResult cwd={cwd} />
      {!notGit && <StashSection client={client} cwd={cwd} exact={exact} repoName={repoName} version={reload} busy={!!op} onRun={runRemote} open={stashOpen} pushAsk={stashAsk} />}
      {notGit ? (
        <p className="m-auto p-4 text-muted-foreground">{tr("files.graph.notGit")}</p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col @2xl:flex-row">
          <div ref={listRef} className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", selected && listWidth && "@2xl:w-(--list-w) @2xl:flex-none")} style={selected && listWidth ? ({ "--list-w": `min(${listWidth}px, calc(100% - 240px))` } as object) : undefined}>
            {error && (
              <p className="p-3 text-destructive" role="alert">
                {error}
              </p>
            )}
            {!error && !commits.length && !loading && <p className="m-auto p-4 text-muted-foreground">{filtered || (ref !== ALL && ref !== HEAD) ? tr("files.graph.noMatch") : tr("files.graph.noCommits")}</p>}
            <BranchMenu client={client} cwd={cwd} exact={exact} repoName={repoName} busy={!!op} onRun={runRemote} hash={() => selected} tagsOf={(h) => commits.find((c) => c.hash === h)?.refs ?? []} onCompare={onCompare}>
            <div
              ref={scroller}
              role="listbox"
              aria-label={tr("files.graph.commits")}
              tabIndex={0}
              aria-activedescendant={selected && index >= 0 ? `commit-${selected}` : undefined}
              onKeyDown={onKey}
              className="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              data-testid="commit-list"
            >
              <CommitRows scroller={scroller} api={rowsApi} commits={commits} rows={rows} selected={selected} filtered={filtered} h={row} more={more} canLoad={more && !loading} onLoadMore={loadMore} onPick={pick} />
            </div>
            </BranchMenu>
            {loading && <p className="absolute right-3 bottom-2 rounded bg-card px-2 text-muted-foreground text-xs">{tr("files.graph.loading")}</p>}
          </div>
          {selected && (
            <>
            <div className="hidden @2xl:contents">
              <ListResizer list={listRef} width={listWidth} onResize={setListWidth} testId="graph-list-resizer" />
            </div>
            <div className={cn("flex min-h-0 min-w-0 flex-col overflow-auto @max-2xl:border-t @2xl:border-l", file || compare ? "@max-2xl:max-h-3/4" : "@max-2xl:max-h-1/2", listWidth ? "@2xl:flex-1" : file || compare ? "@2xl:w-3/5" : "@2xl:w-80", "shrink-0")} data-testid="commit-details">
              {compare && <CompareView key={`${compare.base}`} client={client} cwd={cwd} ex={ex} compare={compare} reload={reload} dark={dark} narrow={narrow} onBack={() => setCompare(undefined)} />}
              {!compare && detailError && <p className="p-3 text-destructive">{detailError}</p>}
              {!compare && !detail && !detailError && <p className="p-3 text-muted-foreground">{tr("files.graph.loading")}</p>}
              {!compare && detail && (file ? <FileView file={file} load={() => commitSides(client, cwd, ex, detail, file)} loadKey={detail.hash} back={tr("files.graph.commit")} dark={dark} narrow={narrow} onBack={() => setFile(undefined)} /> : <Details showRepo={(f) => repos?.find((r) => !r.outsideRoots && pathKey(r.path) === pathKey(joinPath(cwd, f.path)))?.rel} onShowRepo={onShowRepo} wrap={(el, refs) => <BranchMenu client={client} cwd={cwd} exact={exact} repoName={repoName} busy={!!op} onRun={runRemote} hash={() => detail.hash} tagsOf={() => refs} onCompare={onCompare}>{cloneElement(el, { "data-hash": detail.hash } as object)}</BranchMenu>} detail={detail} refs={commits.find((c) => c.hash === detail.hash)?.refs ?? detail.refs} loaded={commits} onSelect={(h) => select(commits.findIndex((c) => c.hash === h))} onFile={setFile} />)}
            </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Graph pane (docs/spec.md "Layout", Graph tab): the selected repository of the project (repository selector shared with Changes); one GraphPanel per repository path.
 * `repos`: undefined while the repository list or the project key is not known yet (nothing is read, "Loading graph…"); null when the daemon has no list (an older one: the cwd is read as is).
 */
export function GraphPane({ client, cwd, hidden = false, repos, onRefresh }: { client: Client; cwd: string; hidden?: boolean; repos?: RepoList | null; onRefresh?: () => void }) {
  const tr = useT();
  const { repo, target, choose } = useSelectedRepo(repos ?? undefined, cwd);
  const list = repos?.list ?? undefined;
  if (repos === undefined) return <p className={cn("m-auto text-muted-foreground text-sm", hidden && "hidden")}>{tr("files.graph.loadingGraph")}</p>;
  const shown = !!list && selectorVisible(list);
  const at = target?.path ?? cwd;
  return (
    <GraphPanel
      key={at}
      client={client}
      cwd={at}
      exact={!!target}
      hidden={hidden}
      onRefresh={onRefresh}
      repoName={shown && repo ? repoLabel(repo) : undefined}
      toolbar={shown && list ? <RepoSelector list={list} truncated={repos?.truncated} selected={repo} onSelect={choose} className="h-8" /> : undefined}
      repos={list}
      onShowRepo={list ? choose : undefined}
    />
  );
}

const INPUT =
  "h-8 w-full rounded-md bg-secondary/60 pr-2 pl-2 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";

function Details({ detail: d, refs, loaded, onSelect, onFile, wrap, showRepo, onShowRepo }: { showRepo?: (f: GitFileChange) => string | undefined; onShowRepo?: (rel: string) => void; wrap: (el: ReactElement<{ onContextMenuCapture?: (e: React.MouseEvent) => void; onPointerDownCapture?: (e: React.SyntheticEvent) => void; onTouchStartCapture?: (e: React.SyntheticEvent) => void; onKeyDownCapture?: (e: React.SyntheticEvent) => void }>, refs: string[]) => ReactElement; detail: GitCommitDetail; refs: string[]; loaded: GitCommit[]; onSelect: (h: string) => void; onFile: (f: GitFileChange) => void }) {
  const tr = useT();
  const body = d.message.split("\n").slice(1).join("\n").trim();
  return (
    <div className="flex flex-col gap-2 p-3 text-sm">
      <p className="font-medium">{d.subject}</p>
      {body && <p className="whitespace-pre-wrap text-muted-foreground">{body}</p>}
      <p>
        {d.author} <span className="text-muted-foreground">{"<"}{d.email}{">"}</span>
      </p>
      <p className="text-muted-foreground text-xs">{dateFormat(DATETIME).format(new Date(d.time * 1000))}</p>
      <p className="select-all break-all font-mono text-xs">{d.hash}</p>
      {d.parents.length > 0 && (
        <p className="flex flex-wrap items-center gap-1 text-muted-foreground text-xs">
          {tr("files.graph.parents")}
          {d.parents.map((p) => (
            <button key={p} disabled={!loaded.some((c) => c.hash === p)} onClick={() => onSelect(p)} className="rounded px-1 font-mono underline-offset-2 hover:underline disabled:no-underline max-md:min-h-11" data-testid="commit-parent">
              {p.slice(0, 7)}
            </button>
          ))}
        </p>
      )}
      {refs.length > 0 && wrap(<div className="flex flex-wrap gap-1"><RefChips refs={refs} /></div>, refs)}
      <p className="font-medium">
        {tr("files.graph.filesChanged", { count: d.files.length })}
      </p>
      <ul className="flex flex-col">
        {d.files.map((f) => {
          const target = f.submodule ? showRepo?.(f) : undefined;
          return f.submodule ? (
          <li key={f.path}>
            <div className="flex min-h-11 flex-wrap items-center gap-1.5 px-1 md:min-h-7" title={f.path} data-testid="commit-submodule">
              <KindBadge kind={f.status} />
              <ArchiveIcon className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                {tr("files.graph.submodule", { path: f.path })}
                {f.submodule.to && (
                  <>
                    {" → "}
                    <span className="font-mono">{f.submodule.to.slice(0, 7)}</span>
                  </>
                )}
              </span>
              {onShowRepo && target !== undefined && (
                <Button size="sm" variant="outline" className="max-md:h-11" onClick={() => onShowRepo(target)} data-testid="show-repo-graph">
                  {tr("files.graph.showGraphOf", { target })}
                </Button>
              )}
            </div>
          </li>
        ) : (
          <li key={f.path}>
            <button
              onClick={() => onFile(f)}
              className="flex min-h-11 w-full cursor-pointer items-center gap-1.5 rounded-md px-1 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:min-h-7"
              title={f.path}
              data-testid="commit-file"
            >
              <KindBadge kind={f.status} />
              <FileIcon path={f.path} className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}</span>
              {f.added !== undefined && <StatsText stats={{ added: f.added, removed: f.removed ?? 0 }} />}
            </button>
          </li>
        );
        })}
      </ul>
      {d.truncated && <p className="text-muted-foreground text-xs">{tr("files.changes.listCut")}</p>}
    </div>
  );
}

type Sides = { before: string; after: string };
/** The diff of one file: both sides come from `load` (read again when `loadKey` changes); `back` names the view the Back button returns to. */
function FileView({ file: f, load, loadKey, back, dark, narrow, onBack }: { file: GitFileChange; load: () => Promise<Sides>; loadKey: string; back: string; dark: boolean; narrow: boolean; onBack: () => void }) {
  const tr = useT();
  const colorTheme = useColorTheme();
  const [sides, setSides] = useState<Sides>();
  const [err, setErr] = useState<{ text: string; notice: boolean }>();
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    let live = true;
    load().then(
      (x) => live && setSides(x),
      (e: RequestError) => live && setErr(readFailure(e)),
    );
    return () => void (live = false);
  }, [loadKey, f.path]);
  // Stable file objects: @pierre/diffs re-parses and re-highlights the whole file on a new object (seconds on a big file).
  const files = useMemo(
    () => sides && { old: { name: f.oldPath ?? f.path, contents: sides.before }, new: { name: f.path, contents: sides.after } },
    [sides, f.oldPath, f.path],
  );
  const options = useMemo(
    () => ({ ...DIFF_OPTIONS, theme: diffThemes(colorTheme), diffStyle: narrow ? ("unified" as const) : storedStyle(), themeType: dark ? ("dark" as const) : ("light" as const), disableFileHeader: true, onPostRender: () => setDrawn(true) }),
    [narrow, dark, colorTheme],
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="commit-file-diff">
      <div className="flex shrink-0 items-center gap-2 border-b px-2 py-1">
        <Button size="sm" variant="ghost" className="max-md:h-11" onClick={onBack} data-testid="commit-back">
          <ArrowLeftIcon /> {back}
        </Button>
        <KindBadge kind={f.status} />
        <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground text-xs" title={f.path}>
          {f.path}
        </span>
        {f.added !== undefined && <StatsText stats={{ added: f.added, removed: f.removed ?? 0 }} />}
      </div>
      <div className="min-h-0 flex-1 overflow-auto text-xs">
        {err && <p role={err.notice ? "status" : undefined} className={cn("p-2", err.notice ? "text-muted-foreground" : "text-destructive")}>{err.text}</p>}
        {!err && (!sides || (sides.before !== sides.after && !drawn)) && <p className="p-2 text-muted-foreground">{tr("files.changes.loadingDiff")}</p>}
        {sides && sides.before === sides.after && <p className="p-2 text-muted-foreground">{f.status === "R" ? tr("files.changes.renamedOnly") : tr("files.changes.noContent")}</p>}
        {sides && sides.before !== sides.after && (
          <Suspense fallback={null}>
            <MultiFileDiff oldFile={files!.old} newFile={files!.new} options={options} />
          </Suspense>
        )}
      </div>
    </div>
  );
}

/** Both sides of one commit file: the first parent's content and the commit's (an added file asks only the commit side). */
const commitSides = (client: Client, cwd: string, ex: { exact?: true }, d: GitCommitDetail, f: GitFileChange): Promise<Sides> => {
  const read = (hash: string, path: string) => client.request<FsReadResult>({ type: "git.fileAt", cwd, ...ex, hash, path }).then((r) => r.content);
  return Promise.all([f.status === "A" || !d.parents[0] ? "" : read(d.parents[0], f.oldPath ?? f.path), f.status === "D" ? "" : read(d.hash, f.path)]).then(([before, after]) => ({ before, after }));
};

/**
 * Compare with Local (docs/spec.md "Layout", Graph tab): the work tree (tracked and untracked files) against `base` (a commit, or the first parent of one),
 * as a file list; a file opens its diff (base side from git.fileAt, work tree side from fs.read). Read again on Refresh and on every graph reload.
 */
function CompareView({ client, cwd, ex, compare, reload, dark, narrow, onBack }: { client: Client; cwd: string; ex: { exact?: true }; compare: { hash: string; base: string; before: boolean }; reload: number; dark: boolean; narrow: boolean; onBack: () => void }) {
  const tr = useT();
  const { hash, base, before } = compare;
  const [state, setState] = useState<{ diff?: GitDiff; error?: string }>({});
  const [again, setAgain] = useState(0);
  const [file, setFile] = useState<GitFileChange>();
  useEffect(() => {
    let live = true;
    client.request<GitDiffResult>({ type: "git.diff", cwd, ...ex, base: "commit", ref: base }).then(
      (r) => live && setState(r.diff ? { diff: r.diff } : { error: tr("files.changes.notRepo") }),
      (e: RequestError) => live && setState((p) => ({ diff: p.diff, error: e.message })),
    );
    return () => void (live = false);
  }, [client, cwd, base, reload, again]);
  const title = before ? tr("files.graph.compareBeforeTitle", { hash: hash.slice(0, 7), parent: base.slice(0, 7) }) : tr("files.graph.compareTitle", { hash: hash.slice(0, 7) });
  const { diff, error } = state;
  if (file && diff)
    return (
      <FileView
        file={file}
        load={async () => {
          const read = (path: string) => client.request<FsReadResult>({ type: "git.fileAt", cwd, ...ex, hash: base, path }).then((r) => r.content);
          const [b, raw] = await Promise.all([file.status === "A" ? "" : read(file.oldPath ?? file.path), file.status === "D" ? "" : client.request<FsReadResult>({ type: "fs.read", path: joinPath(repoRoot(cwd, diff.prefix), file.path) }).then((r) => r.content)]);
          return { before: b, after: gitEol(b, raw) };
        }}
        loadKey={`${base}:${again}:${reload}`}
        back={tr("files.graph.commit")}
        dark={dark}
        narrow={narrow}
        onBack={() => setFile(undefined)}
      />
    );
  return (
    <div className="flex flex-col gap-2 p-3 text-sm" data-testid="git-compare">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" className="max-md:h-11" onClick={onBack} data-testid="compare-back">
          <ArrowLeftIcon /> {tr("files.graph.commit")}
        </Button>
        <span className="min-w-0 flex-1 truncate font-medium" title={title} data-testid="compare-title">
          {title}
        </span>
        <Button size="icon-sm" variant="ghost" className="max-md:size-11" onClick={() => setAgain((n) => n + 1)} aria-label={tr("files.graph.refresh")} title={tr("files.graph.refresh")} data-testid="compare-refresh">
          <RotateCwIcon />
        </Button>
      </div>
      {error && (
        <p role="alert" className="whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]" data-testid="compare-error">
          {error}
        </p>
      )}
      {!diff && !error && <p className="text-muted-foreground">{tr("files.graph.compareLoading")}</p>}
      {diff && diff.files.length === 0 && <p className="text-muted-foreground">{tr("files.graph.compareEmpty")}</p>}
      {diff && diff.files.length > 0 && (
        <ul className="flex flex-col">
          {diff.files.map((f) => (
            <li key={f.path}>
              {f.submodule ? (
                <div className="flex min-h-11 items-center gap-1.5 px-1 md:min-h-7" title={f.path} data-testid="compare-submodule">
                  <KindBadge kind={f.status} />
                  <ArchiveIcon className="size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{tr("files.graph.submodule", { path: f.path })}</span>
                </div>
              ) : (
                <button onClick={() => setFile(f)} className="flex min-h-11 w-full cursor-pointer items-center gap-1.5 rounded-md px-1 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:min-h-7" title={f.path} data-testid="compare-file">
                  <KindBadge kind={f.status} untracked={f.untracked} />
                  <FileIcon path={f.path} className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}</span>
                  {f.untracked && <span className="shrink-0 text-muted-foreground text-xs">{tr("files.graph.untracked")}</span>}
                  {f.added !== undefined && <StatsText stats={{ added: f.added, removed: f.removed ?? 0 }} />}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {diff?.truncated && <p className="text-muted-foreground text-xs">{tr("files.changes.listCut")}</p>}
    </div>
  );
}
