<script lang="ts">
  // Changes tab (docs/spec.md "Layout"): files changed in the session, or in the working tree against HEAD or a branch, each with its diff, like OpenCode's review panel.
  // Re-reads the files whenever a call changes one, so the diffs follow Claude live, and on `fs.changed` (Bash or outside edits).
  // The files panel owns this connection's fs.watch list; App adds the changed files to it.
  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import ChevronsDownUpIcon from "@lucide/svelte/icons/chevrons-down-up";
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import Columns2Icon from "@lucide/svelte/icons/columns-2";
  import FileDiffIcon from "@lucide/svelte/icons/file-diff";
  import ListIcon from "@lucide/svelte/icons/list";
  import ListTreeIcon from "@lucide/svelte/icons/list-tree";
  import Maximize2Icon from "@lucide/svelte/icons/maximize-2";
  import RotateCwIcon from "@lucide/svelte/icons/rotate-cw";
  import Rows2Icon from "@lucide/svelte/icons/rows-2";
  import SearchIcon from "@lucide/svelte/icons/search";
  import type { FsMediaResult, FsReadResult, GitDiff, GitDiffResult, GitLogResult, GitOperation, GitOperationResult, GitStatusResult } from "@claude-ui/protocol";
  import { untrack, type Snippet } from "svelte";
  import { fileStats, sessionChanges, type Stats } from "@web/changes.ts";
  import { setChangesSelected } from "@web/changes-focus.ts";
  import { isLargeStats } from "@web/diff-stats.ts";
  import { badgeOf, cachedRows, fileTree, folderPaths, KIND_COLOR, KIND_KEY, listItems, MODE_KEY, OP_RESULT_IDS, slashed, stableRows, SUB_PARALLEL, SUB_PROBES, treeOrder, type Disk, type Folder, type ImagePane, type Row } from "@web/changes-panel-model.ts";
  import { loadListView, loadListWidth, loadStyle, saveListView, saveListWidth, saveStyle, type DiffStyle } from "@web/changes-panel-prefs.ts";
  import type { RequestError } from "@web/client.ts";
  import { DIFF_MODES, loadDiffMode, loadDiffScope, repoRoot, saveDiffMode, saveDiffScope, sessionDiffChoice, type DiffMode, type DiffScope } from "@web/diff-mode.ts";
  import { fileMention, mediaKind, readFailure } from "@web/files.ts";
  import { pathKey } from "@web/file-tree-model.ts";
  import { commitable, commitPaths, eachLimited, gitEol, gitRows, type GitRow } from "@web/git-changes.ts";
  import { ofRepo } from "@web/git-branch-menu-text.ts";
  import { runRemoteOp } from "@web/git-remote-ops.ts";
  import { cn } from "@web/lib/utils";
  import { externalEntries } from "@web/open-external-menu.ts";
  import { inDir, joinPath, relPath } from "@web/paths.ts";
  import { reopenMenu } from "@web/rec-highlight.ts";
  import { offer, streak, tipOpenInFileManager } from "@web/recommendations.ts";
  import { repoDir } from "@web/repos.ts";
  import { repoLabel, selectorVisible, type RepoList } from "@web/repo-choice.ts";
  import type { SessionView } from "@web/store.ts";
  import { filePath } from "@web/tools.ts";
  import FileIcon from "@/components/app/file-icon.svelte";
  import { Button } from "@/components/ui/button";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { OpenExternalContext } from "@/lib/context";
  import { defaultDiffMode } from "@/lib/runes/diff-mode.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { narrow as narrowRune } from "@/lib/runes/narrow.svelte";
  import { panelAsk } from "@/lib/runes/panel-ask.svelte";
  import { remoteOp } from "@/lib/runes/git-remote-ops.svelte";
  import { selectedRepo as selectedRepoRune } from "@/lib/runes/repo-choice.svelte";
  import type { ChildSnippet } from "@/components/ui/_attrs";
  import FileDiff from "./changes-panel-file-diff.svelte";
  import ChangesRows from "./changes-panel-rows.svelte";
  import KindBadge from "./changes-panel-kind-badge.svelte";
  import ListResizer from "./changes-panel-list-resizer.svelte";
  import RepoBadge from "./changes-panel-repo-badge.svelte";
  import StatsText from "./changes-panel-stats-text.svelte";
  import SubmoduleBadge from "./changes-panel-submodule-badge.svelte";
  import type { Client } from "./changes-panel.types.ts";
  import type { RowMenuItem } from "./rollback-dialog.types.ts";
  import CommitBox from "./commit-box.svelte";
  import ConflictBanner from "./conflict-banner.svelte";
  import GitOpResult from "./git-op-result.svelte";
  import RepoIcon from "./repo-selector-repo-icon.svelte";
  import RepoSelector from "./repo-selector.svelte";
  import RollbackDialog from "./rollback-dialog.svelte";
  import RollbackMenu from "./rollback-dialog-rollback-menu.svelte";

  const SCOPES = ["project", "all"] as const;
  const STYLES = ["unified", "split"] as const;
  type Choice = { mode: DiffMode; ref?: string; refRepo?: string };
  type Side = { base?: string; before?: string; after?: string; error?: string; notice?: boolean; stats?: Stats; large?: boolean; image?: { before?: ImagePane; after?: ImagePane } };
  type GitListRow = GitRow & { dirty?: number; dirtyOnly?: boolean; repoRel?: string };

  /** `hidden`: mounted behind another pane, only to report `onCount` (the listed files) for the pane tab. */
  interface Props {
    client: Client;
    view: SessionView;
    cwd: string;
    onOpen: (path: string) => void;
    /** GH-612: Copy path and Copy relative path in a row's menu. */
    onCopy?: (text: string, what: string) => void;
    hidden?: boolean;
    onCount?: (n: number) => void;
    /** Keys the panel's own diff mode choice (kept in memory while the page lives). */
    sessionId?: string;
    /** The starting mode choice when the session has none (the popup copies the side panel's without writing it back). */
    initialChoice?: { mode: DiffMode; ref?: string; refRepo?: string };
    /** Shows the "Open in viewer dialog" button. */
    onExpand?: () => void;
    /** File tree "Show changes": switches to Uncommitted (the tree's git marks) and selects the file; a new `seq` repeats it. */
    reveal?: { path: string; seq: number };
    /** Replaces "No changes in this session yet." in session mode (the new-session tab has no session yet). */
    emptyText?: string;
    /**
     * `git.repos` of the pane's cwd (App) and the key of the remembered choice. The selected repository (selector, remembered per project) is where git requests
     * go (`exact`), rows lie under its top as `cwd` spells it; an empty list: no repository (Session changes only); undefined or `list` unknown: the cwd's own repository (`git.status` check), as before.
     */
    repos?: RepoList;
    /** Settings › Git › ignoreSubmodules: no "modified content" probes of submodules. */
    ignoreSubmodules?: boolean;
    /** Reload from disk also asks `git.repos` again. */
    onReload?: () => void;
    /** Add to prompt and the selection menu (Add to chat, Quote): the text goes into the prompt box. Without it the panel offers neither. */
    onSend?: (text: string) => void;
    /** After a commit: files changed on disk's git state (the file tree marks). */
    onGitWrite?: () => void;
    /** "Resolve with Claude": gets the prompt to put into the session's prompt box (never sent). Absent: no button. */
    onResolve?: (prompt: string) => void;
    /** The project folder (key of the per-project commit message instruction). */
    project?: string;
  }

  let { client, view, cwd, onOpen, onCopy, hidden, onCount, sessionId, initialChoice, onExpand, reveal, emptyText, repos, ignoreSubmodules, onReload, onGitWrite, onResolve, project, onSend }: Props = $props();

  const narrowNow = narrowRune();
  const narrow = $derived(narrowNow.current);
  const openExtRef = OpenExternalContext.get();
  const openExt = $derived(openExtRef.current);

  // --- session changes ---
  const fresh = $derived(sessionChanges(view));
  // Same calls and results per path: the previous list, so streamed text does not re-parse every diff.
  const key = $derived(fresh.map((c) => `${c.path}\n${c.calls.length}\n${c.results.filter(Boolean).length}`).join("\n"));
  let lastKey: string | undefined;
  let lastChanges: typeof fresh = [];
  const changes = $derived.by(() => {
    const f = fresh;
    if (key !== lastKey) {
      lastKey = key;
      lastChanges = f;
    }
    return lastChanges;
  });
  let disk = $state.raw<Record<string, Disk>>({});
  let reload = $state(0);
  const bump = () => (reload += 1);
  // Reload button and a finished git operation: the changed files are read again too (a file change alone reads that file only).
  const bumpAll = () => {
    bump();
    reloadAll += 1;
  };
  let selected = $state<string>();
  let chosen = $state(loadStyle());
  const style = $derived<DiffStyle>(narrow ? "unified" : chosen);
  const choose = (s: DiffStyle) => {
    chosen = s;
    saveStyle(s);
  };

  // Reads of the changed files: one per file, when its calls or results changed (a new tool result of file A reads A only), when the file changed on disk, or on Reload.
  const readAt = new Map<string, string>();
  const stale = new Set<string>();
  const readSeq = new Map<string, number>();
  let readClient: unknown;
  let readAllSeen = 0;
  let readCount = 0;
  let alive = true;
  let reloadAll = $state(0);
  let touched = $state(0);
  // Replies that arrive together land in one update of `disk` (a timer tick): 3000 files do not redraw the list 3000 times.
  let buffer: Record<string, Disk> = {};
  let flushing = false;
  const flush = () => {
    flushing = false;
    if (!alive) return;
    disk = { ...disk, ...buffer };
    buffer = {};
  };
  const land = (path: string, seq: number, d: Disk) => {
    if (!alive || readSeq.get(path) !== seq) return;
    buffer[path] = d;
    if (flushing) return;
    flushing = true;
    setTimeout(flush, 0);
  };
  const readFile = (path: string) => {
    const seq = ++readCount;
    readSeq.set(path, seq);
    client
      .request<FsReadResult>({ type: "fs.read", path })
      .then((r): Disk => ({ content: r.content }))
      .catch((e: RequestError): Disk => {
        if (e.code === "not_found") return { content: "", deleted: true };
        const f = readFailure(e);
        return { error: f.text, notice: f.notice };
      })
      .then((d) => land(path, seq, d));
  };
  $effect(() => {
    void [key, reloadAll, touched, client];
    untrack(() => {
      if (readClient !== client) {
        readClient = client;
        readAt.clear();
        readSeq.clear();
        buffer = {};
      }
      const all = reloadAll !== readAllSeen;
      readAllSeen = reloadAll;
      const listed = new Set(changes.map((c) => c.path));
      for (const p of [...readAt.keys()]) if (!listed.has(p)) readAt.delete(p);
      for (const c of changes) {
        const k = `${c.calls.length}\n${c.results.filter(Boolean).length}`;
        if (!all && readAt.get(c.path) === k && !stale.has(c.path)) continue;
        readAt.set(c.path, k);
        stale.delete(c.path);
        readFile(c.path);
      }
    });
  });
  $effect(() => () => void (alive = false));
  $effect(() => {
    void [client, key];
    const listed = new Set(changes.map((c) => c.path));
    return client.onFsChanged((m) => {
      if (!listed.has(m.path)) return;
      stale.add(m.path);
      touched += 1;
    });
  });

  const sessionRows = $derived(changes.flatMap((change) => cachedRows(change, disk[change.path])));

  // --- the mode: the Settings default until this session's panel picked one ---
  const def = defaultDiffMode();
  let choice = $state.raw<Choice | undefined>(untrack(() => (sessionId ? sessionDiffChoice.get(sessionId) : undefined) ?? initialChoice));
  const mode = $derived<DiffMode>(choice?.mode ?? def.current);
  // The repository a mode choice's branch belongs to: after a switch the new repository's default branch applies.
  const sel = selectedRepoRune(() => repos, () => cwd);
  const selectedRepo = $derived(sel.repo);
  const repo = $derived(sel.target);
  const chooseRepo = (rel: string) => sel.choose(rel);
  const gitCwd = $derived(repo?.path ?? cwd);
  const refChoice = $derived(choice?.refRepo === undefined || choice.refRepo === gitCwd ? choice?.ref : undefined);
  function pick(m: DiffMode, ref?: string) {
    const r = ref ?? refChoice;
    const c: Choice = { mode: m, ...(r && { ref: r, refRepo: gitCwd }) };
    choice = c;
    if (sessionId) sessionDiffChoice.set(sessionId, c);
  }
  // undefined while unknown: the git modes stay selectable until the daemon says otherwise.
  let probed = $state<boolean>();
  const git = $derived(repo !== undefined ? repo !== null : probed);
  const known = $derived(repo !== undefined);
  $effect(() => {
    void [client, cwd, known];
    return untrack(() => {
      if (known) return;
      let live = true;
      client.request<GitStatusResult>({ type: "git.status", cwd }).then(
        (r) => {
          if (live) probed = r.status !== null;
        },
        () => {},
      );
      return () => void (live = false);
    });
  });
  const ex = $derived(repo ? { exact: true as const } : {});
  const dir = $derived(repo?.dir ?? cwd);
  const effective = $derived<DiffMode>(git === false ? "session" : mode);
  const gitMode = $derived(effective !== "session");
  let diffSeq = 0;
  /** The reload counter and session-changes key of the last git.diff request (undefined: none yet). */
  let diffToken: string | undefined;
  let gd = $state.raw<{ mode?: DiffMode; repo?: string; diff?: GitDiff; error?: string }>({});
  let branches = $state.raw<string[]>([]);
  // Bumped by every git.diff reply: the before/after sides of the files on screen are read again.
  let gen = $state(0);
  $effect(() => {
    void [client, gitCwd, known, effective, refChoice, reload, view.state, key, hidden];
    return untrack(() => {
      // Read when the panel is shown; a panel behind another pane waits.
      if (!gitMode || hidden) return;
      let live = true;
      const seq = ++diffSeq;
      // Only a read that a change caused is fresh (Reload button, changed file, a new tool result): it never joins a daemon read that started before the change. A turn end drops the daemon's shares itself.
      const token = `${reload}\n${key}`;
      const freshRead = diffToken !== undefined && token !== diffToken;
      diffToken = token;
      client.request<GitDiffResult>({ type: "git.diff", cwd: gitCwd, ...ex, ...(freshRead && { fresh: true as const }), base: effective === "uncommitted" ? "head" : "branch", ...(refChoice && { ref: refChoice }) }).then(
        (r) => {
          // A reply of an older read (another mode, branch or reload since) is dropped.
          if (!live || seq !== diffSeq) return;
          if (!r.diff) {
            if (known) gd = { mode: effective, repo: gitCwd, error: t("files.changes.notRepo") };
            else probed = false;
            return;
          }
          gd = { mode: effective, repo: gitCwd, diff: r.diff };
          if (r.diff.branches) branches = r.diff.branches;
          gen += 1;
        },
        (e: Error) => {
          if (!live || seq !== diffSeq) return;
          gd = { mode: effective, repo: gitCwd, error: e.message };
          // No branch list without a diff ("No default branch: pick one"): the graph's first page has it.
          if (effective === "branch")
            client.request<GitLogResult>({ type: "git.log", cwd: gitCwd, ...ex, limit: 1 }).then(
              (l) => {
                if (live && l.log?.branches) branches = l.log.branches;
              },
              () => {},
            );
        },
      );
      return () => void (live = false);
    });
  });
  // Session mode has no git.diff: the unfinished operation (the banner) is asked alone, skipped outside a repository.
  let sessionOp = $state.raw<{ repo: string; op?: GitOperation }>();
  $effect(() => {
    void [client, gitCwd, gitMode, git, reload, view.state, key, hidden];
    return untrack(() => {
      if (gitMode || hidden || !git) return;
      let live = true;
      client.request<GitOperationResult>({ type: "git.operation", cwd: gitCwd, ...ex }).then(
        (r) => {
          if (live) sessionOp = { repo: gitCwd, op: r.operation ?? undefined };
        },
        () => {
          if (live) sessionOp = undefined;
        },
      );
      return () => void (live = false);
    });
  });
  const gdNow = $derived(gd.mode === effective && gd.repo === gitCwd);
  const gitDiff = $derived(gdNow ? gd.diff : undefined);
  const operation = $derived(gitMode ? gitDiff?.operation : sessionOp?.repo === gitCwd ? sessionOp.op : undefined);
  const gitError = $derived(gitMode && gdNow ? gd.error : undefined);
  const gitLoading = $derived(gitMode && !gdNow);
  // Submodules of the selected repository with uncommitted changes in tracked files: `git.status` of each (git.diff of the superproject does not list them).
  const subs = $derived(repos?.list && selectedRepo ? repos.list.filter((r) => r.kind === "submodule" && r.parent === selectedRepo.path && !r.outsideRoots).slice(0, SUB_PROBES) : []);
  const subsKey = $derived(subs.map((r) => r.path).join("\n"));
  let dirty = $state.raw<{ repo: string; files: Record<string, number> }>({ repo: "", files: {} });
  let probeSeq = 0;
  $effect(() => {
    void [client, gitCwd, gitMode, hidden, ignoreSubmodules, subsKey, effective, refChoice, reload, view.state, key];
    return untrack(() => {
      if (!gitMode || hidden || ignoreSubmodules || !subs.length) return;
      let live = true;
      const seq = ++probeSeq;
      void eachLimited(subs, SUB_PARALLEL, (sub) =>
        client.request<GitStatusResult>({ type: "git.status", cwd: sub.path, exact: true }).then(
          (r) => {
            if (!live || seq !== probeSeq) return;
            const n = r.status?.files ?? 0;
            dirty = { repo: gitCwd, files: { ...(dirty.repo === gitCwd ? dirty.files : {}), [sub.path]: n } };
          },
          // The submodule cannot be read now (deinitialised, refused): its earlier count is stale.
          () => {
            if (live && seq === probeSeq) dirty = { repo: gitCwd, files: { ...(dirty.repo === gitCwd ? dirty.files : {}), [sub.path]: 0 } };
          },
        ),
      );
      return () => void (live = false);
    });
  });
  const gitList = $derived.by<GitListRow[]>(() => {
    if (!gitDiff) return [];
    const list = repos?.list;
    const base: GitListRow[] = gitRows(gitDiff, dir, list ? { top: gitCwd, repos: list } : undefined);
    if (!list) return base;
    const listedAt = (path: string) => list.find((r) => !r.outsideRoots && pathKey(r.path) === pathKey(path));
    const out = base.map((r) => {
      const rp = r.nested ?? (r.submodule ? listedAt(joinPath(gitCwd, r.rel)) : undefined);
      return rp && !rp.outsideRoots ? { ...r, repoRel: rp.rel } : r;
    });
    if (ignoreSubmodules || dirty.repo !== gitCwd) return out;
    for (const s of subs) {
      const n = dirty.files[s.path] ?? 0;
      if (n <= 0) continue;
      const path = repoDir(cwd, s.rel);
      const at = out.findIndex((r) => r.submodule && pathKey(r.path) === pathKey(path));
      if (at >= 0) out[at] = { ...out[at]!, dirty: n };
      else {
        const top = selectedRepo?.rel ?? "";
        out.push({ path, rel: top && s.rel.startsWith(`${top}/`) ? s.rel.slice(top.length + 1) : s.rel, kind: "M", submodule: {}, dirty: n, dirtyOnly: true, repoRel: s.rel });
      }
    }
    return out;
  });

  // Sides of the git modes, read for the files on screen only: the before side from the base commit, the after side from the disk.
  let sides = $state.raw<Record<string, Side>>({});
  const asked = new Set<string>();
  // Another repository: nothing of the previous one (branches, file sides, selection) stays.
  let lastRepo = untrack(() => gitCwd);
  $effect(() => {
    const c = gitCwd;
    if (lastRepo === c) return;
    lastRepo = c;
    untrack(() => {
      branches = [];
      sides = {};
      asked.clear();
      selected = undefined;
    });
  });
  let scope = $state<DiffScope>(loadDiffScope());
  const chooseScope = (s: DiffScope) => {
    scope = s;
    saveDiffScope(s);
  };
  const sessionShown = $derived(scope === "project" ? sessionRows.filter((r) => inDir(r.path, cwd)) : sessionRows);
  // Rows of the previous result by path: a row that draws the same keeps its object, so a new git.diff or side does not redraw the other rows.
  const prevRows = new Map<string, Row>();
  const gitFull = $derived.by<Row[]>(() => {
    const root = gitDiff ? repoRoot(dir, gitDiff.prefix) : dir;
    return stableRows(prevRows, gitList.map((r): Row => {
      const s = sides[r.path];
      const ok = s && s.base === gitDiff?.base;
      return {
        path: r.path,
        rel: r.rel,
        kind: r.kind,
        ...(r.untracked && { untracked: true }),
        ...(r.oldPath !== undefined && { oldPath: r.oldPath, oldShown: relPath(joinPath(root, r.oldPath), cwd) }),
        ...(r.submodule && { submodule: r.submodule }),
        ...(r.nested && { nested: r.nested }),
        ...(r.dirty && { dirty: r.dirty }),
        ...(r.dirtyOnly && { dirtyOnly: true }),
        ...(r.repoRel !== undefined && { repoRel: r.repoRel }),
        stats: r.stats ?? (ok && !r.submodule && !r.nested ? s.stats : undefined),
        ...((isLargeStats(r.stats) || (ok && s.large)) && { large: true }),
        ...(ok && !r.submodule && !r.nested && { before: s.before, after: s.after, error: s.error, notice: s.notice, image: s.image }),
      };
    }));
  });
  const rows = $derived(gitMode ? gitFull : sessionShown);
  const outside = $derived(gitMode ? 0 : sessionRows.length - sessionShown.length);
  const total = $derived(rows.reduce((a, r) => ({ added: a.added + (r.stats?.added ?? 0), removed: a.removed + (r.stats?.removed ?? 0) }), { added: 0, removed: 0 }));
  // Commit checkboxes (Uncommitted mode): rows by `path`; rows that left the list drop out, another repository starts empty.
  let checked = $state.raw<Set<string>>(new Set());
  const commitMode = $derived(effective === "uncommitted" && !!gitDiff);
  const commitRows = $derived(commitMode ? rows.filter(commitable) : []);
  $effect(() => {
    const cr = commitRows;
    untrack(() => {
      if (!checked.size) return;
      const listed = new Set(cr.map((r) => r.path));
      if ([...checked].some((p) => !listed.has(p))) checked = new Set([...checked].filter((p) => listed.has(p)));
    });
  });
  $effect(() => {
    void gitCwd;
    untrack(() => (checked = new Set()));
  });
  const toggle = (path: string) => {
    checked = checked.has(path) ? new Set([...checked].filter((p) => p !== path)) : new Set(checked).add(path);
  };
  // A commit, push or fetch of this repository ended: the list reads again.
  const op = remoteOp(() => gitCwd);
  // Rollback (GH-558): the dialog of the checked rows or of one row's paths.
  let rollbackPaths = $state.raw<string[]>();
  const opRunning = $derived(op.current.running !== undefined);
  // A repository switch only re-bases the counter (the key change reads once); only an op of the same repository bumps the reload.
  let lastSettled = untrack(() => ({ cwd: gitCwd, settled: op.current.settled }));
  $effect(() => {
    const c = gitCwd;
    const settled = op.current.settled;
    untrack(() => {
      const last = lastSettled;
      lastSettled = { cwd: c, settled };
      if (last.cwd !== c || last.settled === settled) return;
      bumpAll();
    });
  });
  let filter = $state("");
  let listWidth = $state<number | undefined>(loadListWidth());
  $effect(() => saveListWidth(listWidth));
  // No filter in the narrow accordion (OpenCode has none there).
  const q = $derived(narrow ? "" : filter.trim().toLowerCase());
  const matched = $derived(q ? rows.filter((r) => relPath(r.path, cwd).toLowerCase().includes(q)) : rows);
  const tree = $derived(fileTree(matched, cwd));
  let listView = $state(loadListView());
  const flat = $derived(narrow || listView === "list");
  // The order on screen: the tree's, or by path in the list view and the narrow accordion (OpenCode's mobile review).
  const shown = $derived(
    flat
      ? matched
          .map((r) => ({ r, k: slashed(relPath(r.path, cwd)) }))
          .sort((a, b) => a.k.localeCompare(b.k))
          .map((x) => x.r)
      : treeOrder(tree),
  );
  // The commitable files under each folder, one pass per tree (a folder row reads its own list).
  const folderFiles = $derived(commitMode ? folderPaths(tree, commitable) : new Map<string, string[]>());
  let closed = $state<Record<string, boolean>>({});
  let expanded = $state<Record<string, boolean>>({});
  // Show changes (file tree menu): Uncommitted mode, no filter hiding the file, its folders open, the file selected and scrolled to.
  let scrollTo = $state<string>();
  let panelEl = $state<HTMLDivElement>();
  $effect(() => {
    const seq = reveal?.seq;
    void seq;
    untrack(() => {
      if (!reveal) return;
      if (git !== false) pick("uncommitted");
      filter = "";
      closed = Object.fromEntries(Object.entries(closed).filter(([d]) => !(reveal.path.startsWith(d) && /[\\/]/.test(reveal.path[d.length] ?? ""))));
      selected = reveal.path;
      expanded = { ...expanded, [reveal.path]: true };
      scrollTo = reveal.path;
    });
  });
  // The virtualized lists: only the lines near the viewport are mounted, so a revealed or cycled-to row is scrolled to by index.
  let listScroll = $state<HTMLDivElement>();
  let accordionScroll = $state<HTMLDivElement>();
  let wideRows = $state<ChangesRows>();
  let narrowRows = $state<ChangesRows>();
  const wideItems = $derived(listItems(tree, closed, flat ? shown : undefined));
  const scrollRow = (path: string) => {
    const i = narrow ? shown.findIndex((r) => r.path === path) : wideItems.findIndex((it) => it.kind === "file" && it.row.path === path);
    if (i >= 0) (narrow ? narrowRows : wideRows)?.scrollToIndex(i);
    return i >= 0 && !!(narrow ? narrowRows : wideRows);
  };
  $effect(() => {
    // Re-runs while the revealed row is not in the list yet (the list and the open folders are read here).
    const p = scrollTo;
    void [wideItems, shown, closed, expanded, wideRows, narrowRows];
    if (p && untrack(() => scrollRow(p))) untrack(() => (scrollTo = undefined));
  });
  const allExpanded = $derived(shown.length > 0 && shown.every((r) => expanded[r.path]));
  const active = $derived(shown.find((r) => r.path === selected) ?? shown[0]);
  const index = $derived(active ? shown.indexOf(active) : -1);
  // GH-722: the palette's Add to prompt reads the selected row (changes-focus.ts); Rollback runs on the checked rows, else on that row.
  $effect(() => {
    const path = active?.path;
    const kind = active?.kind;
    const c = cwd;
    setChangesSelected(path !== undefined ? { path, cwd: c, deleted: kind === "D" } : undefined);
    return () => setChangesSelected(undefined);
  });
  panelAsk(
    () => "rollback",
    () => {
      const paths = commitPaths(commitRows, checked);
      const one = active && commitable(active) ? commitPaths([active], new Set([active.path])) : [];
      const list = paths.length ? paths : one;
      if (!commitMode || opRunning || !list.length) return false;
      rollbackPaths = list;
    },
  );
  // Narrow: the open rows near the viewport only (Expand all on 3000 files must not read 3000 files).
  let narrowWindow = $state.raw<[number, number]>([0, -1]);
  const wanted = $derived(
    narrow
      ? shown
          .slice(narrowWindow[0], narrowWindow[1] + 1)
          .filter((r) => expanded[r.path])
          .map((r) => r.path)
      : active
        ? [active.path]
        : [],
  );
  const wantedKey = $derived(wanted.join("\n"));
  $effect(() => {
    void [client, gitCwd, gitDiff, gitList, wantedKey, gen];
    untrack(() => {
      if (!gitDiff) return;
      const d = gitDiff;
      const want = new Set(wantedKey ? wantedKey.split("\n") : []);
      for (const r of gitList) {
        if (r.submodule || r.nested) continue;
        const id = `${gen}\n${d.base}\n${r.path}`;
        if (!want.has(r.path) || asked.has(id)) continue;
        asked.add(id);
        if (mediaKind(r.path) === "image") {
          const pane = (p: Promise<FsMediaResult>) =>
            p.then(
              (media): ImagePane => ({ media }),
              (e: RequestError): ImagePane => ({ error: readFailure(e).text, notice: readFailure(e).notice }),
            );
          Promise.all([
            r.kind === "A" || !d.base ? undefined : pane(client.request<FsMediaResult>({ type: "fs.media", cwd: gitCwd, ...ex, hash: d.base, path: r.oldPath ?? r.rel })),
            r.kind === "D" ? undefined : pane(client.request<FsMediaResult>({ type: "fs.media", path: r.path })),
          ]).then(([before, after]) => (sides = { ...sides, [r.path]: { base: d.base, image: { before, after } } }));
          continue;
        }
        const fileAt = (hash: string, path: string) => client.request<FsReadResult>({ type: "git.fileAt", cwd: gitCwd, ...ex, hash, path }).then((x) => x.content);
        Promise.all([
          r.kind === "A" || !d.base ? "" : fileAt(d.base, r.oldPath ?? r.rel),
          r.kind === "D" ? "" : client.request<FsReadResult>({ type: "fs.read", path: r.path }).then((x) => x.content),
        ]).then(
          ([before, rawAfter]) => {
            // A change that is only the line endings (git counted lines, LF against CRLF) stays visible.
            const norm = gitEol(before, rawAfter);
            const after = norm === before && rawAfter !== before && r.stats && r.stats.added + r.stats.removed > 0 ? rawAfter : norm;
            // No numstat of the daemon (binary, untracked past the limit): the stats come from the sides, bounded; none means a large diff.
            const stats = r.stats ? undefined : fileStats(before, after, r.path);
            sides = { ...sides, [r.path]: { base: d.base, before, after, stats, ...(!r.stats && !stats && { large: true }) } };
          },
          (e: RequestError) => {
            const f = readFailure(e);
            sides = { ...sides, [r.path]: { base: d.base, error: f.text, notice: f.notice } };
          },
        );
      }
    });
  });
  // A listed file changed on disk (Bash, another tool): the list and the sides are read again.
  $effect(() => {
    void [client, gitMode, gitList];
    if (!gitMode) return;
    const listed = new Set(gitList.map((r) => r.path));
    return client.onFsChanged((m) => listed.has(m.path) && bump());
  });
  // Previous/next file like OpenCode's review toolbar: cycles the listed files, also on ←/→ while focus is not in a text field.
  const cycle = (step: number) => {
    if (!shown.length) return;
    selected = shown[(index + step + shown.length) % shown.length]!.path;
    scrollTo = selected;
  };
  // Only while the file list is on screen: not behind another pane, a closed side panel or the new-session tab (display: none).
  let listEl = $state<HTMLDivElement | null>(null);
  $effect(() => {
    const n = rows.length;
    untrack(() => onCount?.(n));
  });
  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hidden || narrow || listEl?.checkVisibility?.() === false || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      // The side panel's keys stop while the popup viewer (a modal dialog without this panel) shows.
      const modal = document.querySelector('[aria-modal="true"]');
      if (modal && !modal.contains(listEl)) return;
      const target = e.target;
      // Text fields keep their caret keys; widgets with their own arrow keys (tabs, the panel resizer, menus) keep theirs.
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [role=tab], [role=separator], [role=menu], [role=listbox], [role=tree], [role=radiogroup]"))) return;
      e.preventDefault();
      cycle(e.key === "ArrowLeft" ? -1 : 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const label = (r: Row) =>
    r.nested
      ? t("files.changes.repoLabel", { path: relPath(r.path, cwd) })
      : `${t(KIND_KEY[badgeOf(r)])} ${relPath(r.path, cwd)}${r.submodule ? `, ${t("files.changes.submodule")}${r.dirty ? `, ${t("files.changes.modifiedContent")}` : ""}` : r.stats ? `, +${r.stats.added} -${r.stats.removed}` : ""}`;
  const treeRow =
    "flex min-h-11 w-full cursor-pointer items-center gap-1.5 rounded-md pr-2 text-left text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:min-h-7";
  const pad = (depth: number) => `${depth * 16 + 8}px`;

  // Nothing until first shown; after that hidden with display: none, so switching back to this pane renders and highlights nothing again.
  let shownOnce = $state(untrack(() => !hidden));
  $effect.pre(() => {
    if (!hidden && !shownOnce) shownOnce = true;
  });

  const short = (r: string) => r.replace(/^refs\/(heads|remotes)\//, "");
  const gitRef = $derived(refChoice ?? gitDiff?.ref);
  const empty = $derived(
    gitMode
      ? effective === "uncommitted"
        ? t("files.changes.noUncommitted")
        : t("files.changes.noAgainst", { ref: gitRef ? short(gitRef) : t("files.changes.theBranch") })
      : scope === "project" && sessionRows.length
        ? t("files.changes.noInProject")
        : (emptyText ?? t("files.changes.noInSession")),
  );
  const hasMessage = $derived(!!gitError || gitLoading || !rows.length);

  const selectorShown = $derived(gitMode && !!repos?.list && selectorVisible(repos.list));
  // A hunk rolls back at once, no dialog.
  const repoName = $derived(selectorShown && selectedRepo ? repoLabel(selectedRepo) : undefined);
  const rollbackHunk = (row: Row, hunk: { newStart: number; lines: string[] }) =>
    void runRemoteOp(client, { type: "git.rollbackHunk", cwd: gitCwd, ...(repo && { exact: true as const }), path: row.rel!, hunk }, ofRepo(t("files.changes.rolledBackHunk", { name: filePath(row.path, cwd).name }), repoName), ofRepo(t("files.changes.rollingBack"), repoName), onGitWrite);
  const hunkProps = (r: Row) => (commitMode && (r.kind === "M" || r.kind === "R") && !r.submodule && !r.nested && r.rel !== undefined ? { onHunk: (h: { newStart: number; lines: string[] }) => rollbackHunk(r, h), hunkDisabled: opRunning } : {});
  const rowElOf = (path: string) => [...document.querySelectorAll<HTMLElement>('[data-testid="changed-file"]')].find((e) => e.dataset.path === path);
  /** GH-612: Open, Copy path, Copy relative path, then open in an app (not for a repository or submodule row; disabled once the file is deleted). */
  const rowSections = (r: Row): RowMenuItem[][] => {
    if (r.nested || r.submodule) return [];
    const local = openExt?.canOpen(cwd) ? openExt : undefined;
    return [
      [
        { label: t("files.menu.open"), testId: "row-open", run: () => onOpen(r.path) },
        ...(onCopy
          ? [
              { label: t("files.menu.copyPath"), testId: "row-copyPath", run: () => (onCopy(r.path, "path"), tipOpenInFileManager(!!local && r.kind !== "D", () => reopenMenu(rowElOf(r.path), '[data-testid$="ext-menu-reveal"]'))) },
              { label: t("files.menu.copyRel"), testId: "row-copyRel", run: () => onCopy(relPath(r.path, cwd), "relative path") },
            ]
          : []),
      ],
      local ? externalEntries({ isDir: false, editors: local.editors, local: local.isLocal(cwd), disabled: r.kind === "D" }).map((x) => ({ label: x.label, title: x.title, testId: `row-${x.testId}`, disabled: x.disabled, run: () => local.run(r.path, x.how, cwd) })) : [],
    ];
  };
  const branchList = $derived(gitRef && !branches.includes(gitRef) ? [gitRef, ...branches] : branches);
  const modeItems = $derived(DIFF_MODES.map((m) => ({ value: m.value as string, label: t(MODE_KEY[m.value]), disabled: m.git && git === false })));
  const branchItems = $derived(branchList.map((b) => ({ value: b, label: short(b) })));
</script>

<!-- The row of a changed file wrapped by its context menu (right click, long press or Shift+F10): `node` receives the trigger props. -->
{#snippet rowMenu(r: Row, node: ChildSnippet)}
  <RollbackMenu child={node} sections={rowSections(r)} enabled={commitMode && commitable(r) && !opRunning} onRollback={() => (rollbackPaths = commitPaths([r], new Set([r.path])))} onMention={onSend && r.kind !== "D" ? () => onSend(fileMention(r.path, cwd)) : undefined} />
{/snippet}

{#snippet rowCheck(r: Row, className?: string)}
  {#if commitMode && commitable(r)}
    <label class={cn("flex size-11 shrink-0 cursor-pointer items-center justify-center md:size-7", className)}>
      <input type="checkbox" class="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-ring" checked={checked.has(r.path)} onchange={() => toggle(r.path)} aria-label={t("files.changes.checkFile", { path: relPath(r.path, cwd) })} data-testid="commit-check" data-path={r.path} />
    </label>
  {/if}
{/snippet}

<!-- Folder checkbox (tree view): checks or clears every commitable file under it; a mixed folder shows indeterminate. -->
{#snippet folderCheck(d: Folder)}
  {@const paths = folderFiles.get(d.path) ?? []}
  {#if paths.length}
    {@const n = paths.filter((p) => checked.has(p)).length}
    {@const all = n === paths.length}
    <label class="-mr-1 flex size-11 shrink-0 cursor-pointer items-center justify-center md:size-7">
      <input
        type="checkbox"
        class="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-ring"
        checked={all}
        indeterminate={n > 0 && !all}
        onchange={() => {
          const own = new Set(paths);
          checked = all ? new Set([...checked].filter((p) => !own.has(p))) : new Set([...checked, ...paths]);
        }}
        aria-label={t("files.changes.checkFolder", { path: d.path })}
        data-testid="commit-check-folder"
        data-path={d.path}
      />
    </label>
  {/if}
{/snippet}

{#snippet rowIcon(r: Row)}
  {#if r.nested}
    <RepoIcon kind="nested" />
  {:else if r.submodule}
    <ArchiveIcon class="size-4 shrink-0" aria-hidden="true" />
  {:else}
    <FileIcon path={r.path} class="size-4 shrink-0" />
  {/if}
{/snippet}

{#snippet fileItem(r: Row, depth: number, start: number)}
  {#snippet inner({ props }: { props: Record<string, unknown> })}
    <li {...props} class={cn("absolute top-0 left-0 h-7 w-full", commitMode && "flex items-center")} style:transform="translateY({start}px)" style:padding-left={commitMode ? `${depth * 16}px` : undefined}>
      {@render rowCheck(r, "-mr-1")}
      <button
        class={cn(treeRow, r === active && "bg-secondary text-foreground")}
        style:padding-left={commitMode ? undefined : pad(depth)}
        aria-current={r === active}
        title={r.path}
        aria-label={label(r)}
        onclick={() => (selected = r.path)}
        data-testid="changed-file"
        data-part="changed-file"
        data-path={r.path}
      >
        {@render rowIcon(r)}
        <span class="min-w-0 flex-1 truncate">
          {#if flat && filePath(r.path, cwd).dir}<span class="text-faint">{#key r.path}{slashed(filePath(r.path, cwd).dir.replace(/[\\/]$/, ""))}{/key}/</span>{/if}{filePath(r.path, cwd).name}
        </span>
        {#if r.submodule}<SubmoduleBadge />{/if}
        {#if r.nested}<RepoBadge />{/if}
        <!-- OpenCode's v2 tree marks added and deleted files; M shows in the diff header only. -->
        {#if r.kind !== "M" && !r.nested}<KindBadge kind={r.kind} untracked={r.untracked} />{/if}
      </button>
    </li>
  {/snippet}
  {@render rowMenu(r, inner)}
{/snippet}

<!-- OpenCode's FileTree: a folder row (chevron, open by default) above its files; a file row with its type icon and A/D. Every line is `start` px down the virtual list. -->
{#snippet folderLine(d: Folder, depth: number, start: number)}
  <li class="absolute top-0 left-0 h-7 w-full" style:transform="translateY({start}px)">
    <div class={commitMode ? "flex items-center" : undefined} style:padding-left={commitMode ? `${depth * 16}px` : undefined}>
      {@render folderCheck(d)}
      <button class={treeRow} style:padding-left={commitMode ? undefined : pad(depth)} aria-expanded={!closed[d.path]} onclick={() => (closed = { ...closed, [d.path]: !closed[d.path] })} data-testid="changed-folder">
        {#if closed[d.path]}<ChevronRightIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />{:else}<ChevronDownIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />{/if}
        <span class="min-w-0 flex-1 truncate">{d.name}</span>
      </button>
    </div>
  </li>
{/snippet}

{#snippet wideLine(i: number, start: number)}
  {@const it = wideItems[i]}
  {#if it?.kind === "folder"}
    {@render folderLine(it.folder, it.depth, start)}
  {:else if it}
    {@render fileItem(it.row, it.depth, start)}
  {/if}
{/snippet}

{#snippet narrowLine(i: number, start: number, measure: (node: Element) => { destroy(): void })}
  {@const r = shown[i]}
  {#if r}
    {@const path = r.path}
    {@const fp = filePath(path, cwd)}
    {@const open = !!expanded[path]}
    <li class="absolute top-0 left-0 w-full border-b" style:transform="translateY({start}px)" data-index={i} use:measure>
      {#snippet accordionRow({ props }: { props: Record<string, unknown> })}
        <div {...props} class="flex items-center">
          {@render rowCheck(r, "ml-1")}
          <button
            class="flex min-h-11 w-full cursor-pointer items-center gap-2 px-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            aria-expanded={open}
            title={path}
            aria-label={label(r)}
            onclick={() => (expanded = { ...expanded, [path]: !expanded[path] })}
            data-testid="changed-file"
            data-part="changed-file"
            data-path={path}
          >
            {@render rowIcon(r)}
            <span class="min-w-0 flex-1 truncate">
              {#if fp.dir}<span class="text-muted-foreground">{#key r.path}{slashed(fp.dir.replace(/[\\/]$/, ""))}{/key}/</span>{/if}{fp.name}
            </span>
            {#if r.submodule}<SubmoduleBadge />{/if}
            {#if r.nested}<RepoBadge />{/if}
            {#if r.kind !== "M" && !r.nested}<span class={cn("shrink-0 text-xs", KIND_COLOR[badgeOf(r)])}>{t(KIND_KEY[badgeOf(r)])}</span>{/if}
            {#if r.stats}<StatsText stats={r.stats} />{/if}
            {#if open}<ChevronDownIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />{:else}<ChevronRightIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />{/if}
          </button>
        </div>
      {/snippet}
      {@render rowMenu(r, accordionRow)}
      {#if open}
        <FileDiff row={r} {cwd} {style} {onOpen} inline git={gitMode} branchMode={effective === "branch"} onShowRepo={chooseRepo} {...hunkProps(r)} {onSend} />
      {/if}
    </li>
  {/if}
{/snippet}

{#snippet modeSelect()}
  <Select
    repick
    value={mode}
    items={modeItems}
    onValueChange={(v) => {
      if (!v) return;
      pick(v as DiffMode);
      offer("diffMode", { mode: v as DiffMode, def: loadDiffMode(), streak: streak(v) }, () => saveDiffMode(v as DiffMode));
    }}
  >
    <SelectTrigger aria-label={t("files.changes.diffMode")} data-testid="diff-mode" class={cn("min-w-0", narrow ? "flex-1 data-[size=default]:h-11" : "w-40 shrink-0 data-[size=default]:h-7")}>
      <SelectValue>
        {#snippet children(v)}{v ? t(MODE_KEY[v as DiffMode]) : ""}{/snippet}
      </SelectValue>
    </SelectTrigger>
    <SelectContent alignItemWithTrigger={false} class="min-w-44">
      {#each DIFF_MODES as m (m.value)}
        <SelectItem value={m.value} label={t(MODE_KEY[m.value])} disabled={m.git && git === false} data-testid={`diff-mode-${m.value}`} class="max-md:min-h-11">
          <span class="flex flex-col">
            {t(MODE_KEY[m.value])}
            {#if m.git && git === false}<span class="text-muted-foreground text-xs">{t("files.changes.needsGit")}</span>{/if}
          </span>
        </SelectItem>
      {/each}
    </SelectContent>
  </Select>
{/snippet}

{#snippet repoSelect()}
  {#if selectorShown && repos?.list}
    <RepoSelector list={repos.list} truncated={repos.truncated} selected={selectedRepo} onSelect={chooseRepo} />
  {/if}
{/snippet}

{#snippet branchSelect()}
  <Select value={gitRef ?? ""} items={branchItems} onValueChange={(v) => v && pick("branch", v)} disabled={!branchList.length}>
    <SelectTrigger
      aria-label={t("files.changes.compare")}
      title={gitDiff?.base ? t("files.changes.mergeBase", { sha: gitDiff.base.slice(0, 8) }) : undefined}
      data-testid="diff-branch"
      class={cn("min-w-0", narrow ? "w-full data-[size=default]:h-11" : "w-44 shrink-0 data-[size=default]:h-7")}
    >
      <SelectValue>
        {#snippet children(v)}{v ? short(v) : t("files.changes.pickBranch")}{/snippet}
      </SelectValue>
    </SelectTrigger>
    <SelectContent alignItemWithTrigger={false} class="min-w-44">
      {#each branchList as b (b)}
        <SelectItem value={b} label={short(b)} data-testid={`diff-branch-${b}`} class="max-md:min-h-11">
          {short(b)}
        </SelectItem>
      {/each}
    </SelectContent>
  </Select>
{/snippet}

{#snippet scopeGroup()}
  <div class="flex rounded-md bg-secondary p-0.5" role="group" aria-label={t("files.changes.filesShown")}>
    {#each SCOPES as s (s)}
      <Button
        size="sm"
        variant="ghost"
        aria-pressed={scope === s}
        class={cn("h-6 px-2 text-xs max-md:h-11 max-md:px-3 max-md:text-sm", scope === s && "bg-card shadow-xs hover:bg-card")}
        onclick={() => chooseScope(s)}
        data-testid={`diff-scope-${s}`}
      >
        {s === "project" ? t("files.changes.project") : t("files.changes.all")}
      </Button>
    {/each}
  </div>
{/snippet}

{#snippet counts()}
  {#if rows.length > 0}
    <span class="truncate font-medium">
      {t("files.changes.count", { count: rows.length })}
    </span>
    {#if rows.some((r) => r.stats)}<StatsText stats={total} />{/if}
  {/if}
{/snippet}

{#snippet hiddenNote()}
  {#if outside > 0}
    <span class="text-muted-foreground text-xs" data-testid="scope-hidden">
      {t("files.changes.outsideHidden", { count: outside })}
    </span>
  {/if}
{/snippet}

{#snippet message()}
  {#if gitError}
    <p role="alert" class="p-3 text-destructive" data-testid="changes-error">
      {gitError}
    </p>
  {:else if gitLoading}
    <p class="p-3 text-muted-foreground" data-testid="changes-loading">
      {t("files.changes.loading")}
    </p>
  {:else if !rows.length}
    <div class="m-auto flex flex-col items-center gap-2 p-4 text-muted-foreground" data-testid="changes-empty">
      <FileDiffIcon class="size-5 text-faint" aria-hidden="true" />
      {empty}
    </div>
  {/if}
{/snippet}

{#if shownOnce}
  <div bind:this={panelEl} class="flex min-h-0 flex-1 flex-col" {hidden} data-testid="changes-panel">
    {#if narrow}
      <div class="shrink-0 border-b">
        <div class="flex h-14 items-center gap-2 px-3">
          {@render modeSelect()}
          <div class="flex items-center gap-2 max-md:gap-2" data-testid="changes-actions">
            {#if rows.length > 0}
              <Button size="sm" variant="outline" class="h-11" onclick={() => (expanded = allExpanded ? {} : Object.fromEntries(shown.map((r) => [r.path, true])))} data-testid="expand-all">
                {#if allExpanded}<ChevronsDownUpIcon />{:else}<ChevronsUpDownIcon />{/if} {allExpanded ? t("files.changes.collapseAll") : t("files.changes.expandAll")}
              </Button>
            {/if}
            {#if onExpand}
              <Button size="icon-sm" variant="ghost" class="size-11" onclick={onExpand} title={t("files.changes.viewer")} aria-label={t("files.changes.viewerLong")} data-testid="changes-popout">
                <Maximize2Icon />
              </Button>
            {/if}
            <Button
              size="icon-sm"
              variant="ghost"
              class="size-11"
              onclick={() => {
                bumpAll();
                onReload?.();
              }}
              title={t("files.reloadFromDisk")}
              aria-label={t("files.reloadFromDisk")}
            >
              <RotateCwIcon />
            </Button>
          </div>
        </div>
        {#if selectorShown && repos?.list}<div class="flex min-h-11 items-center border-t px-3" data-testid="repo-row">{@render repoSelect()}</div>{/if}
        {#if effective === "branch"}<div class="flex min-h-11 items-center border-t px-3" data-testid="branch-row">{@render branchSelect()}</div>{/if}
        {#if rows.length > 0 || !gitMode}
          <div class="flex min-h-11 items-center gap-2 border-t px-3">
            {@render counts()}
            {@render hiddenNote()}
            <div class="ml-auto flex items-center">{#if !gitMode}{@render scopeGroup()}{/if}</div>
          </div>
        {/if}
      </div>
    {:else}
      <div class="flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-1">
        {@render modeSelect()}
        {@render repoSelect()}
        {#if effective === "branch"}{@render branchSelect()}{/if}
        {@render counts()}
        <div class="ml-auto flex items-center gap-1" data-testid="changes-actions">
          {#if shown.length > 0}
            <span class="font-mono text-muted-foreground text-xs" data-testid="file-position">
              {index + 1}/{shown.length}
            </span>
          {/if}
          <Button size="icon-sm" variant="ghost" disabled={!shown.length} onclick={() => cycle(-1)} title={t("files.changes.prevTitle")} aria-label={t("files.changes.prev")}>
            <ArrowLeftIcon />
          </Button>
          <Button size="icon-sm" variant="ghost" disabled={!shown.length} onclick={() => cycle(1)} title={t("files.changes.nextTitle")} aria-label={t("files.changes.next")}>
            <ArrowRightIcon />
          </Button>
          {#if onExpand}
            <Button size="icon-sm" variant="ghost" onclick={onExpand} title={t("files.changes.viewer")} aria-label={t("files.changes.viewerLong")} data-testid="changes-popout">
              <Maximize2Icon />
            </Button>
          {/if}
          <Button
            size="icon-sm"
            variant="ghost"
            onclick={() => {
              bumpAll();
              onReload?.();
            }}
            title={t("files.reloadFromDisk")}
            aria-label={t("files.reloadFromDisk")}
          >
            <RotateCwIcon />
          </Button>
          <div class="flex rounded-md bg-secondary p-0.5" role="group" aria-label={t("files.diffView")}>
            {#each STYLES as s (s)}
              <Button
                size="icon-sm"
                variant="ghost"
                aria-pressed={style === s}
                aria-label={s === "unified" ? t("files.diffUnified") : t("files.diffSplit")}
                title={s === "unified" ? t("files.diffUnified") : t("files.diffSplit")}
                class={cn(style === s && "bg-card shadow-xs hover:bg-card")}
                onclick={() => choose(s)}
                data-testid={`diff-${s}`}
              >
                {#if s === "unified"}<Rows2Icon />{:else}<Columns2Icon />{/if}
              </Button>
            {/each}
          </div>
        </div>
      </div>
    {/if}
    {#if git === false && mode !== "session"}
      <p role="status" class="border-b px-3 py-1.5 text-muted-foreground" data-testid="changes-not-git">
        {t("files.changes.notGit")}
      </p>
    {/if}
    {#if operation}
      <ConflictBanner {client} cwd={gitCwd} exact={!!repo} {operation} {repoName} {onOpen} {onResolve} />
    {/if}
    {#if commitMode && !operation}
      <CommitBox {client} cwd={gitCwd} {project} exact={!!repo} {repoName} rows={commitRows} {checked} onChecked={(c: Set<string>) => (checked = c)} base={gitDiff?.base} onCommitted={onGitWrite} onRollback={(p: string[]) => (rollbackPaths = p)} />
      <RollbackDialog
        {client}
        cwd={gitCwd}
        exact={!!repo}
        {repoName}
        paths={rollbackPaths}
        onClose={() => (rollbackPaths = undefined)}
        onDone={(p: string[]) => {
          checked = new Set([...checked].filter((x) => !p.includes(commitRows.find((r) => r.path === x)?.rel ?? "")));
          onGitWrite?.();
        }}
      />
    {/if}
    <!-- The result of a Continue or Abort stays after the banner is gone, in every mode. -->
    {#if git !== false}<GitOpResult cwd={gitCwd} {...OP_RESULT_IDS} />{/if}
    {#if hasMessage}
      <div class="flex min-h-0 flex-1 flex-col overflow-auto">
        {@render message()}
        <!-- A scope that hides every file still offers the way back. -->
        {#if !gitMode && !narrow}<div class="mx-auto pb-4">{@render scopeGroup()}</div>{/if}
      </div>
    {:else if narrow}
      <!-- OpenCode's mobile review: an accordion of the files, each diff under its row. -->
      <div bind:this={accordionScroll} class="min-h-0 flex-1 overflow-auto p-3">
        <!-- Each line has a bottom border; the last one is hidden under the frame's. -->
        <div class="overflow-hidden rounded-lg border [&>ul]:-mb-px">
          <ChangesRows
            bind:this={narrowRows}
            scroller={() => accordionScroll}
            count={shown.length}
            size={44}
            dynamic
            keyOf={(i) => shown[i]?.path ?? String(i)}
            line={narrowLine}
            label={t("files.changes.changedFiles")}
            onWindow={(first, last) => (narrowWindow = [first, last])}
          />
        </div>
        {#if gitDiff?.truncated}<p class="p-2 text-muted-foreground text-xs">{t("files.changes.listCut")}</p>{/if}
      </div>
    {:else}
      <!-- OpenCode's review file sidebar (240px, 200px in a narrow panel, resizable): filter and folder tree beside the diff. -->
      <div class="@container flex min-h-0 flex-1">
        <div bind:this={listEl} class={cn("flex shrink-0 flex-col border-r", !listWidth && "w-50 @2xl:w-60")} style={listWidth ? `width: min(${listWidth}px, calc(100% - 240px))` : undefined}>
          <label class="relative flex items-center px-2 pt-2 pb-1">
            <SearchIcon class="pointer-events-none absolute left-4 size-4 text-faint" aria-hidden="true" />
            <input
              type="search"
              bind:value={filter}
              placeholder={t("files.filter")}
              aria-label={t("files.filter")}
              class="h-8 w-full rounded-md bg-secondary/60 pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="changes-filter"
            />
            <Button
              size="icon-sm"
              variant="ghost"
              class="ml-1 shrink-0"
              aria-pressed={listView === "list"}
              title={listView === "list" ? t("files.changes.viewTree") : t("files.changes.viewList")}
              aria-label={listView === "list" ? t("files.changes.viewTree") : t("files.changes.viewList")}
              onclick={() => {
                const v = listView === "list" ? "tree" : "list";
                listView = v;
                saveListView(v);
              }}
              data-testid="changes-list-view"
            >
              {#if listView === "list"}<ListTreeIcon />{:else}<ListIcon />{/if}
            </Button>
          </label>
          {#if !gitMode}
            <div class="flex items-center gap-2 px-2 pb-1">
              {@render scopeGroup()}
              {@render hiddenNote()}
            </div>
          {/if}
          {#if !shown.length}<p class="px-3 py-2 text-muted-foreground">{t("files.changes.noMatch")}</p>{/if}
          <div bind:this={listScroll} class="min-h-0 flex-1 overflow-auto p-1">
            <ChangesRows bind:this={wideRows} scroller={() => listScroll} count={wideItems.length} size={30} keyOf={(i) => (wideItems[i]?.kind === "folder" ? `d:${wideItems[i].folder.path}` : `f:${wideItems[i]?.row.path ?? i}`)} line={wideLine} label={t("files.changes.changedFiles")} />
          </div>
          {#if gitDiff?.truncated}<p class="border-t p-2 text-muted-foreground text-xs">{t("files.changes.listCut")}</p>{/if}
        </div>
        <ListResizer bind:list={listEl} width={listWidth} onResize={(w) => (listWidth = w)} />
        {#if active}
          {#key active.path}
            <FileDiff row={active} {cwd} {style} {onOpen} git={gitMode} branchMode={effective === "branch"} onShowRepo={chooseRepo} {...hunkProps(active)} {onSend} />
          {/key}
        {/if}
      </div>
    {/if}
  </div>
{/if}
