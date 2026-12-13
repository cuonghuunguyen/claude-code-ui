// Replaces useArtifactUrl, usePreviewUrl, usePreviewOpen (artifact-preview.tsx). Call during component init.
import { untrack } from "svelte";
import { ArtifactConnectedContext, ArtifactOpenedContext, ArtifactPreviewContext } from "@/lib/context";
import { t } from "@/lib/runes/i18n.svelte";
import type { PreviewLoader, PreviewState } from "./artifact-preview.types.ts";

/** The preview URL of one view of a part (GH-400): requested on mount, after a reconnect (down then up, when it has a URL or its request was cut) and on `reload`. Each view owns its URL. */
export function artifactUrl(partId: () => string): { readonly state: PreviewState; reload: () => void } {
  const load = ArtifactPreviewContext.get() as PreviewLoader | undefined;
  return previewUrl(partId, () => load);
}

/** The same for any loader (GH-1020): `partId` is what the view shows (a part id, a file), a new one requests again. */
export function previewUrl(partId: () => string, load: () => PreviewLoader | undefined): { readonly state: PreviewState; reload: () => void } {
  const connected = ArtifactConnectedContext.get();
  let state = $state.raw<PreviewState>("idle");
  let run = 0;
  let frame = 0; // key of the iframe: every answer remounts it, so Reload reloads even when the URL is the same
  const request = () => {
    const fn = load();
    if (!fn) return;
    const mine = ++run;
    state = "loading";
    fn(partId()).then(
      (r) => mine === run && (state = { url: r.url, n: ++frame, unavailable: r.unavailable ?? [], title: r.title, outside: r.outside === true }),
      (e: { code?: string; message?: string }) => mine === run && (state = { error: t("files.artifact.unavailable", { reason: e?.code === "not_found" ? t("files.artifact.gone") : (e?.message ?? t("files.artifact.unknownError")) }), retry: e?.message === "disconnected" }),
    );
  };
  $effect(() => {
    void partId();
    untrack(request);
    return () => void run++;
  });
  let was = untrack(() => connected.current);
  $effect(() => {
    const up = connected.current;
    untrack(() => {
      const s = state;
      if (up && !was && typeof s === "object" && ("url" in s || s.retry)) request();
      was = up;
    });
  });
  return {
    get state() {
      return state;
    },
    reload: request,
  };
}

/** The card's open state, shared with `opened` (see ArtifactOpenedContext). */
export function previewOpen(partId: () => string): { readonly open: boolean; set: (o: boolean) => void } {
  const opened = ArtifactOpenedContext.get() ?? new Set<string>(); // without a provider (a bare card): this card only
  let open = $state(untrack(() => opened.has(partId())));
  return {
    get open() {
      return open;
    },
    set: (o) => {
      o ? opened.add(partId()) : opened.delete(partId());
      open = o;
    },
  };
}
