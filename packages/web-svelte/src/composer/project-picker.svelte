<script lang="ts" module>
  // Class strings of toolbar.tsx (GHOST, FOCUS): the chip looks like the toolbar's ghost buttons.
  const FOCUS = "outline-none focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info";
  const GHOST = `h-7! cursor-pointer gap-1.5 rounded-md border-0 bg-transparent px-[11px] text-muted-foreground text-sm font-normal tracking-[-0.04px] hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground pointer-coarse:h-11! dark:bg-transparent ${FOCUS}`;
  const FOOTER_ROW = "flex h-7 w-full cursor-pointer items-center gap-2 rounded-sm px-3 text-sm outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent pointer-coarse:h-11";
</script>

<script lang="ts">
  // New-session project chip (GH-1017): the chip, and a popup with a search field (focused on open) over project name, path and Side label, the rows, and "Open project…", "New project…" and "Clone repository…" pinned below the list so they stay when nothing matches.
  import { tick, type Snippet } from "svelte";
  import CheckIcon from "@lucide/svelte/icons/check";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import FolderOpenIcon from "@lucide/svelte/icons/folder-open";
  import FolderPlusIcon from "@lucide/svelte/icons/folder-plus";
  import SearchIcon from "@lucide/svelte/icons/search";
  import { projectName } from "@web/tabs.ts";
  import SideBadge from "@/components/app/sides.svelte";
  import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxItemIndicator, ComboboxList, ComboboxTrigger } from "@/components/ui/combobox";
  import { SideLabel } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import ProjectAvatar from "../chrome/tabs-bar-project-avatar.svelte";

  interface Props {
    projects: string[];
    value: string;
    onChange: (cwd: string) => void;
    onOpenProject: () => void;
    onNewProject: () => void;
    onCloneRepo: () => void;
    /** The chip's content. */
    trigger: Snippet;
  }

  let { projects, value, onChange, onOpenProject, onNewProject, onCloneRepo, trigger }: Props = $props();

  const side = SideLabel.get();
  let open = $state(false);
  // The text of the search field (bits-ui does not filter: the matching rows are rendered here).
  let search = $state("");
  const matches = (p: string, q: string) => {
    const n = q.trim().toLowerCase();
    const s = side(p);
    return !n || [projectName(p), p, s?.label ?? "", s?.short ?? ""].some((x) => x.toLowerCase().includes(n));
  };
  const rows = $derived(projects.filter((p) => matches(p, search)));
  let chipEl: HTMLElement | undefined;
  const setOpen = (o: boolean) => {
    const was = open;
    open = o;
    // The field starts empty on each open.
    if (!o) search = "";
    // A close (Escape, a pick) returns the focus to the chip, unless the user moved it elsewhere meanwhile.
    if (was && !o)
      void tick().then(() => {
        const a = document.activeElement;
        if (!a || a === document.body || a.matches('[data-testid="project-search"]')) chipEl?.focus();
      });
  };
</script>

<Combobox {open} onOpenChange={setOpen} {value} inputValue={search} onValueChange={(v) => v && v !== value && ((search = projectName(v)), onChange(v))}>
  <ComboboxTrigger aria-label={t("app.main.project")} title={value} data-testid="project-chip" aria-expanded={open} {@attach (el: HTMLElement) => ((chipEl = el), () => (chipEl = undefined))} onkeydown={(e: KeyboardEvent) => (e.key === "ArrowDown" || e.key === "ArrowUp") && (e.preventDefault(), setOpen(true))} class={`${GHOST} flex min-w-0 max-w-full items-center gap-1.5 max-md:h-11! text-foreground hover:bg-secondary`}>
    {@render trigger()}
  </ComboboxTrigger>
  <ComboboxContent
    side="bottom"
    align="start"
    sideOffset={4}
    collisionPadding={16}
    positionerClass="isolate z-50"
    class="flex max-h-[min(24rem,var(--available-height))] w-96 max-w-[calc(100vw-2rem)] origin-(--transform-origin) flex-col overflow-hidden rounded-2xl border bg-popover p-0.5 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
  >
    <div class="flex shrink-0 items-center gap-2 border-b px-3">
      <SearchIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
      <ComboboxInput
        type="search"
        autocomplete="off"
        aria-label={t("app.main.projectSearch")}
        placeholder={t("app.main.projectSearch")}
        data-testid="project-search"
        {@attach (el: HTMLElement) => void el.focus()}
        oninput={(e: Event) => (search = (e.currentTarget as HTMLInputElement).value)}
        class="h-9 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:h-8 md:text-sm pointer-coarse:h-11"
      />
    </div>
    {#if !rows.length}
      <ComboboxEmpty class="px-3 py-3 text-muted-foreground empty:hidden">{t("app.main.projectSearchEmpty")}</ComboboxEmpty>
    {/if}
    <ComboboxList class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
      {#each rows as p (p)}
        <ComboboxItem value={p} label={projectName(p)} class="relative flex min-h-7 w-full cursor-pointer items-center gap-2 rounded-sm py-1 pr-8 pl-3 font-normal outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-[selected]:font-medium pointer-coarse:min-h-11">
          <ProjectAvatar cwd={p} />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate">{projectName(p)}</span>
            <span class="truncate text-muted-foreground text-xs" title={p}>{p}</span>
          </span>
          <SideBadge cwd={p} />
          <ComboboxItemIndicator class="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
            <CheckIcon aria-hidden="true" class="size-4" />
          </ComboboxItemIndicator>
        </ComboboxItem>
      {/each}
    </ComboboxList>
    <div data-slot="select-footer" class="shrink-0 border-t bg-popover pt-0.5">
      <button type="button" data-testid="project-popup-open" onclick={() => (setOpen(false), onOpenProject())} class={FOOTER_ROW}>
        <FolderOpenIcon aria-hidden="true" class="size-4" />
        {t("app.main.openProjectEllipsis")}
      </button>
      <button type="button" data-testid="project-popup-new" onclick={() => (setOpen(false), onNewProject())} class={FOOTER_ROW}>
        <FolderPlusIcon aria-hidden="true" class="size-4" />
        {t("app.main.newProjectEllipsis")}
      </button>
      <button type="button" data-testid="project-popup-clone" onclick={() => (setOpen(false), onCloneRepo())} class={FOOTER_ROW}>
        <DownloadIcon aria-hidden="true" class="size-4" />
        {t("app.main.cloneRepoEllipsis")}
      </button>
    </div>
  </ComboboxContent>
</Combobox>
