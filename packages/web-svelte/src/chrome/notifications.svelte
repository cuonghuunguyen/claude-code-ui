<script lang="ts">
  import { untrack, type Component } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import CircleX from "@lucide/svelte/icons/circle-x";
  import Lock from "@lucide/svelte/icons/lock";
  import MessageCircleQuestionMark from "@lucide/svelte/icons/message-circle-question-mark";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import X from "@lucide/svelte/icons/x";
  import type { Key } from "@web/i18n.ts";
  import { ageLabel, inlineActions, visibleCards, type Card } from "@web/notify.ts";
  import { Button } from "@/components/ui/button";
  import { TOAST_CARD } from "@/components/app/toast.svelte";
  import { t as tr } from "@/lib/runes/i18n.svelte";
  import { phone } from "@/lib/runes/narrow.svelte";
  import { FINISHED_MS, MAX_CARDS } from "./notifications.ts";
  import type { CardItem } from "./notifications.types.ts";
  import TabsBarProjectAvatar from "./tabs-bar-project-avatar.svelte";

  type IconComponent = Component<{ class?: string; "aria-hidden"?: "true" }>;
  const KIND: Record<"permission" | "question" | "finished" | "error", { label: Key; Icon: IconComponent; color: string }> = {
    permission: { label: "notifications.kind.permission", Icon: TriangleAlert, color: "text-warning" },
    question: { label: "notifications.kind.question", Icon: MessageCircleQuestionMark, color: "text-warning" },
    finished: { label: "notifications.kind.finished", Icon: CircleCheck, color: "text-success" },
    error: { label: "notifications.kind.error", Icon: CircleX, color: "text-destructive" },
  };

  const FOCUS_RING = "outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info";
  const ACT = "max-sm:h-11 pointer-coarse:h-11";

  interface Props {
    items: CardItem[];
    /** Date.now() as of the last minute tick: the age label. */
    now: number;
    /** Bumped by the "Go to notifications" command: focus moves to the newest card. */
    focusTick: number;
    /** A drawer, a dialog or the palette is open: the cards wait out of sight. */
    hidden: boolean;
    /** Allow once or Deny; rejects when it was not sent. */
    onRespond: (card: Card, decision: "allow" | "deny") => Promise<unknown>;
    onOpenFocus: (card: Card) => void;
    onOpenSession: (card: Card) => void;
    onDismiss: (sessionId: string) => void;
    /** The "+N more need you" pill: Focus lists them all. */
    onOpenAll: () => void;
    /** Where focus goes when a card that had it leaves and nothing else can take it: the prompt box. */
    restoreFocus: () => void;
  }

  let { items, now, focusTick, hidden, onRespond, onOpenFocus, onOpenSession, onDismiss, onOpenAll, restoreFocus }: Props = $props();

  const isPhone = phone();
  const visibility = $derived(visibleCards(items.map((i) => i.card), isPhone.current ? 1 : MAX_CARDS));
  const hiddenWaiting = $derived(visibility.hiddenWaiting);
  const byCard = $derived(new Map(items.map((i) => [i.card, i])));
  const visible = $derived(hidden ? [] : visibility.shown.map((c) => byCard.get(c)!));
  let region = $state<HTMLElement | null>(null);
  let remembered: HTMLElement | null = null;
  let focusedSession: string | undefined;
  let sending = $state<Record<string, boolean>>({});
  let failed = $state<Record<string, string>>({});

  // A finished card (not one of a scheduled run) goes after 8 s, unless the pointer is over the region or focus is inside it (WCAG 2.2.1); the timer waits while the page is hidden.
  const left = new Map<string, number>();
  // Finished and error cards that do not fit are dropped, not kept for later (they would come back with an old age); those of a scheduled run wait.
  const dropped = $derived(
    items
      .filter((i) => !visibility.shown.includes(i.card) && !i.card.stay && (i.card.kind === "finished" || i.card.kind === "error"))
      .map((i) => i.card.sessionId)
      .join(),
  );
  $effect(() => {
    const d = dropped;
    if (d) untrack(() => d.split(",").forEach((id) => onDismiss(id)));
  });
  const finishedKeys = $derived(
    visible
      .filter((i) => i.card.kind === "finished" && !i.card.stay)
      .map((i) => `${i.card.sessionId}:${i.card.since}`)
      .join(),
  );
  $effect(() => {
    const live = new Set(finishedKeys.split(",").filter(Boolean));
    for (const k of [...left.keys()]) if (!live.has(k)) left.delete(k);
    if (!live.size) return;
    const timer = setInterval(() => {
      // Read at the tick, not tracked by events: a card removed under the pointer or the focus fires no leave or blur.
      if (region?.matches(":hover") || region?.contains(document.activeElement) || document.visibilityState === "hidden") return;
      for (const k of live) {
        const rest = (left.get(k) ?? FINISHED_MS) - 250;
        left.set(k, rest);
        if (rest <= 0) {
          // Stays in the map (never due again) until the card is gone.
          left.set(k, Infinity);
          onDismiss(k.slice(0, k.lastIndexOf(":")));
        }
      }
    }, 250);
    return () => clearInterval(timer);
  });

  const actions = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>("[data-action]")].filter((b) => b.closest("article"));
  /** Focus after a card leaves: the neighbour card, else what had focus before, else the prompt box. */
  const handOver = (article: Element) => {
    const sibling = article.nextElementSibling?.matches("article") ? article.nextElementSibling : article.previousElementSibling?.matches("article") ? article.previousElementSibling : null;
    const next = sibling?.querySelector<HTMLElement>("[data-action]") ?? (remembered?.isConnected ? remembered : null);
    if (next) next.focus();
    else restoreFocus();
    remembered = null;
  };

  $effect(() => {
    const tick = focusTick;
    if (!tick) return;
    untrack(() => {
      const first = region && actions(region)[0];
      if (!first) return;
      if (!region!.contains(document.activeElement)) remembered = document.activeElement as HTMLElement | null;
      first.focus();
    });
  });

  // A card that had focus left without a key press (answered in Focus or by another tab): focus must not fall to the page.
  const keys = $derived(visible.map((i) => i.card.sessionId).join());
  // A card that moved on to the session's next request has new buttons: focus on the old one must not carry over to answer another request.
  const requests = $derived(visible.map((i) => `${i.card.sessionId}:${i.d.requestId ?? i.card.kind}`).join());
  $effect(() => {
    const ks = keys;
    void requests;
    untrack(() => {
      const id = focusedSession;
      if (id && ks.split(",").includes(id) && (!document.activeElement || document.activeElement === document.body)) {
        // Never an answer button: the card now shows a request that was not read yet, and Enter must not answer it.
        const open = region?.querySelector<HTMLElement>(`article[data-session="${id}"] [data-open-focus]`);
        if (open) open.focus();
        else restoreFocus();
        return;
      }
      if (!id || ks.split(",").includes(id)) return;
      focusedSession = undefined;
      if (document.activeElement && document.activeElement !== document.body) return;
      const next = region && actions(region)[0];
      if (next) next.focus();
      else if (remembered?.isConnected) remembered.focus();
      else restoreFocus();
    });
  });

  // Native listener (not a delegated one): Esc in the page stops the running turn, so a notice must take it before it reaches the document.
  const keydown: Attachment<HTMLElement> = (node) => {
    const onKeyDown = (e: KeyboardEvent) => {
      const article = (e.target as Element).closest("article");
      if (!article) {
        // The "+N more" pill: Esc must not stop the page's running turn either.
        if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), restoreFocus());
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handOver(article);
        onDismiss(article.getAttribute("data-session")!);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const all = [...node.querySelectorAll("article")];
        const to = all[all.indexOf(article) + (e.key === "ArrowDown" ? 1 : -1)]?.querySelector<HTMLElement>("[data-action]");
        if (to) (e.preventDefault(), to.focus());
      }
    };
    node.addEventListener("keydown", onKeyDown);
    return () => node.removeEventListener("keydown", onKeyDown);
  };

  const respond = async (card: Card, requestId: string | undefined, decision: "allow" | "deny", article: Element) => {
    // Only the request the card shows right now, the one the button was made for.
    if (!requestId || card.requestId !== requestId || article.getAttribute("data-request") !== requestId) return;
    if (sending[card.sessionId]) return;
    sending = { ...sending, [card.sessionId]: true };
    const { [card.sessionId]: _drop, ...rest } = failed;
    failed = rest;
    try {
      await onRespond(card, decision);
      // The settled event removes the card; the focus goes to the next one first.
      if (article.contains(document.activeElement)) handOver(article);
    } catch (e) {
      failed = { ...failed, [card.sessionId]: (e as Error).message };
    } finally {
      const { [card.sessionId]: _done, ...others } = sending;
      sending = others;
    }
  };
</script>

{#if visible.length}
  <section
    bind:this={region}
    aria-label={tr("notifications.region")}
    data-testid="notifications"
    class="pointer-events-none flex flex-col gap-2 max-sm:fixed max-sm:inset-x-4 max-sm:top-20 max-sm:z-1000 sm:flex-col-reverse"
    {@attach keydown}
    onfocusin={(e) => {
      focusedSession = (e.target as Element).closest("article")?.getAttribute("data-session") ?? undefined;
    }}
    onfocusout={(e) => {
      // Focus left the cards (a click on a blank area, another control): forget the card, so a later arrival never pulls it back.
      // A card removed under focus is not a departure: the effect above still hands the focus over.
      if (!e.currentTarget.contains(e.relatedTarget as Node | null) && (e.target as Element).isConnected) focusedSession = undefined;
    }}
  >
    {#each visible as { card, d, title, place, cwd } (card.sessionId)}
      {@const id = `n-${card.sessionId}`}
      {@const kind = KIND[d.kind]}
      {@const answer = inlineActions(d) === "answer"}
      {@const busy = !!sending[card.sessionId]}
      {@const lowEdit = d.kind === "permission" && d.tier === "low" && !answer}
      {@const named = d.tool ? `${d.tool}${d.body ? ` ${d.body}` : ""}` : d.summary}
      <article
        aria-labelledby="{id}-t"
        aria-describedby="{id}-k {id}-b"
        data-session={card.sessionId}
        data-kind={d.kind}
        data-request={d.requestId}
        data-testid="notification"
        class="{TOAST_CARD} flex flex-col gap-1.5 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2"
      >
        <div class="flex items-start gap-2">
          {#if cwd}<TabsBarProjectAvatar {cwd} />{/if}
          <div class="min-w-0 flex-1">
            <p id="{id}-t" class="truncate font-[530] text-[13px] leading-4">{title}</p>
            <p class="truncate text-[11px] text-muted-foreground leading-4">{place}</p>
          </div>
          <time class="shrink-0 text-[11px] text-muted-foreground leading-4 tabular-nums">{ageLabel(now - card.since)}</time>
          <button
            type="button"
            aria-label={tr("notifications.dismiss", { title })}
            onclick={(e) => (handOver(e.currentTarget.closest("article")!), onDismiss(card.sessionId))}
            class="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:-m-3 pointer-coarse:size-11 max-sm:-m-3 max-sm:size-11 {FOCUS_RING}"
          >
            <X aria-hidden="true" class="size-4" />
          </button>
        </div>
        <p id="{id}-k" class="flex items-center gap-1.5 text-xs leading-4 font-medium {kind.color}">
          <kind.Icon aria-hidden="true" class="size-3.5 shrink-0" />
          <span>{d.escalated ? tr("notifications.escalated", { kind: tr(kind.label) }) : tr(kind.label)}</span>
          {#if d.kind === "permission" && !d.tier && !d.escalated}
            <span class="ml-1 inline-flex items-center gap-1 rounded-sm bg-secondary px-1.5 text-[11px] text-muted-foreground">
              <Lock aria-hidden="true" class="size-3" />
              {tr("notifications.highTier")}
            </span>
          {/if}
        </p>
        <p id="{id}-b" class="line-clamp-2 text-[13px] leading-[18px] [overflow-wrap:anywhere]">
          {#if d.tool}
            <strong data-tool class="font-[530]">{d.tool}</strong>{#if d.body}{` · ${d.body}`}{/if}
          {:else}
            {d.body}
          {/if}
        </p>
        {#if d.extra > 0}<p class="text-[11px] text-muted-foreground leading-4">{tr("notifications.more", { count: d.extra })}</p>{/if}
        {#if lowEdit}<p class="text-[11px] text-muted-foreground leading-4">{tr("notifications.reviewInFocus")}</p>{/if}
        {#if failed[card.sessionId]}
          <p role="alert" class="text-[11px] text-destructive leading-4">
            {tr("notifications.notSent", { error: failed[card.sessionId]! })}
          </p>
        {/if}
        {#key d.requestId ?? card.kind}
          <div class="mt-0.5 flex flex-wrap items-center gap-2">
            {#if answer}
              <Button type="button" size="sm" data-action aria-label={tr("notifications.allowOnceLabel", { what: named, title })} aria-disabled={busy} class={ACT} onclick={(e) => void respond(card, d.requestId, "allow", e.currentTarget.closest("article")!)}>
                {tr("notifications.allowOnce")}
              </Button>
              <Button type="button" size="sm" variant="secondary" data-action aria-label={tr("notifications.denyLabel", { what: named, title })} aria-disabled={busy} class={ACT} onclick={(e) => void respond(card, d.requestId, "deny", e.currentTarget.closest("article")!)}>
                {tr("notifications.deny")}
              </Button>
              <span class="flex-1"></span>
            {/if}
            {#if d.kind === "permission" || d.kind === "question"}
              <Button type="button" size="sm" variant={answer ? "ghost" : "default"} data-action data-open-focus aria-label={tr("notifications.openFocusLabel", { title })} class={ACT} onclick={() => onOpenFocus(card)}>
                {tr("notifications.openFocus")}
              </Button>
            {/if}
            {#if !answer}
              <Button type="button" size="sm" variant={d.kind === "permission" || d.kind === "question" ? "ghost" : "secondary"} data-action aria-label={tr("notifications.openSessionLabel", { title })} class={ACT} onclick={() => onOpenSession(card)}>
                {tr("notifications.openSession")}
              </Button>
            {/if}
          </div>
        {/key}
      </article>
    {/each}
    {#if hiddenWaiting > 0 && !hidden}
      <button
        type="button"
        data-testid="notifications-more"
        onclick={onOpenAll}
        class="{TOAST_CARD} min-h-11 cursor-pointer py-2 text-left text-[13px] font-medium hover:bg-accent max-sm:w-full sm:min-h-8 sm:py-1.5 {FOCUS_RING}"
      >
        {tr("notifications.moreWaiting", { count: hiddenWaiting })}
      </button>
    {/if}
  </section>
{/if}
