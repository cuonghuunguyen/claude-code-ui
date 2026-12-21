<script lang="ts">
  // The Assistant bubble (docs/spec.md "Assistant: bubble"): a round button in the bottom-right corner and the overlay it opens over the current page.
  import BotIcon from "@lucide/svelte/icons/bot";
  import SquarePenIcon from "@lucide/svelte/icons/square-pen";
  import SquareArrowOutUpRightIcon from "@lucide/svelte/icons/square-arrow-out-up-right";
  import { badgeText, BUBBLE } from "@web/assistant-bubble.ts";
  import { Button } from "@/components/ui/button";
  import { without } from "@web/app-shell.ts";
  import { heirView } from "@web/clear.ts";
  import { NO_LINKS } from "@web/workers.ts";
  import type SessionSkeleton from "@/transcript/session-skeleton.svelte";
  import type SessionTab from "./session-tab.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { phone as phoneRune } from "@/lib/runes/narrow.svelte";
  import { useApp } from "./app-context.ts";
  import { watch } from "./runes.svelte.ts";

  // The session pane components come from the entry chunk (the loader passes them): a lazy chunk importing them would pull them out of it.
  let { Tab, Skeleton }: { Tab: typeof SessionTab; Skeleton: typeof SessionSkeleton } = $props();
  const app = useApp();
  const phoneState = phoneRune();
  const phone = $derived(phoneState.current);
  const visible = $derived(!!app.conn.assistantCwd && !app.popup && app.conn.status !== "unauthorized");
  const shown = $derived(visible && !app.bubble.hidden && !phone);
  const label = $derived(app.bubble.badge > 0 ? t("assistant.bubble.labelCount", { count: app.bubble.badge }) : t("assistant.bubble.label"));

  // The bubble rises above a prompt box it would cover (a split's right pane, a narrow window); toasts and Aside chips sit above it.
  let bottom = $state<number>(BUBBLE.inset);
  let rescan: (() => void) | undefined;
  $effect(() => {
    if (!shown) return;
    let off = false;
    let stop: (() => void) | undefined;
    void import("./assistant-bubble-lift.ts").then((m) => {
      if (off) return;
      const lift = m.startLift((b) => (bottom = b));
      rescan = lift.rescan;
      stop = lift.stop;
    });
    return () => {
      off = true;
      rescan = undefined;
      stop?.();
    };
  });
  watch(
    () => [app.ws.activeId, app.split.visibleIds.join(), app.ui.sidebar, app.panels.sideShown, app.panels.bottomShown, app.asides.asides],
    () => void requestAnimationFrame(() => rescan?.()),
  );
  $effect(() => {
    if (!shown) return;
    document.documentElement.style.setProperty("--assistant-bubble-top", `${bottom + BUBBLE.size + BUBBLE.gap}px`);
    return () => document.documentElement.style.removeProperty("--assistant-bubble-top");
  });


  // The overlay and its pane load lazily: try on each frame (about 1 s) until the prompt box, or the empty state's button, exists.
  function focusOverlay(tries = 60) {
    const box = document.querySelector<HTMLElement>('[data-assistant-overlay] [data-testid="prompt-box"] textarea, [data-assistant-overlay] [data-testid="assistant-bubble-empty"] button');
    if (box) return box.focus();
    if (tries > 0 && app.bubble.open) requestAnimationFrame(() => focusOverlay(tries - 1));
  }
  // Focus: into the overlay's prompt box on open; back to the bubble on close when it was inside.
  let button = $state<HTMLButtonElement>();
  let wasOpen = false;
  watch(
    () => app.bubble.open,
    () => {
      const open = app.bubble.open;
      if (open) {
        wasOpen = true;
        focusOverlay();
      } else if (wasOpen) {
        wasOpen = false;
        if (!document.activeElement || document.activeElement === document.body || document.querySelector("[data-assistant-overlay]")?.contains(document.activeElement)) button?.focus();
      }
    },
  );
  // A new conversation: the focus goes into the new session's prompt box.
  watch(
    () => app.bubble.focusSeq,
    () => {
      if (app.bubble.open) focusOverlay();
    },
  );
  $effect(() => {
    if (!app.bubble.open) return;
    const outside = (e: Event) => {
      const el = document.querySelector("[data-assistant-overlay]");
      if (el && !el.contains(e.target as Node)) app.bubble.focused = false;
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("focusin", outside, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("focusin", outside, true);
    };
  });
  // The overlay loads on the first hover or open (it holds the session pane).
  const notHere = () => Promise.reject(new Error("Not available inside the Assistant overlay"));
  const loadOverlay = () => import("./shell-assistant-overlay.svelte");
</script>

{#snippet actions()}
  <Button type="button" variant="ghost" size="icon-sm" class="max-md:size-11" aria-label={t("assistant.bubble.newConversation")} title={t("assistant.bubble.newConversation")} data-testid="assistant-bubble-new" onclick={() => app.bubble.newConversation()}>
    <SquarePenIcon />
  </Button>
  {#if app.bubble.target}
    <Button type="button" variant="ghost" size="icon-sm" class="max-md:size-11" aria-label={t("files.openInTab")} title={t("files.openInTab")} data-testid="assistant-bubble-open-tab" onclick={() => app.bubble.openAsTab()}>
      <SquareArrowOutUpRightIcon />
    </Button>
  {/if}
{/snippet}

{#snippet body()}
  {@const id = app.bubble.target}
  {@const h = app.bubble.heir}
  {@const v = id ? (app.ws.viewOf(id) ?? (h?.to === id ? heirView(app.conn.views[h.from]) : undefined)) : undefined}
  {@const s = id ? app.ws.sessionOf(id) : undefined}
  {#if id && s && v}
        <Tab
          {id}
          {s}
          {v}
          pend={app.send.optimistic[id]}
          o={{
            active: app.bubble.focused,
            aside: true,
            scrollKey: 0,
            insert: app.send.dockInsert[id],
            onInserted: () => (app.send.dockInsert = without(app.send.dockInsert, id)),
            rewindTo: undefined,
            revealHit: undefined,
            run: undefined,
            place: undefined,
            links: NO_LINKS,
            onLoadOlder: (opts) => app.conn.follows.loadOlder(id, opts),
            onAside: notHere,
            onQuickCompact: undefined,
            onMode: (mode) => app.send.configure({ type: "session.setPermissionMode", sessionId: id, mode }),
            onPrompt: (text, images) => app.send.sendPrompt(id, text, images),
          }}
        />
      {:else if id && app.conn.failedTabs.has(id)}
        <p class="m-auto text-muted-foreground text-sm">{t("app.main.loading")}</p>
      {:else if id}
        <Skeleton session={s} />
      {:else}
        <div data-testid="assistant-bubble-empty" class="m-auto flex flex-col items-center gap-3 p-6 text-center">
          <p class="text-muted-foreground text-sm">{t("assistant.bubble.empty")}</p>
          <Button type="button" size="sm" class="max-md:h-11" onclick={() => app.bubble.newConversation()}>{t("assistant.bubble.newConversation")}</Button>
        </div>
      {/if}
{/snippet}

{#if shown}
  <button
    bind:this={button}
    type="button"
    data-testid="assistant-bubble"
    data-command="assistant.toggle"
    aria-label={label}
    title={label}
    aria-haspopup="dialog"
    aria-expanded={app.bubble.open}
    class="fixed right-4 z-[41] flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-floating transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none max-sm:hidden"
    style="bottom: {bottom}px"
    onclick={() => app.bubble.toggle()}
    onpointerenter={() => void loadOverlay()}
    onfocus={() => void loadOverlay()}
  >
    <BotIcon class="size-5" />
    {#if app.bubble.badge > 0}
      <span data-testid="assistant-bubble-badge" class="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] text-destructive-foreground tabular-nums">{badgeText(app.bubble.badge)}</span>
    {/if}
  </button>
{/if}

{#if visible && app.bubble.open}
  {#await loadOverlay() then m}
    {@const Overlay = m.default}
    <Overlay lift={shown ? bottom : BUBBLE.inset} {actions} {body} />
  {/await}
{/if}
