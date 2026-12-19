<script lang="ts">
  // "Watched sessions" popover of an Assistant session header (docs/spec.md "Assistant: watch"): one row per watched session with Unwatch, and Unwatch all.
  import type { SessionListItem, SessionState } from "@claude-ui/protocol";
  import EyeIcon from "@lucide/svelte/icons/eye";
  import { displayTitle, stateName } from "@web/sessions.ts";
  import { projectName } from "@web/tabs.ts";
  import { Button } from "@/components/ui/button";
  import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
  import StateIcon from "@/chrome/sidebar-state-icon.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    sessions: SessionListItem[];
    stateOf: (s: SessionListItem) => SessionState;
    onOpen: (id: string) => void;
    /** `ids` absent: unwatch all. Rejects on failure (the caller shows the error). */
    onUnwatch: (ids?: string[]) => Promise<unknown>;
  }

  let { sessions, stateOf, onOpen, onUnwatch }: Props = $props();
  let open = $state(false);
  let confirmAll = $state(false);
  let busy = $state(new Set<string>());
  const titleOf = (s: SessionListItem) => displayTitle(s.title) || t("app.focusPage.untitled");

  $effect(() => {
    if (!open) confirmAll = false;
  });

  async function run(key: string, ids?: string[]) {
    busy = new Set(busy).add(key);
    try {
      await onUnwatch(ids);
    } catch {
      // The caller shows the error and restores the list.
    } finally {
      const next = new Set(busy);
      next.delete(key);
      busy = next;
    }
  }
  function unwatchAll() {
    if (!confirmAll) return void (confirmAll = true);
    confirmAll = false;
    void run("*");
  }
</script>

{#if sessions.length}
  <Popover bind:open>
    <PopoverTrigger
      aria-label={t("assistant.watch.open", { count: sessions.length })}
      data-testid="assistant-watching"
      class="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-xs border-[0.5px] bg-muted px-1 text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:text-foreground max-md:h-11 max-md:min-w-11 max-md:justify-center max-md:px-2"
    >
      <EyeIcon class="size-3" aria-hidden="true" />
      <span aria-hidden="true">{t("assistant.watch.trigger", { count: sessions.length })}</span>
    </PopoverTrigger>
    <PopoverContent
      align="start"
      sideOffset={6}
      positionerClass="z-50"
      data-testid="assistant-watched-panel"
      class="max-h-[60dvh] w-80 max-w-[calc(100vw-2rem)] origin-(--transform-origin) overflow-y-auto rounded-2xl border bg-popover p-3 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none"
    >
      <PopoverTitle class="font-medium">{t("assistant.watch.title")}</PopoverTitle>
      <ul class="mt-2 flex flex-col gap-1">
        {#each sessions as s (s.id)}
          {@const st = stateOf(s)}
          <li class="flex items-center gap-1" data-testid="watched-session-row" data-session-id={s.id}>
            <button
              type="button"
              class={["flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11", s.archived && "opacity-70"]}
              onclick={() => onOpen(s.id)}
              data-testid="watched-session-open"
            >
              <span class="flex size-4 shrink-0 items-center justify-center"><StateIcon state={st} /></span>
              <span class="flex min-w-0 flex-col">
                <span class="truncate">{titleOf(s)}</span>
                <span class="truncate text-muted-foreground text-xs">{projectName(s.cwd)} · {stateName(st)}{s.archived ? ` · ${t("assistant.watch.archived")}` : ""}</span>
              </span>
            </button>
            <Button
              variant="ghost"
              size="sm"
              class="max-md:h-11"
              disabled={busy.has(s.id) || busy.has("*")}
              aria-label={t("assistant.watch.unwatchNamed", { title: titleOf(s) })}
              onclick={() => void run(s.id, [s.id])}
              data-testid="watched-session-unwatch"
            >
              {t("assistant.watch.unwatch")}
            </Button>
          </li>
        {/each}
      </ul>
      <Button
        variant={confirmAll ? "destructive" : "outline"}
        size="sm"
        class="mt-2 w-full max-md:h-11"
        disabled={busy.has("*")}
        onclick={unwatchAll}
        data-testid="watched-unwatch-all"
      >
        {confirmAll ? t("assistant.watch.unwatchAllConfirm", { count: sessions.length }) : t("assistant.watch.unwatchAll")}
      </Button>
    </PopoverContent>
  </Popover>
{/if}
