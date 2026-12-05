// Cache slice: the view cache (GH-771, docs/spec.md "Client state"): the views and the session list of the last page life, in IndexedDB, shown before the socket opens. Not a source of truth.
// Absent where the browser has no IndexedDB (`enabled` false). App.tsx 403-410, 953-1024, 1100, 1526-1570, 1572-1584, 1639-1662.
import { flushSync } from "svelte";
import type { DaemonHello } from "@web/client.ts";
import type { ListResult } from "@claude-ui/protocol";
import { storedToken } from "@web/pairing.ts";
import { ownerOf } from "@web/pane-ref.ts";
import { FOCUS_TAB, NEW_TAB } from "@web/tabs.ts";
import { hashId } from "@web/app-shell.ts";
import { loadUsed } from "@web/tab-used.ts";
import { createSaveScheduler, createViewCache, idbFactory, tokenHash, type CacheMeta, type CachedView, type Hydrated } from "@web/view-cache.ts";
import type { App, CacheSlice } from "./app-types.ts";
import { watch } from "./runes.svelte.ts";

export function createCache(app: App): CacheSlice {
  const cache = idbFactory() ? createViewCache() : undefined;
  /** The daemon the cache was written for. */
  let cachedMeta: CacheMeta | undefined;
  /** The last clear, so a read or save never goes ahead of it. */
  let cacheGate: Promise<unknown> = Promise.resolve();
  /** `lastSeq` of the view each session was last marked for saving. */
  const savedSeq = new Map<string, number>();
  /** Something newer than the cache was applied (a daemon hello, a real list, a subscribe reply): a cache read that finishes late is dropped. */
  let newerThanCache = false;
  let saver: ReturnType<typeof createSaveScheduler> | undefined;

  /** Puts a cached record into the views, infos and titles (the view stays marked as cached until its first subscribe); only where the session has no view yet. */
  function applyCachedView(id: string, cv: CachedView) {
    const conn = app.conn;
    if (!conn.follows.seed(id, cv.view)) return;
    savedSeq.set(id, cv.view.lastSeq);
    if (!conn.infos[id]) conn.infos = { ...conn.infos, [id]: cv.info };
    if (cv.title && !conn.titles[id]) conn.titles = { ...conn.titles, [id]: cv.title };
  }

  /** A follow of a session that has no view reads its cached view first (a background one is not read at page load), so the subscribe resumes from it. */
  async function readCachedView(id: string) {
    const cv = await cacheGate.then(() => cache!.readView(id));
    if (cv) applyCachedView(id, cv);
  }

  /** Draws the cached list and the open tabs' views. */
  function applyHydrated(h: Hydrated) {
    if (h.list) {
      try {
        const reply = JSON.parse(h.list.json) as ListResult;
        if (Array.isArray(reply.sessions) && Array.isArray(reply.projects)) {
          app.conn.applyList(reply, reply.sessions);
          // The first real request asks only for what changed since this version.
          app.conn.setListCursor(reply.sessions, String(h.list.version) || undefined, reply);
        }
      } catch {
        // A malformed record: no cached list.
      }
    }
    for (const [id, cv] of h.views) applyCachedView(id, cv);
  }

  /** Page load: reads the cache (at most 300 ms, shown tabs first); undefined when it holds nothing usable (the page starts as without a cache). */
  async function hydrate(): Promise<Hydrated | undefined> {
    const lay = app.ws.store.get();
    const owners = [lay.active, ...(lay.split?.ids ?? []), ...lay.tabs, hashId()].filter((t): t is string => !!t && t !== NEW_TAB && t !== FOCUS_TAB).map(ownerOf);
    // A read over the cap is "unknown" (cachedMeta stays undefined, the hello reads the stored meta itself); its late result is drawn only while nothing newer is.
    const onLate = (late: Hydrated) => {
      if (newerThanCache || app.conn.follows.hello()) return;
      cachedMeta ??= late.meta;
      flushSync(() => applyHydrated(late));
    };
    const h = await cache!.hydrate({ tokenHash: tokenHash(storedToken() ?? ""), tabIds: [...new Set(owners)], onLate });
    cachedMeta = h.meta;
    return h.meta ? h : undefined;
  }

  /** The stored meta for the daemon check at the hello; at most 1 s (a stuck database counts as nothing stored: no clear, the resync goes on). */
  function readMetaCapped(): Promise<CacheMeta | undefined> {
    return Promise.race([cacheGate.then(() => cache!.readMeta()), new Promise<undefined>((r) => setTimeout(r, 1000))]).catch(() => undefined);
  }

  /**
   * View cache (GH-771): meta of another daemon stored: nothing of the cache applies, the page starts as without a cache. Without a hello (older daemon) nothing is known: keep.
   * An unknown stored meta (the load read timed out or failed) is read now; none stored (a first load) or unreadable: nothing to clear, only the meta is written.
   * Only the resync (list, subscribes, follows) waits for that check: `resume` runs when it is done.
   */
  function onHello(hello: DaemonHello, gen: number, resume: () => void): boolean {
    if (!cache) return false;
    newerThanCache = true;
    const meta = { daemonId: hello.daemonId, tokenHash: tokenHash(storedToken() ?? "") };
    const stored = cachedMeta ? Promise.resolve(cachedMeta) : readMetaCapped();
    void stored.then((m) => {
      if (gen !== app.conn.follows.connection()) return;
      cachedMeta = { schema: 1, ...meta };
      if (m && m.daemonId !== hello.daemonId) {
        cacheGate = cache.clear().then(() => cache.writeMeta(meta));
        savedSeq.clear();
        app.conn.follows.reset();
        app.conn.infos = {};
        app.conn.titles = {};
        // The cached list's version names a list of another daemon: ask for the whole one.
        app.conn.setListCursor(undefined, undefined, app.conn.listFull);
      } else void cacheGate.then(() => cache.writeMeta(meta));
      resume();
    });
    return true;
  }

  // Saves of the view cache: a view 2 s after its last change, the list 1 s after it was applied, everything dirty when the page goes to the background.
  $effect(() => {
    if (!cache) return;
    const openTabsByUsed = () => {
      const stored = loadUsed();
      const used = app.tabs.used;
      const at = (id: string) => Math.max(used[id] ?? 0, stored[id] ?? 0);
      return [...new Set(app.ws.store.get().tabs.filter((t) => t !== NEW_TAB && t !== FOCUS_TAB).map(ownerOf))].sort((a, b) => at(b) - at(a));
    };
    const s = createSaveScheduler({
      saveViews: (ids) => {
        const entries = ids.flatMap((id) => {
          const view = app.conn.follows.views()[id];
          const item = app.conn.list.find((x) => x.id === id);
          const info = app.conn.infos[id] ?? item;
          return view && info ? [{ id, view, info, title: app.conn.titles[id] ?? item?.title ?? "" }] : [];
        });
        if (entries.length) void cacheGate.then(() => cache.saveViews(entries, { openTabsByUsed: openTabsByUsed() }));
      },
      saveList: () => {
        const full = app.conn.listFull;
        if (full) void cacheGate.then(() => cache.saveList(JSON.stringify(full), full.version ?? "", { openTabsByUsed: openTabsByUsed(), listedIds: full.sessions.map((x) => x.id) }));
      },
    });
    saver = s;
    const flush = () => s.flushAll();
    const onHidden = () => document.visibilityState === "hidden" && s.flushAll();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHidden);
      s.dispose();
      saver = undefined;
    };
  });
  // A view whose lastSeq moved is dirty (identity alone is not enough: a settings-only change keeps the seq).
  watch(
    () => app.conn.views,
    () => {
      const s = saver;
      if (!s) return;
      for (const [id, v] of Object.entries(app.conn.views)) {
        if (savedSeq.get(id) === v.lastSeq) continue;
        savedSeq.set(id, v.lastSeq);
        if (v.lastSeq > 0 || v.order.length) s.markView(id);
      }
    },
  );

  return {
    enabled: !!cache,
    hydrate: async () => (cache ? hydrate() : undefined),
    applyHydrated,
    newer: () => void (newerThanCache = true),
    readCached: cache ? readCachedView : undefined,
    onHello,
    // Gone from the daemon: nothing of it stays in the view cache.
    remove: (id) => void (cache && cacheGate.then(() => cache.remove(id))),
    markList: () => saver?.markList(),
    // The cache goes with the token (a wrong or revoked token must not leave a session's text on this device).
    destroy: () => (saver?.dispose(), void cache?.destroy()),
  };
}
