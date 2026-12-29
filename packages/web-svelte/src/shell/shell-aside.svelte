<script lang="ts">
  // One Aside overlay (App.tsx 4493-4546): a /btw Aside, a Discussion Point popup or a draft Point; its body is a session pane with overrides.
  import { isClearCommand } from "@web/clear.ts";
  import { clampRect, defaultRect, type AsideState } from "@web/aside.ts";
  import { excerptOf, outcomeStale, pointBySession } from "@web/discussions.ts";
  import { without } from "@web/app-shell.ts";
  import { NO_LINKS } from "@web/workers.ts";
  import AsideOverlay from "@/transcript/aside-overlay.svelte";
  import SessionSkeleton from "@/transcript/session-skeleton.svelte";
  import type { OpenViewer } from "@web/viewer.ts";
  import { FileLinkContext, PlanTabContext, QuoteContext, ViewerContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";
  import SessionTab from "./session-tab.svelte";

  let { a, i }: { a: AsideState; i: number } = $props();
  const app = useApp();
  // The keyed each gives a component per popup id (a draft becomes a Point's popup under a new id): `a.id` never changes here.
  // svelte-ignore state_referenced_locally
  const id = a.id;
  // Same contexts as the session tabs of the main area (React: one provider tree for both).
  ViewerContext.set(((t, opener) => app.panels.openViewer(t, opener)) as OpenViewer);
  PlanTabContext.set(() => app.panels.showPlan());
  FileLinkContext.set((p, l) => app.panels.openFileLink(p, l));
  // A quote from the aside's own timeline goes into the aside's prompt box (same map as docked sessions).
  QuoteContext.set((q) => (app.send.dockInsert = { ...app.send.dockInsert, [id]: q }));

  const s = $derived(app.ws.sessionOf(id));
  const v = $derived(app.ws.viewOf(id));
  const rect = $derived(a.rect ?? defaultRect(i, { w: window.innerWidth, h: window.innerHeight }));
  const notHere = () => Promise.reject(new Error("Not available inside an aside"));
  const pointInfo = $derived(a.point ? pointBySession(app.asides.discussions, id) : undefined);
  const draft = $derived(a.draft);
  const excerpt = $derived(pointInfo ? excerptOf(pointInfo.point) : draft?.anchor ? excerptOf({ anchor: draft.anchor } as never) : undefined);
  const heading = $derived(excerpt ? t("session.point.title", { excerpt }) : t("session.point.wholeTitle"));
  const pointMode = $derived(pointInfo || draft ? { heading, quote: pointInfo?.point.anchor?.quote ?? draft?.anchor?.quote, footer: pointInfo ? footer : undefined } : undefined);
  const index = $derived(app.asides.asides.filter((x, j) => j < i && x.minimized).length);
</script>

{#snippet footer()}
  {#if pointInfo}
    {#await import("@/transcript/discussion-lazy-point-footer.svelte") then m}
      {@const PointFooter = m.default}
      <PointFooter
        discussion={pointInfo.discussion}
        point={pointInfo.point}
        stale={outcomeStale(v)}
        onClose={() => app.asides.closePointPopup(id)}
        request={(msg) => app.conn.request({ ...msg, sessionId: pointInfo.ownerId } as never)}
      />
    {/await}
  {/if}
{/snippet}

<AsideOverlay
  {id}
  point={pointMode}
  {index}
  title={a.title}
  readOnly={a.readOnly}
  minimized={a.minimized}
  {rect}
  onRect={(r) => app.asides.setRect(id, clampRect(r, { w: window.innerWidth, h: window.innerHeight }))}
  onMinimize={() => app.asides.minimize(id)}
  onRestore={() => app.asides.restore(id)}
  onClose={() => (a.point || a.draft ? app.asides.closePointPopup(id) : app.asides.closeAside(id))}
  onKeep={() => void app.asides.keepAside(id)}
  onPopOut={app.popups.supported && !a.point && !a.draft ? () => app.popups.open(id, "aside", { aside: { owner: a.ownerId, from: a.from, title: a.title } }) && app.asides.handOff(id) : undefined}
  onFocus={() => app.asides.focus(id)}
>
  {#if draft}
    {#await import("@/transcript/discussion-lazy-draft-point-body.svelte") then m}
      {@const DraftPointBody = m.default}
      <DraftPointBody initial={draft.text} onText={(text) => app.asides.setDraftText(id, text)} onSend={(text) => app.asides.sendPointDraft(id, text)} />
    {/await}
  {:else if s && v}
    <SessionTab
      {id}
      {s}
      {v}
      pend={app.send.optimistic[id]}
      o={{
        active: app.asides.asideFocused === id,
        aside: true,
        scrollKey: 0,
        insert: app.send.dockInsert[id],
        onInserted: () => (app.send.dockInsert = without(app.send.dockInsert, id)),
        rewindTo: undefined,
        revealHit: undefined,
        run: undefined,
        place: undefined,
        links: NO_LINKS,
        onLoadOlder: () => Promise.resolve(),
        onAside: notHere,
        onQuickCompact: undefined,
        onMode: (mode) => app.send.configure({ type: "session.setPermissionMode", sessionId: id, mode }).then((ok) => (ok && app.asides.unlock(id), ok)),
        onPrompt: (text, images) => (isClearCommand(text) ? notHere() : app.send.sendPrompt(id, text, images)),
      }}
    />
  {:else if app.conn.failedTabs.has(id)}
    <p class="m-auto text-muted-foreground text-sm">{t(app.conn.engineOff(id) ? "app.main.codexOff" : "app.main.loading")}</p>
  {:else}
    <SessionSkeleton session={s} />
  {/if}
</AsideOverlay>
