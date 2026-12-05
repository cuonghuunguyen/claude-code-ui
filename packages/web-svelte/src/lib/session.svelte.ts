import type { Event } from "@claude-ui/protocol";
import { SvelteMap } from "svelte/reactivity";
import { applyEvent, emptySession, timeline, type SessionView, type TimelineItem } from "@web/store.ts";

/**
 * Session views for the Svelte UI over the pure reducer of packages/web/src/store.ts (events apply idempotently by seq).
 * Each view is replaced, never mutated, by a reducer step; the map is keyed, so a reader of one session re-runs only when that session's
 * view changes. Inside a view the reducer keeps the identity of every part that did not change, so `{#each timeline as item (key)}` keyed
 * by part id re-renders only the parts a streaming delta touched. Views are stored raw (SvelteMap does not deep-proxy values).
 */
export class SessionViews {
  #views = new SvelteMap<string, SessionView>();

  get(id: string | undefined): SessionView | undefined {
    return id === undefined ? undefined : this.#views.get(id);
  }
  /** Ids that have a view (reactive). */
  ids(): string[] {
    return [...this.#views.keys()];
  }
  set(id: string, view: SessionView): void {
    this.#views.set(id, view);
  }
  /** Applies one wire event to the session's view (an empty view when none yet). */
  apply(id: string, event: Event): SessionView {
    const next = applyEvent(this.#views.get(id) ?? emptySession(), event);
    this.#views.set(id, next);
    return next;
  }
  delete(id: string): void {
    this.#views.delete(id);
  }
  clear(): void {
    this.#views.clear();
  }
}

/**
 * Reactive timeline of one session (or of one subagent run with `parentId`). Call during component init:
 * `const items = timelineOf(views, () => id); ... items.current`.
 */
export function timelineOf(views: SessionViews, id: () => string | undefined, parentId?: () => string | undefined): { readonly current: TimelineItem[] } {
  const items = $derived.by(() => {
    const view = views.get(id());
    return view ? timeline(view, parentId?.()) : [];
  });
  return {
    get current() {
      return items;
    },
  };
}

/** Stable key of a timeline item for keyed `{#each}`. */
export const itemKey = (item: TimelineItem): string => (item.kind === "part" ? item.part.id : item.id);
