<script lang="ts">
  // Branch popup of the Graph tab (docs/spec.md "Layout", Graph tab; IntelliJ parity): speed search over All branches, HEAD, Local and Remote;
  // click or Enter filters the graph; mouse hover, `›` or ArrowRight opens the branch actions (the same component as the chip's context menu).
  // `value`: "all", "HEAD" or a full ref (the Graph's branch filter); `branches`: full ref names, `head`: the current branch's full ref.
  // `headLabel`: the HEAD row's text ("HEAD (main)"); `label`: the trigger's text.
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import type { GitBranchResult } from "@claude-ui/protocol";
  import type { RequestError } from "@web/client.ts";
  import { cn } from "@web/lib/utils";
  import type { BranchAskAction } from "@web/panel-ask.ts";
  import { POPUP } from "@web/session-action.ts";
  import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
  import { t } from "@/lib/runes/i18n.svelte";
  import { panelAsk } from "@/lib/runes/panel-ask.svelte";
  import type { BranchActionsHost, Client, OnRun } from "./git-branch-menu.types";
  import BranchActions from "./git-branch-menu-branch-actions.svelte";
  import BranchDialogs from "./git-branch-menu-dialogs.svelte";
  import { branchHost } from "./git-branch-menu-host.svelte";
  import PopItem from "./git-branch-popup-pop-item.svelte";
  import PopSep from "./git-branch-popup-pop-sep.svelte";

  type Row = { id: string; kind: "all" | "head" | "local" | "remote" | "remotes" | "title"; value: string; label: string };
  /** GH-722: a branch pick started by a palette command; "new" has no pick (it opens the New branch dialog at once). */
  type Pick = Exclude<BranchAskAction, "new">;
  const PICK_TEXT = { checkout: "app.cmd.pickCheckout", checkoutSmart: "app.cmd.pickCheckoutSmart", merge: "app.cmd.pickMerge", rebase: "app.cmd.pickRebase" } as const;
  const short = (ref: string) => ref.replace(/^refs\/(heads|remotes|tags)\//, "");
  const isNav = (r: Row) => r.kind !== "title";

  type Props = { client: Client; cwd: string; exact?: boolean; repoName?: string; busy: boolean; onRun: OnRun; branches: string[]; head?: string; value: string; label: string; headLabel: string; allLabel: string; onChange: (value: string) => void };
  let { client, cwd, exact = false, repoName, busy, onRun, branches, head, value, label, headLabel, allLabel, onChange }: Props = $props();

  const host = branchHost(() => ({ client, cwd, exact, repoName, busy, onRun }));
  let open = $state(false);
  let q = $state("");
  let active = $state(0);
  let remotesOpen = $state(false);
  let subRaw = $state<string>();
  // GH-722: a pick (palette Checkout, Smart checkout, Merge, Rebase) lists the branches to pick, with no actions submenu.
  let pick = $state<Pick>();
  let pickNote = $state<string>();
  const sub = $derived(pick ? undefined : subRaw);
  const setSub = (v: string | undefined) => void (!pick && (subRaw = v));
  let input = $state<HTMLInputElement>();
  let subEl = $state<HTMLDivElement>();
  // GH-777: hover opens on a pointer move to new coordinates, not on pointerenter: layout moving a row under a still pointer fires pointerenter
  // (WebKit also a move on scroll, at the same coordinates) without the user moving the mouse, which reopened the pane right after Escape closed it.
  let lastPos: string | undefined;
  // Hover opens the actions without moving focus, so typing stays in the search box.
  let hovered = false;
  // GH-787: below md the actions replace the list and the box (display:none), so focus the box after the list is back, not in the same handler.
  let refocus = false;
  const needle = $derived(q.trim());
  const rows = $derived.by<Row[]>(() => {
    const ok = (l: string) => !needle || l.toLowerCase().includes(needle.toLowerCase());
    const out: Row[] = [];
    if (pick) {
      // The current branch is not offered; Merge and Rebase take a local branch (the menu offers them for local branches only).
      const pickable = (b: string) => b !== head && ok(short(b));
      const local = branches.filter((b) => b.startsWith("refs/heads/") && pickable(b));
      if (local.length) out.push({ id: "t-local", kind: "title", value: "", label: t("files.graph.local") }, ...local.map((b) => ({ id: b, kind: "local" as const, value: b, label: short(b) })));
      const remote = pick === "checkout" || pick === "checkoutSmart" ? branches.filter((b) => b.startsWith("refs/remotes/") && !b.endsWith("/HEAD") && pickable(b)) : [];
      if (remote.length) out.push({ id: "t-remote", kind: "title", value: "", label: t("files.graph.remote") }, ...remote.map((b) => ({ id: b, kind: "remote" as const, value: b, label: short(b) })));
      return out;
    }
    if (ok(allLabel)) out.push({ id: "all", kind: "all", value: "all", label: allLabel });
    if (ok(headLabel)) out.push({ id: "HEAD", kind: "head", value: "HEAD", label: headLabel });
    const local = branches.filter((b) => b.startsWith("refs/heads/") && ok(short(b)));
    if (local.length) out.push({ id: "t-local", kind: "title", value: "", label: t("files.graph.local") }, ...local.map((b) => ({ id: b, kind: "local" as const, value: b, label: short(b) })));
    const remote = branches.filter((b) => b.startsWith("refs/remotes/") && !b.endsWith("/HEAD") && ok(short(b)));
    if (remote.length) {
      // A search expands the group; without one it stays collapsed.
      out.push({ id: "remotes", kind: needle ? "title" : "remotes", value: "", label: t("files.graph.remote") });
      if (needle || remotesOpen) out.push(...remote.map((b) => ({ id: b, kind: "remote" as const, value: b, label: short(b) })));
    }
    return out;
  });
  // The HEAD row offers the actions of the current branch (none when detached).
  const refOf = (r?: Row) => (r?.kind === "head" ? head : r?.kind === "local" || r?.kind === "remote" ? r.value : undefined);
  const nav = $derived(rows.filter(isNav));
  const cur = $derived(nav[Math.min(active, nav.length - 1)]);
  $effect(() => {
    void needle;
    void open;
    active = 0;
  });
  $effect(() => {
    const id = cur?.id;
    if (open) document.getElementById(`bp-${id}`)?.scrollIntoView?.({ block: "nearest" });
  });
  $effect(() => {
    if (!sub && refocus) {
      refocus = false;
      input?.focus();
    }
  });
  $effect(() => {
    if (sub && subEl && !hovered) subEl.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled])")?.focus();
  });
  const onRowMove = (e: PointerEvent, r: Row) => {
    const pos = `${e.clientX},${e.clientY}`;
    const moved = pos !== lastPos;
    lastPos = pos;
    if (e.pointerType === "mouse" && moved && sub !== refOf(r)) {
      hovered = true;
      setSub(refOf(r));
    }
  };
  const backToList = () => ((refocus = true), setSub(undefined));
  const close = () => {
    open = false;
    q = "";
    subRaw = undefined;
    pick = undefined;
    pickNote = undefined;
  };
  // Picked branch: Checkout runs at once; Merge and Rebase read the branch first (their command and the reason one is blocked).
  const pickBranch = (ref: string) => {
    if (host.busy || !pick) return;
    if (pick === "checkout" || pick === "checkoutSmart") {
      const smart = pick === "checkoutSmart";
      close();
      return host.checkout(ref, smart);
    }
    const kind = pick;
    pickNote = undefined;
    client.request<GitBranchResult>({ type: "git.branch", cwd, ...(exact && { exact: true as const }), ref }).then(
      (r) => {
        const info = r.branch;
        if (!info) return void (pickNote = t("sidebar.git.notRepo"));
        if (!info[kind]) return void (pickNote = info.why?.[kind] ?? t("sidebar.git.failed"));
        close();
        host.pick(kind, info);
      },
      (e: RequestError) => void (pickNote = e.message || t("sidebar.git.failed")),
    );
  };
  // GH-722: the palette's branch commands (panel-ask.ts).
  panelAsk(
    () => "branch",
    (a) => {
      if (a.action === "new") return void host.newBranch(undefined, head ? short(head) : "HEAD");
      pickNote = undefined;
      pick = a.action;
      subRaw = undefined;
      q = "";
      open = true;
    },
  );
  const choose = (r: Row) => {
    if (pick && (r.kind === "local" || r.kind === "remote")) return pickBranch(r.value);
    if (r.kind === "remotes") return void (remotesOpen = !remotesOpen);
    onChange(r.value);
    close();
  };
  // Choosing an action closes the popup; its dialog is rendered by the popup's host, outside the popup.
  const subHost: BranchActionsHost = {
    get busy() {
      return host.busy;
    },
    checkout: (r) => (close(), host.checkout(r)),
    pick: (k, i) => (close(), host.pick(k, i)),
    newBranch: (a, l) => (close(), host.newBranch(a, l)),
  };
  const onOpenChange = (o: boolean) => {
    if (o) return void (open = true);
    close();
  };
  // Esc: first the submenu, then the query, then the popup. An outside press or a focus loss closes at once.
  const onEscape = (e: KeyboardEvent) => {
    if (sub) {
      e.preventDefault();
      return backToList();
    }
    if (q) {
      e.preventDefault();
      q = "";
    }
  };
  const onInputKey = (e: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
    const atEnd = e.currentTarget.selectionStart === e.currentTarget.value.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      active = Math.max(0, Math.min(nav.length - 1, Math.min(active, nav.length - 1) + (e.key === "ArrowDown" ? 1 : -1)));
    } else if (e.key === "Enter" && cur) {
      e.preventDefault();
      choose(cur);
    } else if (e.key === "ArrowRight" && cur && atEnd) {
      e.preventDefault();
      if (refOf(cur)) {
        hovered = false;
        setSub(refOf(cur));
      } else if (cur.kind === "remotes") remotesOpen = true;
    } else if (e.key === "ArrowLeft" && sub) {
      e.preventDefault();
      setSub(undefined);
    }
  };
  // IntelliJ speed search: a printable key anywhere in the popup goes to the box.
  const onPopupKey = (e: KeyboardEvent) => {
    if (e.target === input || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    if (e.key === " " && (e.target as HTMLElement).tagName === "BUTTON") return;
    // Below md the actions replace the list and the box: back to the list with the key typed.
    if (input && !input.offsetParent && sub) {
      e.preventDefault();
      setSub(undefined);
      q += e.key;
      setTimeout(() => input?.focus());
      return;
    }
    input?.focus();
  };
  const onSubKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      return backToList();
    }
    const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const items = [...subEl!.querySelectorAll<HTMLElement>("[role=menuitem]:not([aria-disabled])")];
    items[(items.indexOf(document.activeElement as HTMLElement) + d + items.length) % items.length]?.focus();
  };
  const subRow = $derived(rows.find((r) => sub !== undefined && refOf(r) === sub));
</script>

{#snippet highlight(text: string)}
  {@const i = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1}
  {#if i < 0}{text}{:else}{text.slice(0, i)}<mark class="rounded-sm bg-[color-mix(in_srgb,var(--ref-head)_35%,transparent)] font-semibold text-inherit" data-testid="branch-popup-match">{text.slice(i, i + needle.length)}</mark>{text.slice(i + needle.length)}{/if}
{/snippet}

<Popover bind:open {onOpenChange}>
  <PopoverTrigger
    aria-label={t("files.graph.branch")}
    class="flex h-8 max-w-44 items-center justify-between gap-1 rounded-md bg-secondary/60 px-2 text-sm outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
    data-testid="graph-filter-branch"
  >
    <span class="truncate">{label}</span>
    <ChevronDownIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
  </PopoverTrigger>
  <PopoverContent
    align="start"
    sideOffset={4}
    positionerClass="z-50"
    initialFocus={() => input ?? true}
    onEscapeKeydown={onEscape}
    class={cn(POPUP, "flex max-h-[min(24rem,var(--available-height))] max-w-[calc(100vw-1rem)] gap-1 p-1", sub ? "md:w-[34rem]" : "w-72")}
    onkeydown={onPopupKey}
    data-testid="branch-popup"
  >
    <div class={cn("flex min-h-0 w-72 max-w-full flex-1 flex-col", sub && "max-md:hidden")}>
      {#if pick}<p class="mb-1 px-2 font-medium text-xs" data-testid="branch-popup-pick">{t(PICK_TEXT[pick])}</p>{/if}
      {#if pickNote}<p class="mb-1 px-2 text-muted-foreground text-xs" role="alert" data-testid="branch-popup-pick-note">{pickNote}</p>{/if}
      <input
        bind:this={input}
        type="search"
        bind:value={q}
        onkeydown={onInputKey}
        role="combobox"
        aria-expanded="true"
        aria-controls="bp-list"
        aria-activedescendant={cur ? `bp-${cur.id}` : undefined}
        aria-label={t("files.graph.searchBranches")}
        placeholder={t("files.graph.searchBranches")}
        class="mb-1 h-8 w-full shrink-0 rounded-md bg-secondary/60 px-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
        data-testid="branch-popup-search"
      />
      <div id="bp-list" role="listbox" aria-label={t("files.graph.branch")} class="min-h-0 flex-1 overflow-y-auto">
        {#each rows as r (r.id)}
          {#if r.kind === "title"}
            <div class="px-2 pt-1 font-medium text-muted-foreground text-xs">{r.label}</div>
          {:else}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_to_interactive_role -->
            <div
              id={`bp-${r.id}`}
              role={r.kind === "remotes" ? "button" : "option"}
              aria-selected={r.kind === "remotes" ? undefined : r.value === value}
              aria-expanded={r.kind === "remotes" ? needle !== "" || remotesOpen : undefined}
              onclick={() => choose(r)}
              onpointermove={(e) => onRowMove(e, r)}
              class={cn("group/row flex h-8 cursor-pointer select-none items-center gap-1 rounded-md pr-0.5 pl-2 hover:bg-secondary max-md:min-h-11", r === cur && "bg-secondary", r.kind === "remotes" && "font-medium text-muted-foreground text-xs")}
              data-testid="branch-popup-row"
              data-ref={r.kind === "head" ? undefined : refOf(r)}
            >
              {#if r.kind === "remotes"}
                <ChevronRightIcon class={cn("size-3.5 shrink-0 transition-transform motion-reduce:transition-none", (needle || remotesOpen) && "rotate-90")} aria-hidden="true" />
              {/if}
              <span class="min-w-0 flex-1 truncate">{@render highlight(r.label)}</span>
              {#if r.kind === "local" && r.value === head}
                <CheckIcon class="size-4 shrink-0 text-ref-head" aria-label={t("files.graph.currentBranch")} data-testid="branch-popup-current" />
              {/if}
              {#if refOf(r)}
                <button
                  type="button"
                  tabindex={-1}
                  aria-label={t("files.graph.branchActions", { branch: r.label })}
                  onclick={(e) => {
                    e.stopPropagation();
                    hovered = false;
                    setSub(refOf(r));
                  }}
                  class={cn("flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 hover:bg-accent group-hover/row:opacity-100 max-md:size-11 max-md:opacity-100", r === cur && "opacity-100")}
                  data-testid="branch-popup-more"
                >
                  <ChevronRightIcon class="size-4" aria-hidden="true" />
                </button>
              {/if}
            </div>
          {/if}
        {/each}
        {#if !rows.length}<p class="px-2 py-1 text-muted-foreground">{t("files.graph.noBranch")}</p>{/if}
      </div>
    </div>
    {#if sub && subRow}
      <div bind:this={subEl} role="menu" tabindex="-1" aria-label={subRow.label} onkeydown={onSubKey} class="flex w-72 max-w-full flex-1 flex-col overflow-y-auto md:w-60 md:flex-none md:border-l md:pl-1" data-testid="branch-popup-sub">
        <button type="button" onclick={backToList} class="flex h-11 shrink-0 items-center rounded-md px-2 text-left text-sm hover:bg-secondary md:hidden">‹ {t("files.graph.branch")}</button>
        {#key sub}
          <BranchActions {client} {cwd} {exact} gitRef={sub} host={subHost} Item={PopItem} Sep={PopSep} />
        {/key}
      </div>
    {/if}
  </PopoverContent>
</Popover>
<BranchDialogs {host} />
