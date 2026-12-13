<script lang="ts">
  // Find in files (Ctrl+Shift+F): content search over the session's project through `fs.grep` (git grep), results grouped by
  // file with context lines and highlighted hits. Modal like Quick open; Enter or a click opens the match at its line.
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import EyeIcon from "@lucide/svelte/icons/eye";
  import MinusIcon from "@lucide/svelte/icons/minus";
  import RegexIcon from "@lucide/svelte/icons/regex";
  import ReplaceAllIcon from "@lucide/svelte/icons/replace-all";
  import ReplaceIcon from "@lucide/svelte/icons/replace";
  import SearchIcon from "@lucide/svelte/icons/search";
  import { onMount, untrack } from "svelte";
  import type { FsGrepResult, FsReplaceResult, ReplaceFile, ReplaceLine } from "@claude-ui/protocol";
  import type { RequestError } from "@web/client.ts";
  import { fileCheckState, type FindEntry, lineSegments, loadFindHistory, loadReplaceOpen, matchRows, pushFindHistory, replaceRequestFiles, saveFindHistory, saveReplaceOpen, skippedRows, splitUnsaved } from "@web/find-in-files.ts";
  import { isImeKey } from "@web/ime.ts";
  import FileIcon from "@/components/app/file-icon.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { FindQuery, FindReplace } from "./find-in-files.types.ts";

  const DEBOUNCE_MS = 250;
  const iconBtn = "grid size-7 shrink-0 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40 pointer-coarse:size-11";
  const toggle = "grid size-7 shrink-0 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground pointer-coarse:size-11";

  /** `initialQuery` (the editor's selection) is searched at once and selected, so typing replaces it. Esc or opening a match saves the search in the history (Up/Down in the boxes). */
  interface Props {
    connected: boolean;
    initialQuery?: string;
    /** The "Replace in files" command: opens with the replace row shown (and focused when a query is prefilled). */
    initialReplace?: boolean;
    /** Dry run (preview) and apply of `fs.replace`. */
    onReplace: (r: FindReplace) => Promise<FsReplaceResult>;
    /** Undo of an applied replace; `unsaved`: relative paths with unsaved editor edits. */
    onUndo: (id: string, unsaved: string[]) => Promise<FsReplaceResult>;
    /** True when the file (relative path) has an editor tab with unsaved edits. */
    isUnsaved: (path: string) => boolean;
    /** A blank query only cancels the running search. */
    onSearch: (q: FindQuery) => Promise<FsGrepResult>;
    onOpen: (path: string, line: number) => void;
    onClose: () => void;
  }
  let { connected, initialQuery, initialReplace, onSearch, onReplace, onUndo, isUnsaved, onOpen, onClose }: Props = $props();

  type Err = { code?: string; message: string };
  type Preview = { found: FsGrepResult; replace: string; lines: Map<string, ReplaceLine>; files: Map<string, ReplaceFile> };
  type Summary = { kind: "replaced" | "undone"; res: FsReplaceResult; unsaved: string[]; sent: string[] };

  let query = $state(untrack(() => initialQuery) ?? "");
  let regex = $state(false);
  let globs = $state("");
  let choice = $state<boolean>();
  let found = $state.raw<{ key: string; res: FsGrepResult }>();
  let error = $state.raw<Err>();
  let busy = $state(false);
  let active = $state(0);
  let replaceOpen = $state(untrack(() => initialReplace) ?? loadReplaceOpen());
  let replace = $state("");
  let excluded = $state.raw<Set<string>>(new Set());
  let preview = $state.raw<Preview>();
  let replaceError = $state.raw<Err>();
  let previewBusy = $state(false);
  let running = $state(false);
  let rerun = $state(0);
  let summary = $state.raw<Summary>();
  let input = $state<HTMLInputElement>();
  let replaceInput = $state<HTMLInputElement>();
  let dialog = $state<HTMLDivElement>();
  let list = $state<HTMLDivElement>();
  let lastKey: string | undefined;
  let lastDry: string | undefined;
  let first = !!untrack(() => initialQuery);
  let searched = false;
  let history: FindEntry[] = loadFindHistory();
  let pos = -1;
  let draft: FindEntry = { query: "", globs: "" };

  const key = $derived(JSON.stringify([query, regex, globs, choice]));
  const res = $derived(found?.res);
  const rows = $derived(matchRows(res));
  const ignored = $derived(choice ?? res?.includeIgnored ?? false);
  const settled = $derived(found?.key === key);

  onMount(() => {
    if (initialReplace && initialQuery) return replaceInput?.focus();
    input?.focus();
    if (initialQuery) input?.select();
  });
  // The panel closing stops the running search.
  onMount(() => () => void (searched && onSearch({ query: "", regex: false, globs: "" }).catch(() => {})));

  $effect(() => {
    const k = key;
    const on = connected;
    rerun;
    return untrack(() => {
      const send = (q: FindQuery) => ((searched = true), onSearch(q));
      if (!on) return void (error = { message: t("app.find.notConnected") });
      if (!query.trim()) {
        if (searched) void send({ query: "", regex, globs }).catch(() => {});
        searched = false;
        found = undefined;
        error = undefined;
        return void (busy = false);
      }
      let current = true;
      busy = true;
      const go = () =>
        send({ query, regex, globs, includeIgnored: choice })
          .then((r) => {
            if (!current) return;
            if (lastKey !== k) ((excluded = new Set()), (summary = undefined));
            lastKey = k;
            lastDry = undefined;
            found = { key: k, res: r };
            active = 0;
            error = undefined;
          })
          .catch((e: RequestError) => current && ((found = undefined), (error = { code: e.code, message: e.message })))
          .finally(() => current && (busy = false));
      if (first) {
        first = false;
        void go();
        return () => void (current = false);
      }
      const timer = setTimeout(go, DEBOUNCE_MS);
      return () => ((current = false), clearTimeout(timer));
    });
  });
  // The preview: a dry run of the replacement over every match line of the settled search (same code that writes).
  $effect(() => {
    const f = found;
    const rep = replace;
    const open = replaceOpen;
    const on = connected;
    return untrack(() => {
      if (!open || !on || !f || f.key !== key) return;
      const r0 = f.res;
      const all = replaceRequestFiles(r0, new Set());
      if (!all.length) return void (preview = undefined);
      let current = true;
      previewBusy = true;
      const go = () => {
        lastDry = rep;
        onReplace({ query, regex, replace: rep, dryRun: true, files: all })
          .then((r) => {
            if (!current) return;
            const lines = new Map<string, ReplaceLine>();
            const files = new Map<string, ReplaceFile>();
            for (const x of r.files) {
              files.set(x.path, x);
              for (const l of x.lines ?? []) lines.set(`${x.path}:${l.n}`, l);
            }
            preview = { found: r0, replace: rep, lines, files };
            replaceError = undefined;
          })
          .catch((e: RequestError) => current && ((preview = undefined), (replaceError = { code: e.code, message: e.message })))
          .finally(() => current && (previewBusy = false));
      };
      if (lastDry !== rep && lastDry !== undefined) {
        const timer = setTimeout(go, DEBOUNCE_MS);
        return () => ((current = false), clearTimeout(timer));
      }
      go();
      return () => void (current = false);
    });
  });

  const remember = () => {
    history = pushFindHistory(history, { query, globs });
    saveFindHistory(history);
  };
  const toggleReplace = () => {
    saveReplaceOpen(!replaceOpen);
    replaceOpen = !replaceOpen;
  };
  const open = (r: { path: string; line: number }) => (remember(), onOpen(r.path, r.line));
  const ready = $derived(replaceOpen && settled && !!found && preview?.found === found.res && preview.replace === replace && !previewBusy);
  const pv = $derived(ready ? preview : undefined);
  // Lines that cannot be replaced (the JS regex finds nothing, or the file is skipped) are never checked.
  const disabled = $derived.by(() => {
    const d = new Set<string>();
    if (pv) for (const r of rows) if (pv.lines.get(r.key)?.none || pv.files.get(r.path)?.skipped) d.add(r.key);
    return d;
  });
  const blocked = $derived(new Set([...excluded, ...disabled]));
  const checkedCount = $derived(replaceRequestFiles(res, blocked));
  const toggleKeys = (keys: string[], on: boolean) => {
    const n = new Set(excluded);
    for (const k of keys) on ? n.delete(k) : n.add(k);
    excluded = n;
  };
  const fileKeys = (path: string) => rows.filter((r) => r.path === path && !disabled.has(r.key)).map((r) => r.key);
  const canApply = $derived(connected && ready && !replaceError && !running && checkedCount.length > 0);
  const fail = (e: RequestError) => void (replaceError = { code: e.code, message: e.message });
  const apply = async (file?: string) => {
    if (!found || !ready) return;
    const { send, unsaved } = splitUnsaved(replaceRequestFiles(found.res, blocked, file), isUnsaved);
    const sent = send.map((f) => f.path);
    running = true;
    replaceError = undefined;
    try {
      const r: FsReplaceResult = send.length
        ? await onReplace({ query, regex, replace, dryRun: false, files: send.map((f) => ({ ...f, mtime: pv?.files.get(f.path)?.mtime, size: pv?.files.get(f.path)?.size })) })
        : { files: [], changedFiles: 0, changedLines: 0 };
      summary = { kind: "replaced", res: r, unsaved, sent };
      rerun++;
    } catch (e) {
      fail(e as RequestError);
    } finally {
      running = false;
    }
  };
  const undo = async () => {
    const id = summary?.res.undoId;
    if (!id) return;
    const unsaved = summary!.sent.filter(isUnsaved);
    running = true;
    replaceError = undefined;
    try {
      const r = await onUndo(id, unsaved);
      summary = { kind: "undone", res: r, unsaved, sent: [] };
      rerun++;
    } catch (e) {
      fail(e as RequestError);
      summary = undefined;
    } finally {
      running = false;
    }
  };
  const step = (d: number) => void (rows.length && (active = (active + d + rows.length) % rows.length));
  const older = (d: 1 | -1) => {
    const next = Math.min(Math.max(pos + d, -1), history.length - 1);
    if (next === pos) return;
    if (pos === -1) draft = { query, globs };
    pos = next;
    const e = next === -1 ? draft : history[history.length - 1 - next]!;
    query = e.query;
    globs = e.globs;
  };

  // Window capture: the dialog owns these keys wherever focus is, so Esc never reaches SessionPane's interrupt listener.
  const onKeyDown = (e: KeyboardEvent) => {
    if (isImeKey(e)) return;
    const target = e.target as HTMLElement;
    const inList = !!list?.contains(target);
    const pick = settled ? rows[active] : undefined;
    if (e.key === "Tab" && dialog) {
      const f = [...dialog.querySelectorAll<HTMLElement>("input, button:not([tabindex='-1']), [tabindex='0']")];
      const wrap = e.shiftKey ? target === f[0] : target === f[f.length - 1];
      if (wrap) (e.preventDefault(), f[e.shiftKey ? f.length - 1 : 0]?.focus());
      return;
    }
    if (e.key === "Escape") {
      if (query.trim()) remember();
    } else if (e.key === "Enter") {
      if (target.tagName === "BUTTON") return;
      if (replaceOpen && inList && (e.ctrlKey || e.metaKey)) {
        if (pick && canApply) void apply(pick.path);
      } else if (e.ctrlKey || e.metaKey) return;
      else if (pick) open(pick);
    } else if (e.key === " " && replaceOpen && target === list) {
      if (pick && !disabled.has(pick.key)) {
        const keys = e.shiftKey ? fileKeys(pick.path) : [pick.key];
        toggleKeys(keys, e.shiftKey ? fileCheckState(res!.files.find((f) => f.path === pick.path)!, excluded, disabled) !== "all" : excluded.has(pick.key));
      }
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const d = e.key === "ArrowDown" ? 1 : -1;
      if (inList) step(d);
      else if (target === input || target.dataset.testid === "find-globs") older(d === 1 ? -1 : 1);
    } else return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") onClose();
  };

  const notes = $derived(
    [
      res?.stopped === "matches" || res?.stopped === "files" || res?.stopped === "bytes" ? t("app.find.truncated", { matches: res.matches, files: res.files.length }) : undefined,
      res?.stopped === "time" ? t("app.find.timeout") : undefined,
      res?.cut ? t("app.find.cut") : undefined,
    ].filter(Boolean),
  );
  const status = $derived(
    !connected
      ? undefined
      : busy && !res
        ? t("app.find.searching")
        : res
          ? res.matches
            ? t("app.find.count", { matches: t("app.find.matchCount", { count: res.matches }), files: t("app.find.fileCount", { count: res.files.length }) })
            : t("app.find.none")
          : undefined,
  );
  const rowIndex = $derived(new Map(rows.map((r, i) => [r.key, i])));
  const rowsSkipped = $derived(summary ? skippedRows(summary.res, summary.unsaved) : []);
  const scrollActive = (el: HTMLElement, on: boolean) => void (on && el.scrollIntoView?.({ block: "nearest" }));
</script>

<svelte:window onkeydowncapture={onKeyDown} />

<div class="fixed inset-0 z-50 flex justify-center px-3 pt-[max(48px,calc((100dvh-640px)/2))]">
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="absolute inset-0 bg-overlay" onclick={onClose} aria-hidden="true" data-testid="find-in-files-backdrop"></div>
  <div
    bind:this={dialog}
    role="dialog"
    aria-modal="true"
    aria-label={t("app.find.title")}
    class="relative flex max-h-[min(100dvh-96px,640px)] min-h-70 w-full max-w-200 flex-col self-start rounded-2xl border bg-popover text-popover-foreground shadow-floating"
    data-testid="find-in-files"
  >
    <div class="flex gap-1 p-1.5">
      <button type="button" aria-expanded={replaceOpen} aria-label={t("app.find.replaceToggle")} title={t("app.find.replaceToggle")} class="{iconBtn} mt-1" onclick={toggleReplace} data-testid="find-replace-toggle">
        {#if replaceOpen}<ChevronDownIcon class="size-4" />{:else}<ChevronRightIcon class="size-4" />{/if}
      </button>
      <div class="flex min-w-0 flex-1 flex-col gap-1.5">
        <div class="flex h-9 items-center gap-2 rounded-md bg-secondary/60 pl-3 pr-1 focus-within:bg-secondary hover:bg-secondary pointer-coarse:h-11">
          <SearchIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />
          <input
            bind:this={input}
            aria-label={t("app.find.search")}
            placeholder={t("app.find.search")}
            autocomplete="off"
            spellcheck={false}
            class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground max-md:text-base"
            value={query}
            oninput={(e) => ((query = e.currentTarget.value), (pos = -1))}
            data-testid="find-query"
          />
          <button type="button" aria-pressed={regex} aria-label={t("app.find.regex")} title={t("app.find.regex")} class={toggle} onclick={() => (regex = !regex)} data-testid="find-regex">
            <RegexIcon class="size-4" />
          </button>
        </div>
        <div class="flex h-9 items-center gap-2 rounded-md bg-secondary/60 pl-3 pr-1 focus-within:bg-secondary hover:bg-secondary pointer-coarse:h-11">
          <input
            aria-label={t("app.find.globsLabel")}
            placeholder={t("app.find.globs")}
            autocomplete="off"
            spellcheck={false}
            class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground max-md:text-base"
            value={globs}
            oninput={(e) => ((globs = e.currentTarget.value), (pos = -1))}
            data-testid="find-globs"
          />
          <button type="button" aria-pressed={ignored} aria-label={t("app.find.ignored")} title={t("app.find.ignored")} class={toggle} onclick={() => (choice = !ignored)} data-testid="find-ignored">
            <EyeIcon class="size-4" />
          </button>
        </div>
        {#if replaceOpen}
          <div class="flex h-9 items-center gap-2 rounded-md bg-secondary/60 pl-3 pr-1 focus-within:bg-secondary hover:bg-secondary pointer-coarse:h-11">
            <input
              bind:this={replaceInput}
              aria-label={t("app.find.replace")}
              placeholder={t("app.find.replace")}
              autocomplete="off"
              spellcheck={false}
              class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground max-md:text-base"
              value={replace}
              oninput={(e) => (replace = e.currentTarget.value)}
              data-testid="find-replace"
            />
            <button type="button" aria-label={t("app.find.replaceAll")} title={t("app.find.replaceAll")} disabled={!canApply} class={iconBtn} onclick={() => void apply()} data-testid="find-replace-all">
              <ReplaceAllIcon class="size-4" />
            </button>
          </div>
        {/if}
      </div>
    </div>
    <div class="shrink-0 px-3 pb-1.5 text-xs text-muted-foreground" role="status" data-testid="find-status">{[status, ...notes].filter(Boolean).join(" · ") || (!connected ? t("app.find.notConnected") : "")}</div>
    {#if replaceOpen && pv && checkedCount.length > 0 && !summary}
      <div class="shrink-0 px-3 pb-1.5 text-xs text-muted-foreground" data-testid="find-preview-count">
        {t("app.find.replaceCount", {
          matches: t("app.find.matchCount", { count: checkedCount.reduce((n, f) => n + f.lines.length, 0) }),
          files: t("app.find.fileCount", { count: checkedCount.length }),
        })}
      </div>
    {/if}
    {#if summary}
      <div role="status" class="shrink-0 px-3 pb-2" data-testid="find-summary">
        <p class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            {#if summary.kind === "undone"}
              {t("app.find.undone", { files: t("app.find.fileCount", { count: summary.res.changedFiles }) })}
            {:else if summary.res.changedFiles}
              {t("app.find.replaced", { matches: t("app.find.matchCount", { count: summary.res.changedLines }), files: t("app.find.fileCount", { count: summary.res.changedFiles }) })}
            {:else}
              {t("app.find.replacedNone")}
            {/if}
          </span>
          {#if summary.kind === "replaced" && summary.res.undoId}
            <button type="button" disabled={running} class="rounded-sm px-2 py-0.5 text-primary underline hover:bg-accent disabled:opacity-40 pointer-coarse:min-h-11" onclick={() => void undo()} data-testid="find-undo">
              {t("app.find.undo")}
            </button>
          {/if}
          {#if summary.kind === "replaced" && summary.res.changedFiles > 0 && !summary.res.undoId}<span class="text-muted-foreground">{t("app.find.cannotUndo")}</span>{/if}
        </p>
        {#if rowsSkipped.length}
          <div class="mt-1 text-muted-foreground" data-testid="find-skipped">
            <p>{t("app.find.skipped", { count: rowsSkipped.length })}</p>
            <ul class="list-disc pl-5">
              {#each rowsSkipped as r (r.path)}
                <li class="break-all">{r.path} ({t(`app.find.skip.${r.reason}`)})</li>
              {/each}
            </ul>
          </div>
        {/if}
      </div>
    {/if}
    {#if replaceError && connected}
      <p role="alert" class="shrink-0 px-3 pb-2 text-destructive" data-testid="find-replace-error">
        {replaceError.code === "regex_timeout" ? t("app.find.regexTimeout") : replaceError.code === "undo_gone" ? t("app.find.undoGone") : t("app.find.replaceFailed", { message: replaceError.message })}
      </p>
    {/if}
    {#if error && connected}
      <p role="alert" class="shrink-0 px-3 pb-2 text-destructive">
        {error.code === "git_missing" ? t("app.find.gitMissing") : error.code === "regex_unsupported" ? t("app.find.regexUnsupported") : t("app.find.failed", { message: error.message })}
      </p>
    {/if}
    {#if res?.files.length}
      <div
        bind:this={list}
        role="listbox"
        tabindex={0}
        aria-label={t("app.find.title")}
        aria-activedescendant={settled && rows.length ? `find-match-${active}` : undefined}
        class="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 font-mono text-[13px] leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        data-testid="find-results"
      >
        {#each res.files as f (f.path)}
          {@const slash = f.path.lastIndexOf("/")}
          {@const state = fileCheckState(f, excluded, disabled)}
          {@const skippedFile = pv?.files.get(f.path)?.skipped}
          <div role="presentation" class="mb-2">
            <div class="sticky top-0 flex items-center gap-2 bg-popover px-2 py-1 font-sans" data-testid="find-file" data-path={f.path}>
              {#if replaceOpen}
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={state === "some" ? "mixed" : state === "all"}
                  aria-label={t("app.find.replaceFileCheck", { path: f.path })}
                  tabindex={-1}
                  disabled={state === "none" && !fileKeys(f.path).length}
                  class="grid size-4 shrink-0 place-items-center rounded-xs border text-primary-foreground aria-checked:bg-primary aria-[checked=mixed]:bg-primary disabled:opacity-40 pointer-coarse:size-11 pointer-coarse:border-0 pointer-coarse:bg-transparent"
                  onclick={() => toggleKeys(fileKeys(f.path), state !== "all")}
                  data-testid="find-file-check"
                >
                  {#if state === "all"}<CheckIcon class="size-3" />{:else if state === "some"}<MinusIcon class="size-3" />{/if}
                </button>
              {/if}
              <FileIcon path={f.path} class="size-4 shrink-0" />
              <span class="min-w-0 flex-1 truncate" title={f.path}>
                <span class="text-muted-foreground">{f.path.slice(0, slash + 1)}</span><span class="font-medium">{f.path.slice(slash + 1)}</span>
              </span>
              {#if replaceOpen && skippedFile}<span class="shrink-0 text-xs text-muted-foreground">{t(`app.find.skip.${skippedFile}`)}</span>{/if}
              {#if replaceOpen}
                <button type="button" aria-label={t("app.find.replaceFile")} title={t("app.find.replaceFileTitle")} tabindex={-1} disabled={!canApply || !fileKeys(f.path).some((k) => !excluded.has(k))} class={iconBtn} onclick={() => void apply(f.path)} data-testid="find-replace-file">
                  <ReplaceIcon class="size-4" />
                </button>
              {/if}
            </div>
            {#each f.lines as l, li (l.n)}
              {@const gap = li > 0 && l.n > f.lines[li - 1]!.n + 1}
              {@const k = `${f.path}:${l.n}`}
              {@const i = l.ranges ? rowIndex.get(k) : undefined}
              {@const pl = l.ranges && pv ? pv.lines.get(k) : undefined}
              {@const off = excluded.has(k) || disabled.has(k)}
              <div role="presentation">
                {#if gap}
                  <div aria-hidden="true" class="pl-2 text-faint">⋯</div>
                {/if}
                <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events, a11y_mouse_events_have_key_events -->
                <div
                  {...i !== undefined
                    ? {
                        id: `find-match-${i}`,
                        role: "option",
                        "aria-selected": i === active,
                        ...(replaceOpen ? { "aria-checked": !off } : {}),
                        "data-testid": "find-match",
                        "data-path": f.path,
                        "data-line": l.n,
                        onclick: () => open({ path: f.path, line: l.n }),
                        onmousemove: () => i !== active && (active = i),
                      }
                    : { role: "presentation" }}
                  {@attach (el) => scrollActive(el, i !== undefined && i === active)}
                  class="flex gap-3 rounded-sm px-2 aria-selected:bg-accent {l.ranges ? 'cursor-pointer' : 'text-muted-foreground'}"
                >
                  {#if replaceOpen && l.ranges}
                    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
                    <span
                      aria-hidden="true"
                      class="grid shrink-0 place-items-center pointer-coarse:size-11"
                      onclick={(e) => (e.stopPropagation(), !disabled.has(k) && toggleKeys([k], excluded.has(k)))}
                      data-testid="find-match-check"
                    >
                      <span class="grid size-4 place-items-center rounded-xs border text-primary-foreground {off ? '' : 'bg-primary'} {disabled.has(k) ? 'opacity-40' : ''}">{#if !off}<CheckIcon class="size-3" />{/if}</span>
                    </span>
                  {/if}
                  <span class="w-[4ch] shrink-0 select-none text-right text-faint">{l.n}</span>
                  <span class="min-w-0 flex-1 whitespace-pre-wrap break-all">{#each lineSegments(l.text, l.ranges) as s, j (j)}{#if s.hit}{#if replaceOpen}<del class="rounded-xs bg-destructive/15 text-foreground line-through">{s.text}</del>{:else}<mark class="rounded-xs bg-warning/25 text-foreground">{s.text}</mark>{/if}{:else}{s.text}{/if}{/each}{#if pl?.after !== undefined}<span class="block" data-testid="find-after">{#each lineSegments(pl.after, pl.ranges) as s, j (j)}{#if s.hit}<ins class="rounded-xs bg-success/20 text-foreground no-underline">{s.text}</ins>{:else}{s.text}{/if}{/each}</span>{/if}{#if pl?.none}<span class="block font-sans text-muted-foreground">{t("app.find.replaceNone")}</span>{/if}
                  </span>
                </div>
              </div>
            {/each}
          </div>
        {/each}
      </div>
    {/if}
  </div>
</div>
