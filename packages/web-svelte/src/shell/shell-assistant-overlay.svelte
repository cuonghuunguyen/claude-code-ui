<script lang="ts">
  // The Assistant bubble's overlay (docs/spec.md "Assistant: bubble"), loaded on the first open or hover so the entry chunk keeps only the button.
  import type { Snippet } from "svelte";
  import { BUBBLE, fitRect, overlayRect } from "@web/assistant-bubble.ts";
  import { isImeKey } from "@web/ime.ts";
  import { shownState } from "@web/store.ts";
  import { displayTitle } from "@web/sessions.ts";
  import type { OpenViewer } from "@web/viewer.ts";
  import { FileLinkContext, PlanTabContext, QuoteContext, ViewerContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import AsideOverlay from "@/transcript/aside-overlay.svelte";
  import { useApp } from "./app-context.ts";

  /** Px between the viewport bottom and the bubble's bottom edge (the overlay opens above it). */
  let { lift, actions, body }: { lift: number; actions: Snippet; body: Snippet } = $props();
  const app = useApp();
  // Same contexts as the Aside overlay and the session tabs.
  ViewerContext.set(((t, opener) => app.panels.openViewer(t, opener)) as OpenViewer);
  PlanTabContext.set(() => app.panels.showPlan());
  FileLinkContext.set((p, l) => app.panels.openFileLink(p, l));
  QuoteContext.set((q) => app.bubble.target && (app.send.dockInsert = { ...app.send.dockInsert, [app.bubble.target]: q }));

  const id = $derived(app.bubble.target);
  const v = $derived(id ? app.ws.viewOf(id) : undefined);
  const title = $derived(displayTitle(app.conn.list.find((x) => x.id === id)?.title ?? "") || t("assistant.bubble.label"));
  // The whole window stays inside the viewport, also after the window shrinks (a rect stored on a bigger screen).
  let vp = $state({ w: window.innerWidth, h: window.innerHeight });
  const rect = $derived(fitRect(app.bubble.rect ?? overlayRect(vp, lift + BUBBLE.size), vp));

  $effect(() => {
    const resize = () => (vp = { w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  });

  const onKeydown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || isImeKey(e) || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
    // A running turn: the pane's Esc stops it; the next Esc closes.
    if (shownState(v) === "running") return;
    app.bubble.close();
  };
</script>


  <div class="contents animate-in fade-in-0 zoom-in-95 duration-150 motion-reduce:animate-none">
    <AsideOverlay
      kind="assistant"
      id={id ?? "assistant"}
      index={0}
      {title}
      heading="{t("assistant.bubble.label")}: {title}"
      minimized={false}
      {rect}
      onRect={(r) => (app.bubble.rect = r)}
      onClose={() => app.bubble.close()}
      onFocus={() => (app.bubble.focused = true)}
      {actions}
      {onKeydown}
    >
      {@render body()}
    </AsideOverlay>
  </div>
