<script lang="ts">
  import { untrack } from "svelte";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import XIcon from "@lucide/svelte/icons/x";
  import { LOCAL_SIDE, branchNameError, checkoutFolder, checkoutFolderError, normalizeBranchName, ticketBranchName, type BranchRow, jiraKeyInBranch, type JiraSearchResult, type JiraTicket, type PullRequestBranchesResult, type SettingsResult, type WorktreeBranchesResult, type WorktreeCreateResult } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { baseOptions, branchesWithKey, branchKind, branchWithKey, checkoutRef, pasteOf, filterBranches, folderOf, saveSource, SOURCES, storedSource, type Source } from "@web/create-worktree.ts";
  import { isImeKey } from "@web/ime.ts";
  import { cn } from "@web/lib/utils";
  import { jiraOf, jiraTokenFor } from "@web/project-settings.ts";
  import { offer } from "@web/recommendations.ts";
  import { projectName } from "@web/tabs.ts";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { t } from "@/lib/runes/i18n.svelte";

  type Props = {
    project: string;
    side?: string;
    sideLabel?: string;
    request: <T>(m: Request) => Promise<T>;
    onClose: () => void;
    onCreated: (project: string, r: WorktreeCreateResult) => void;
    onJiraSettings: (own: boolean) => void;
  };
  let { project, side = LOCAL_SIDE, sideLabel, request, onClose, onCreated, onJiraSettings }: Props = $props();

  type Create = { branch: string; base?: string } | { checkout: string };
  const INPUT = "h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
  const SEARCH_DELAY = 300;
  /** The latest `request` prop, read when called (not tracked by an effect). */
  const ask = <T,>(m: Request) => untrack(() => request<T>(m));

  let picked = $state<Source | undefined>(storedSource());
  let jira = $state<{ ready: boolean; template: string; filter: boolean; own?: boolean }>();
  const source = $derived<Source>(picked ?? (jira?.ready ? "ticket" : "name"));
  let branches = $state<BranchRow[]>();
  let defaultBase = $state<string>();
  let fetching = $state(true);
  let fetchError = $state<string>();
  let base = $state("");
  let name = $state("");
  let filter = $state("");
  let row = $state<string>();
  /** The Branch filter's pull request link, looked up: its origin branches, or the error. */
  let pr = $state<{ url: string; result?: PullRequestBranchesResult; error?: string }>();
  let query = $state("");
  let tickets = $state<JiraTicket[]>();
  let ticketError = $state<string>();
  let searching = $state(false);
  let ticket = $state<JiraTicket>();
  let ticketText = $state("");
  let creating = $state(false);
  let error = $state<string>();
  // GH-518: the one-time Jira hint above the sources.
  let jiraHint = $state(false);

  // The local list at once, then again after `git fetch --prune origin` (offline: the local list stays, with a hint).
  $effect(() => {
    const [at, sd] = [project, side];
    let live = true;
    let fetched = false; // the fetched list never gives way to a plain one that arrives later
    const apply = (r: WorktreeBranchesResult) => {
      if (!live) return;
      branches = r.branches;
      defaultBase = r.defaultBase;
    };
    ask<WorktreeBranchesResult>({ type: "worktree.branches", cwd: at }).then(
      (r) => fetched || apply(r),
      (e: Error) => live && (error = e.message),
    );
    ask<WorktreeBranchesResult>({ type: "worktree.branches", cwd: at, fetch: true })
      .then(
        (r) => {
          fetched = true;
          apply(r);
          if (live) fetchError = r.fetchError;
        },
        () => {},
      )
      .finally(() => live && (fetching = false));
    ask<SettingsResult>({ type: "settings.get" }).then(
      (r) => {
        if (!live) return;
        // The Jira connection of this Project: its overrides over the global one, and the token of that URL's origin. A Hub of the previous version
        // (no `jiraTokens`) ignores the search's `project` and searches the global site: then the global template and filter too (GH-915).
        const j = r.settings.jira && (r.jiraTokens ? jiraOf(r.settings.projects?.overrides, sd, at, r.settings.jira) : r.settings.jira);
        const ready = !!j?.url && jiraTokenFor(r, j.url);
        const own = !!j && j.url !== r.settings.jira.url;
        jira = { ready, template: j?.template || "{type}/{key}-{summary}", filter: !!j?.jql?.trim(), own };
        // A Project with its own URL and no token has Jira set up globally: the hint (it opens the global settings) would mislead.
        if (!own && offer("jira", { ready })) jiraHint = true;
      },
      () => live && (jira = { ready: false, template: "", filter: false }),
    );
    return () => void (live = false);
  });

  // Ticket search: my open tickets first, then per typed text (debounced).
  $effect(() => {
    const [src, ready, q, at, sd] = [source, jira?.ready, query, project, side];
    if (src !== "ticket" || !ready) return;
    let live = true;
    searching = true;
    const timer = setTimeout(() => {
      // A pull request link: the ticket its branch names.
      const paste = pasteOf(q);
      const text =
        paste.kind === "pr"
          ? ask<PullRequestBranchesResult>({ type: "worktree.pr", cwd: at, url: paste.url }).then((r) => {
              const key = r.branches.map(jiraKeyInBranch).find(Boolean);
              if (!key) throw new Error(r.branches.length ? t("sidebar.cw.prNoTicket", { number: r.number, branches: r.branches.join(", ") }) : t("sidebar.cw.prNoBranch", { number: r.number }));
              return key;
            })
          : Promise.resolve(q.trim());
      text
        .then((x) => ask<JiraSearchResult>({ type: "jira.search", ...(x && { text: x }), project: { side: sd, cwd: at } }))
        .then(
          (r) => {
            if (!live) return;
            tickets = r.tickets;
            ticketError = undefined;
          },
          (e: Error) => {
            if (!live) return;
            tickets = undefined;
            ticketError = e.message;
          },
        )
        .finally(() => live && (searching = false));
    }, q ? SEARCH_DELAY : 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  });

  // Branch filter: a pasted pull request link is looked up on origin (debounced like the ticket search).
  const paste = $derived(pasteOf(filter));
  const prUrl = $derived(source === "branch" && paste.kind === "pr" ? paste.url : undefined);
  $effect(() => {
    const [url, at] = [prUrl, project];
    if (!url) return;
    let live = true;
    pr = { url };
    const timer = setTimeout(() => {
      ask<PullRequestBranchesResult>({ type: "worktree.pr", cwd: at, url }).then(
        (result) => live && (pr = { url, result }),
        (e: Error) => live && (pr = { url, error: e.message }),
      );
    }, SEARCH_DELAY);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  });

  const choose = (s: Source, focus = false) => {
    picked = s;
    saveSource(s);
    error = undefined;
    if (focus) document.getElementById(`create-worktree-tab-${s}`)?.focus();
  };
  const onTabKey = (e: KeyboardEvent) => {
    const at = SOURCES.findIndex((s) => s.id === source);
    const to = e.key === "ArrowRight" ? (at + 1) % SOURCES.length : e.key === "ArrowLeft" ? (at + SOURCES.length - 1) % SOURCES.length : e.key === "Home" ? 0 : e.key === "End" ? SOURCES.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    choose(SOURCES[to]!.id, true);
  };

  const pickTicket = (tk: JiraTicket) => {
    ticket = tk;
    ticketText = ticketBranchName(jira?.template || "{type}/{key}-{summary}", tk);
    error = undefined;
  };
  const newBranch = $derived(source === "name" ? normalizeBranchName(name) : source === "ticket" && ticket ? normalizeBranchName(ticketText, { keep: ticket.key }) : "");
  const existing = $derived(source === "ticket" && ticket && branches ? branchWithKey(branches, ticket.key) : undefined);
  const selected = $derived(source === "branch" ? branches?.find((b) => b.name === row && !b.worktree) : undefined);
  const nameProblem = $derived(newBranch ? branchNameError(newBranch) : undefined);
  const checkoutProblem = $derived(selected ? checkoutFolderError(selected.name) : undefined);
  const plan = $derived<Create | undefined>(source === "branch" ? (selected && !checkoutProblem ? { checkout: checkoutRef(selected) } : undefined) : newBranch && !nameProblem ? { branch: newBranch, ...(base && { base }) } : undefined);
  const shownBranch = $derived(source === "branch" ? selected?.name : newBranch);

  async function create(req: Create | undefined = plan) {
    if (!req || creating) return;
    creating = true;
    error = undefined;
    try {
      const r = await ask<WorktreeCreateResult>({ type: "worktree.create", cwd: project, ...req });
      onCreated(project, r);
    } catch (e) {
      error = (e as Error).message;
      creating = false;
    }
  }
  const enter = (e: KeyboardEvent) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), void create());

  const prNow = $derived(prUrl && pr?.url === prUrl ? pr : undefined);
  const shownRows = $derived.by(() => {
    const rows = branches ?? [];
    if (paste.kind === "pr") return prNow?.result ? rows.filter((r) => prNow.result!.branches.includes(r.name)) : [];
    if (paste.kind === "key") return branchesWithKey(rows, paste.key);
    return filterBranches(rows, filter);
  });
  // A pasted link or key that matches one free branch selects it.
  const only = $derived(paste.kind !== "words" && shownRows.length === 1 && !shownRows[0]!.worktree ? shownRows[0]!.name : undefined);
  $effect(() => void (only && (row = only)));
  const prNote = $derived(
    !prNow
      ? undefined
      : prNow.error
        ? { error: true, text: prNow.error }
        : !prNow.result
          ? { error: false, text: t("sidebar.cw.prLooking") }
          : !prNow.result.branches.length
            ? { error: false, text: t("sidebar.cw.prGone", { number: prNow.result.number }) }
            : { error: false, text: `${t("sidebar.cw.prBranches", { number: prNow.result.number, branches: prNow.result.branches.join(", ") })}${prNow.result.branches.some((b) => !branches?.some((r) => r.name === b)) ? t("sidebar.cw.prNotFetched") : ""}` },
  );
  const options = $derived(baseOptions(branches ?? []));
  const baseLabel = (v: string | null | undefined) => (v ? (options.find((o) => o.value === v)?.label ?? v) : t("sidebar.cw.baseDefault", { base: defaultBase ?? "…" }));
  // A path, not a word of a language.
  const folderPath = $derived(shownBranch ? `.claude/worktrees/${checkoutFolder(shownBranch)}` : "—");
  const problem = $derived(nameProblem ?? checkoutProblem);
</script>

{#snippet basePicker()}
  <div class="flex flex-col gap-1 text-sm">
    <span id="create-worktree-base-label">{t("sidebar.cw.base")}</span>
    <Select bind:value={base}>
      <SelectTrigger aria-labelledby="create-worktree-base-label" class="w-full min-w-0 data-[size=default]:h-8 max-md:data-[size=default]:h-11" data-testid="create-worktree-base">
        <SelectValue class="min-w-0 truncate">
          {#snippet children(v)}{baseLabel(v)}{/snippet}
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} class="max-h-72">
        {#each [{ value: "", label: baseLabel(null) }, ...options] as o (o.value)}
          <SelectItem value={o.value} label={o.label} data-testid={`create-worktree-base-${o.value || "default"}`} class="max-md:min-h-11">
            {o.label}
          </SelectItem>
        {/each}
      </SelectContent>
    </Select>
  </div>
{/snippet}

{#snippet result()}
  <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-md bg-secondary/50 px-3 py-2 text-xs" data-testid="create-worktree-result">
    <dt class="text-muted-foreground">{t("sidebar.cw.branch")}</dt>
    <dd class="min-w-0 break-all font-mono" data-testid="create-worktree-branch">{shownBranch || "—"}</dd>
    <dt class="text-muted-foreground">{t("sidebar.cw.folder")}</dt>
    <dd class="min-w-0 break-all font-mono" data-testid="create-worktree-folder">{folderPath}</dd>
  </dl>
{/snippet}

{#snippet hint()}
  {#if problem}<p class="text-destructive text-xs" role="alert" data-testid="create-worktree-problem">{problem}</p>{/if}
{/snippet}

{#snippet footer()}
  <span class="min-w-0 flex-1 truncate text-muted-foreground text-xs">{[projectName(project), sideLabel].filter(Boolean).join(" · ")}</span>
  <Button variant="ghost" class="cursor-pointer max-md:h-11" onclick={onClose} disabled={creating} data-testid="create-worktree-cancel">
    {t("sidebar.cancel")}
  </Button>
  <Button class="cursor-pointer max-md:h-11" onclick={() => void create()} disabled={!plan || creating} data-testid="create-worktree-confirm">
    {#if creating}<LoaderCircleIcon class="animate-spin motion-reduce:animate-none" aria-hidden="true" />{/if}
    {t(source === "branch" ? "sidebar.cw.checkOut" : "sidebar.cw.create")}
  </Button>
{/snippet}

<ConfigDialog title={t("sidebar.cw.title")} open {onClose} busy={creating} testId="create-worktree" {footer}>
  {#if jiraHint}
    <p class="flex items-center gap-2 text-sm" data-testid="rec-jira">
      <span class="min-w-0 flex-1">
        {t("rec.jira")}{" "}
        <button type="button" onclick={() => onJiraSettings(false)} class="text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" data-testid="rec-jira-connect">
          {t("rec.jiraConnect")}
        </button>
      </span>
      <button type="button" onclick={() => (jiraHint = false)} aria-label={t("app.toast.dismiss")} class="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11" data-testid="rec-jira-close">
        <XIcon class="size-4" aria-hidden="true" />
      </button>
    </p>
  {/if}
  <div role="tablist" tabindex="-1" aria-label={t("sidebar.cw.sourceAria")} onkeydown={onTabKey} class="flex gap-1 rounded-lg bg-secondary/50 p-1" data-testid="create-worktree-sources">
    {#each SOURCES as s (s.id)}
      <button
        type="button"
        role="tab"
        id={`create-worktree-tab-${s.id}`}
        aria-selected={s.id === source}
        aria-controls="create-worktree-panel"
        tabindex={s.id === source ? 0 : -1}
        onclick={() => choose(s.id)}
        class={cn("h-7 flex-1 rounded-md text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11", s.id === source ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground")}
        data-testid={`create-worktree-tab-${s.id}`}
      >
        {t(s.title)}
      </button>
    {/each}
  </div>
  <div role="tabpanel" id="create-worktree-panel" aria-labelledby={`create-worktree-tab-${source}`} class="flex flex-col gap-3">
    {#if source === "name"}
      <label class="flex flex-col gap-1 text-sm">
        {t("sidebar.cw.name")}
        <!-- svelte-ignore a11y_autofocus -->
        <input bind:value={name} onkeydown={enter} placeholder={t("sidebar.cw.namePlaceholder")} maxlength={200} autofocus class={INPUT} data-testid="create-worktree-name" />
        <span class="text-muted-foreground text-xs">{t("sidebar.cw.nameHelp")}</span>
      </label>
      {@render basePicker()}
      {@render result()}
      {@render hint()}
    {/if}
    {#if source === "branch"}
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:value={filter} placeholder={t("sidebar.cw.filterPlaceholder")} aria-label={t("sidebar.cw.filterAria")} autofocus class={INPUT} data-testid="create-worktree-filter" />
      {#if prNote}
        <p role={prNote.error ? "alert" : "status"} class={cn("text-xs", prNote.error ? "text-destructive" : "text-muted-foreground")} data-testid="create-worktree-pr">
          {prNote.text}
        </p>
      {/if}
      {#if fetching}<p class="text-muted-foreground text-xs" data-testid="create-worktree-fetching">{t("sidebar.cw.fetching")}</p>{/if}
      {#if fetchError}<p class="text-muted-foreground text-xs" data-testid="create-worktree-offline">{t("sidebar.cw.offline")}</p>{/if}
      <div role="listbox" tabindex="-1" aria-label={t("sidebar.cw.branches")} class="flex max-h-60 flex-col overflow-y-auto rounded-md border" data-testid="create-worktree-branches">
        {#if !branches}<p class="px-3 py-2 text-muted-foreground text-sm">{t("sidebar.cw.loading")}</p>{/if}
        {#if branches && !shownRows.length && !(prNow && !prNow.result)}<p class="px-3 py-2 text-muted-foreground text-sm">{t("sidebar.cw.noBranches")}</p>{/if}
        {#each shownRows as b (b.name)}
          <button
            type="button"
            role="option"
            aria-selected={b.name === row}
            aria-disabled={!!b.worktree}
            onclick={() => {
              if (b.worktree) return;
              row = b.name;
              error = undefined;
            }}
            ondblclick={() => !b.worktree && !checkoutFolderError(b.name) && void create({ checkout: checkoutRef(b) })}
            class={cn("flex min-h-8 items-center gap-2 px-3 py-1 text-left text-sm outline-none focus-visible:bg-accent max-md:min-h-11", b.name === row ? "bg-accent" : "hover:bg-accent/60", b.worktree && "cursor-default text-muted-foreground")}
            data-testid="create-worktree-branch-row"
            data-name={b.name}
          >
            <span class="min-w-12 flex-1 truncate font-mono">{b.name}</span>
            <span class="min-w-0 max-w-[55%] truncate text-muted-foreground text-xs" title={b.worktree}>{b.worktree ? t("sidebar.cw.inWorktree", { name: folderOf(b.worktree) }) : branchKind(b)}</span>
          </button>
        {/each}
      </div>
      {@render hint()}
      {@render result()}
    {/if}
    {#if source === "ticket"}
      {#if !jira}
        <p class="text-muted-foreground text-sm">{t("sidebar.cw.loading")}</p>
      {:else if !jira.ready}
        <p class="text-sm" data-testid="create-worktree-no-jira">
          {t(jira.own ? "sidebar.cw.noProjectToken" : "sidebar.cw.noJira")}{" "}
          <button type="button" onclick={() => onJiraSettings(!!jira?.own)} class="text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" data-testid="create-worktree-jira-settings">
            {t(jira.own ? "sidebar.cw.openProjectJira" : "sidebar.cw.openJira")}
          </button>
        </p>
      {:else}
        <!-- svelte-ignore a11y_autofocus -->
        <input bind:value={query} placeholder={t("sidebar.cw.ticketPlaceholder")} aria-label={t("sidebar.cw.searchTickets")} autofocus class={INPUT} data-testid="create-worktree-ticket-search" />
        {#if ticketError}<Banner kind="error">{ticketError}</Banner>{/if}
        <div role="listbox" tabindex="-1" aria-label={t("sidebar.cw.tickets")} class="flex max-h-48 flex-col overflow-y-auto rounded-md border" data-testid="create-worktree-tickets">
          {#if searching && !tickets}<p class="px-3 py-2 text-muted-foreground text-sm">{t("sidebar.cw.searching")}</p>{/if}
          {#if tickets && !tickets.length}<p class="px-3 py-2 text-muted-foreground text-sm">{t(query.trim() ? "sidebar.cw.noTickets" : jira.filter ? "sidebar.cw.noTicketsFilter" : "sidebar.cw.noTicketsOpen")}</p>{/if}
          {#each tickets ?? [] as tk (tk.key)}
            <button
              type="button"
              role="option"
              aria-selected={tk.key === ticket?.key}
              onclick={() => pickTicket(tk)}
              class={cn("flex min-h-8 items-center gap-2 px-3 py-1 text-left text-sm outline-none focus-visible:bg-accent max-md:min-h-11", tk.key === ticket?.key ? "bg-accent" : "hover:bg-accent/60")}
              data-testid="create-worktree-ticket-row"
              data-key={tk.key}
            >
              <span class="shrink-0 font-mono text-xs">{tk.key}</span>
              <span class="shrink-0 text-muted-foreground text-xs max-sm:hidden">{tk.type}</span>
              <span class="min-w-0 flex-1 truncate">{tk.summary}</span>
              <span class="shrink-0 text-muted-foreground text-xs">{tk.status}</span>
            </button>
          {/each}
        </div>
        {#if ticket}
          <label class="flex flex-col gap-1 text-sm">
            {t("sidebar.cw.branchName")}
            <input bind:value={ticketText} onkeydown={enter} maxlength={200} class={INPUT} data-testid="create-worktree-ticket-branch" />
          </label>
          {#if existing}
            <div class="flex flex-wrap items-center gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm" data-testid="create-worktree-existing">
              <span class="min-w-0 flex-1">
                {t("sidebar.cw.existing", { name: existing.name, key: ticket.key, where: existing.worktree ? t("sidebar.cw.existingWhere", { name: folderOf(existing.worktree) }) : "" })}
              </span>
              {#if !existing.worktree}
                <Button variant="outline" size="sm" class="cursor-pointer max-md:h-11" disabled={creating} onclick={() => void create({ checkout: checkoutRef(existing) })} data-testid="create-worktree-checkout-existing">
                  {t("sidebar.cw.checkOutNamed", { name: existing.name })}
                </Button>
              {/if}
            </div>
          {/if}
          {@render basePicker()}
          {@render result()}
          {@render hint()}
        {/if}
      {/if}
    {/if}
    {#if error}<Banner kind="error">{error}</Banner>{/if}
  </div>
</ConfigDialog>
