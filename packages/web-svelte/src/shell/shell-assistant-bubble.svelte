<script lang="ts">
  // The Assistant bubble (docs/spec.md "Assistant: bubble"): a round button in the bottom-right corner and the overlay it opens over the current page.
  import BotIcon from "@lucide/svelte/icons/bot";
  import SquarePenIcon from "@lucide/svelte/icons/square-pen";
  import SquareArrowOutUpRightIcon from "@lucide/svelte/icons/square-arrow-out-up-right";
  import { without } from "@web/app-shell.ts";
  import { badgeText, BUBBLE, bubbleBottom, overlayRect } from "@web/assistant-bubble.ts";
  import { clampRect } from "@web/aside.ts";
  import { isClearCommand } from "@web/clear.ts";
  import { isImeKey } from "@web/ime.ts";
  import { shownState } from "@web/store.ts";
  import { displayTitle } from "@web/sessions.ts";
  import type { OpenViewer } from "@web/viewer.ts";
  import { NO_LINKS } from "@web/workers.ts";
  import { Button } from "@/components/ui/button";
  import { FileLinkContext, PlanTabContext, QuoteContext, ViewerContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { phone as phoneRune } from "@/lib/runes/narrow.svelte";
  import AsideOverlay from "@/transcript/aside-overlay.svelte";
  import SessionSkeleton from "@/transcript/session-skeleton.svelte";
  import { useApp } from "./app-context.ts";
  import SessionTab from "./session-tab.svelte";
  import { watch } from "./runes.svelte.ts";

  const app = useApp();
  const phoneState = phoneRune();
  const phone = $derived(phoneState.current);
  // Same contexts as the Aside overlay and the session tabs.
  ViewerContext.set(((t, opener) => app.panels.openViewer(t, opener)) as OpenViewer);
  PlanTabContext.set(() => app.panels.showPlan());
  FileLinkContext.set((p, l) => app.panels.openFileLink(p, l));
  QuoteContext.set((q) => app.bubble.target && (app.send.dockInsert = { ...app.send.dockInsert, [app.bubble.target]: q }));

  const visible = $derived(!!app.conn.assistantCwd && !app.popup && app.conn.status !== "unauthorized");
  const shown = $derived(visible && !app.bubble.hidden && !phone);
  const target = $derived(app.bubble.target);
  const id = $derived(target);
  const s = $derived(id ? app.ws.sessionOf(id) : undefined);
  const v = $derived(id ? app.ws.viewOf(id) : undefined);
  const title = $derived(displayTitle(app.conn.list.find((x) => x.id === target)?.title ?? "") || t("assistant.bubble.untitled"));
  const label = $derived(app.bubble.badge > 0 ? t("assistant.bubble.labelCount", { count: app.bubble.badge }) : t("assistant.bubble.label"));
  const notHere = () => Promise.reject(new Error("Not available inside the Assistant overlay"));

  // The bubble rises above a prompt box it would cover (a split's right pane, a narrow window); toasts and Aside chips sit above it.
  let bottom = $state<number>(BUBBLE.inset);
  const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });
  function measure() {
    const area = document.querySelector('[data-testid="work-area"]');
    const boxes = [...(area ?? document).querySelectorAll<HTMLElement>('[data-testid="prompt-box"]')].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const next = bubbleBottom(viewport(), boxes);
    if (next !== bottom) bottom = next;
  }
  $effect(() => {
    if (!shown) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const ro = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    const observe = () => {
      ro?.disconnect();
      for (const el of document.querySelectorAll('[data-testid="prompt-box"]')) ro?.observe(el);
      schedule();
    };
    window.addEventListener("resize", schedule);
    // The panes (a split, a panel) come and go with these.
    const deps = new MutationObserver(observe);
    deps.observe(document.body, { childList: true, subtree: true });
    observe();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      deps.disconnect();
      ro?.disconnect();
    };
  });
  watch(
    () => [app.ws.activeId, app.split.visibleIds.join(), app.ui.sidebar, app.panels.sideShown, app.panels.bottomShown],
    () => void requestAnimationFrame(measure),
  );
  $effect(() => {
    if (!shown) return;
    document.documentElement.style.setProperty("--assistant-bubble-top", `${bottom + BUBBLE.size + BUBBLE.gap}px`);
    return () => document.documentElement.style.removeProperty("--assistant-bubble-top");
  });

  const rect = $derived(app.bubble.rect ? clampRect(app.bubble.rect, viewport()) : overlayRect(viewport(), (shown ? bottom : BUBBLE.inset) + BUBBLE.size));

  // Focus: into the overlay's prompt box on open; back to the bubble on close when it was inside.
  let button = $state<HTMLButtonElement>();
  let wasOpen = false;
  watch(
    () => app.bubble.open,
    () => {
      const open = app.bubble.open;
      if (open) {
        wasOpen = true;
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-assistant-overlay] [data-testid="prompt-box"] textarea')?.focus());
      } else if (wasOpen) {
        wasOpen = false;
        if (!document.activeElement || document.activeElement === document.body || document.querySelector("[data-assistant-overlay]")?.contains(document.activeElement)) button?.focus();
      }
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

  const onKeydown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || isImeKey(e) || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
    // A running turn: the pane's Esc stops it; the next Esc closes.
    if (shownState(v) === "running") return;
    app.bubble.close();
  };
</script>

{#snippet actions()}
  <Button type="button" variant="ghost" size="icon-sm" class="max-md:size-11" aria-label={t("assistant.bubble.newConversation")} title={t("assistant.bubble.newConversation")} data-testid="assistant-bubble-new" onclick={() => app.bubble.newConversation()}>
    <SquarePenIcon />
  </Button>
  {#if target}
    <Button type="button" variant="ghost" size="icon-sm" class="max-md:size-11" aria-label={t("assistant.bubble.openTab")} title={t("assistant.bubble.openTab")} data-testid="assistant-bubble-open-tab" onclick={() => app.bubble.openAsTab()}>
      <SquareArrowOutUpRightIcon />
    </Button>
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
    class="fixed right-4 z-30 flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-floating transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none max-sm:hidden"
    style="bottom: {bottom}px"
    onclick={() => app.bubble.toggle()}
  >
    <BotIcon class="size-5" />
    {#if app.bubble.badge > 0}
      <span data-testid="assistant-bubble-badge" class="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] text-destructive-foreground tabular-nums">{badgeText(app.bubble.badge)}</span>
    {/if}
  </button>
{/if}

{#if visible && app.bubble.open}
  <div class="contents animate-in fade-in-0 zoom-in-95 duration-150 motion-reduce:animate-none">
    <AsideOverlay
      kind="assistant"
      id={id ?? "assistant"}
      index={0}
      {title}
      heading={t("assistant.bubble.heading", { title })}
      minimized={false}
      {rect}
      onRect={(r) => (app.bubble.rect = r)}
      onClose={() => app.bubble.close()}
      onFocus={() => (app.bubble.focused = true)}
      {actions}
      {onKeydown}
    >
      {#if id && s && v}
        <SessionTab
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
            onPrompt: (text, images) => (isClearCommand(text) ? Promise.reject(new Error(t("assistant.bubble.clearInTab"))) : app.send.sendPrompt(id, text, images)),
          }}
        />
      {:else if id && app.conn.failedTabs.has(id)}
        <p class="m-auto text-muted-foreground text-sm">{t("app.main.loading")}</p>
      {:else if id}
        <SessionSkeleton session={s} />
      {:else}
        <div data-testid="assistant-bubble-empty" class="m-auto flex flex-col items-center gap-3 p-6 text-center">
          <p class="text-muted-foreground text-sm">{t("assistant.bubble.empty")}</p>
          <Button type="button" size="sm" class="max-md:h-11" onclick={() => app.bubble.newConversation()}>{t("assistant.bubble.newConversation")}</Button>
        </div>
      {/if}
    </AsideOverlay>
  </div>
{/if}
