// Replaces useMediaSrc (media-react.ts). The loader comes from the MediaContext of the caller.
import { loadMedia, type MediaLoader, type MediaState } from "@web/media.ts";

/**
 * `src`: `inline` as is when the payload is inline; for an omitted one the loaded data URL (undefined while loading, on error or without a loader).
 * `failed`: the load was rejected; `retry` requests it again.
 */
export function mediaSrc(loader: () => MediaLoader | undefined, partId: () => string, index: () => number, omitted: () => boolean, inline?: () => string | undefined): { readonly src: string | undefined; readonly failed: boolean; retry: () => void } {
  let loaded = $state<string>();
  let failed = $state(false);
  let attempt = $state(0);
  $effect(() => {
    const l = loader();
    const id = partId();
    const i = index();
    void attempt;
    if (!omitted() || !l) return;
    let live = true;
    failed = false;
    loadMedia(l, id, i).then(
      (url) => live && (loaded = url),
      () => live && (failed = true),
    );
    return () => {
      live = false;
    };
  });
  return {
    get src() {
      return omitted() ? loaded : inline?.();
    },
    get failed() {
      return omitted() && failed;
    },
    retry: () => void attempt++,
  };
}
export type { MediaState };
