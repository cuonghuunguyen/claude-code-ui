<script lang="ts">
  // The Docker container or SSH host list: filter by name, pick one (Enter on the highlighted row). Nothing is set up until then.
  import { untrack } from "svelte";
  import BoxIcon from "@lucide/svelte/icons/box";
  import SearchIcon from "@lucide/svelte/icons/search";
  import type { SideInfo } from "@claude-ui/protocol";
  import { isImeKey } from "@web/ime.ts";
  import { sideName, sideNameOf, type SideKind } from "@web/side-info.ts";
  import { cn } from "@web/lib/utils";
  import LabelIcon from "@/components/app/label-icon.svelte";
  import { labels } from "@/lib/runes/labels.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import AddSshHost from "./add-ssh-host.svelte";

  type Props = {
    kind: SideKind;
    input: HTMLInputElement | null;
    containers: SideInfo[];
    stateWord: (s: SideInfo) => string | undefined;
    isReady: (s: SideInfo) => boolean;
    onPick: (id: string) => void;
    onAddHost?: (command: string) => Promise<string>;
  };
  let { kind, input = $bindable(null), containers, stateWord, isReady, onPick, onAddHost }: Props = $props();
  const ssh = $derived(kind === "ssh");
  const labelsRune = labels();
  const names = $derived(labelsRune.current.sides);
  let query = $state("");
  // The first match is highlighted: with a single container Enter confirms it, it never starts on its own.
  let at = $state(0);
  // A host just added: once the list has it, it is the highlighted row (the filter is cleared).
  let added = $state<string>();
  $effect(() => untrack(() => input?.focus()));
  const q = $derived(query.trim().toLowerCase());
  const rows = $derived([...containers.filter((c) => isReady(c)), ...containers.filter((c) => !isReady(c))].filter((c) => `${sideNameOf(c, names)} ${sideName(c)}`.toLowerCase().includes(q)));
  const selected = $derived(Math.min(at, rows.length - 1));
  const addedAt = $derived(added === undefined ? -1 : rows.findIndex((c) => c.id === added));
  $effect(() => {
    const to = addedAt;
    if (to < 0) return;
    at = to;
    added = undefined;
  });
  const onKeyDown = (e: KeyboardEvent) => {
    if (isImeKey(e)) return;
    const keys: Record<string, (() => unknown) | undefined> = {
      ArrowDown: rows.length ? () => (at = (selected + 1) % rows.length) : undefined,
      ArrowUp: rows.length ? () => (at = selected <= 0 ? rows.length - 1 : selected - 1) : undefined,
      Enter: rows[selected] ? () => onPick(rows[selected]!.id) : undefined,
    };
    const run = keys[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  };
  const scrollTo = (i: number) => (el: HTMLElement) => void (i === selected && el.scrollIntoView?.({ block: "nearest" }));
</script>

<div class="px-1.5">
  <label class="relative flex items-center">
    <SearchIcon class="pointer-events-none absolute left-3 size-4 text-faint" aria-hidden="true" />
    <input
      bind:this={input}
      role="combobox"
      aria-expanded="true"
      aria-controls="container-list"
      aria-activedescendant={rows[selected] ? `container-${selected}` : undefined}
      aria-label={t(ssh ? "sidebar.op.filterHostsAria" : "sidebar.op.filterContainersAria")}
      autocomplete="off"
      spellcheck={false}
      value={query}
      oninput={(e) => ((query = e.currentTarget.value), (at = 0))}
      onkeydown={onKeyDown}
      placeholder={t(ssh ? "sidebar.op.filterHosts" : "sidebar.op.filterContainers")}
      class="h-9 w-full rounded-md bg-secondary/60 pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:text-base"
      data-testid="container-filter"
    />
  </label>
</div>
<div class="flex min-h-30 flex-1 flex-col overflow-y-auto px-1.5 pt-1.5 pb-2">
  <ul id="container-list" role="listbox" aria-label={t(ssh ? "sidebar.op.sshHosts" : "sidebar.op.runningContainers")} class="flex flex-col gap-px" data-testid="container-list">
    {#each rows as c, i (c.id)}
      {@const icon = names[c.id]?.icon}
      {@const word = stateWord(c)}
      <li
        id="container-{i}"
        role="option"
        aria-selected={i === selected}
        {@attach scrollTo(i)}
        onmousedown={(ev) => ev.preventDefault()}
        onmousemove={() => (at = i)}
        onclick={() => onPick(c.id)}
        class={cn("flex h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-sm max-md:h-11", i === selected && "bg-secondary")}
        data-testid="container-row"
      >
        {#if icon}<LabelIcon {icon} class="size-4 text-[13px]" />{:else}<BoxIcon class="size-4 shrink-0 text-faint" aria-hidden="true" />{/if}
        <span class="min-w-0 flex-1 truncate font-medium">{sideNameOf(c, names)}</span>
        {#if sideNameOf(c, names) !== sideName(c)}<span class="min-w-0 max-w-1/2 shrink truncate text-muted-foreground text-xs" data-testid="container-raw-name">{sideName(c)}</span>{/if}
        {#if word}<span class="min-w-0 max-w-56 truncate text-muted-foreground text-xs" title={word}>{word}</span>{/if}
      </li>
    {/each}
  </ul>
  {#if !rows.length}<p class="m-auto py-6 text-muted-foreground text-sm">{t(ssh ? "sidebar.op.noHost" : "sidebar.op.noContainer")}</p>{/if}
  {#if onAddHost}<AddSshHost onAdd={onAddHost} onAdded={(id) => ((query = ""), (added = id))} focusAfterAdd={() => input} />{/if}
</div>
