import type { WorkerPoolManager } from "@pierre/diffs/worker";
import type { DiffsThemeNames, ThemesType } from "@pierre/diffs";

/**
 * The highlighter worker pool of the virtualized diff (a loaded large diff, see diffs-pierre-virtual-diff.svelte). Without it the
 * library highlights the whole diff on the main thread; with it the main thread draws a plain window and the workers colour it.
 * Created on first use, never at app start; undefined where there is no Worker (tests) or the pool cannot start.
 */
let pool: Promise<WorkerPoolManager | undefined> | undefined;

export function diffWorkerPool(theme: DiffsThemeNames | ThemesType): Promise<WorkerPoolManager | undefined> {
  if (typeof Worker === "undefined") return Promise.resolve(undefined);
  return (pool ??= (async () => {
    try {
      const [{ WorkerPoolManager }, url] = await Promise.all([import("@pierre/diffs/worker"), import("@pierre/diffs/worker/worker.js?worker&url").then((m) => m.default)]);
      const p = new WorkerPoolManager({ workerFactory: () => new Worker(url, { type: "module" }), poolSize: 2 }, { theme, lineDiffType: "word-alt" });
      await p.initialize();
      if (p.isWorkingPool()) return p;
      p.terminate();
      return undefined;
    } catch {
      pool = undefined;
      return undefined;
    }
  })());
}
