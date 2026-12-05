// Replaces useAddonLog (addons-react.ts); the contexts of that file are not runes.
import { applyLogOps, LOG_KEY, loadAddonLog, readAddonLog, saveAddonLog, type AddonLog, type LogOp } from "@web/addons.ts";

/** The addon log of this browser, shared by its tabs: a tab keeps its unsaved changes and applies them on top of the stored log when it saves
 * (at most every 300 ms, on pagehide and on destroy) and when another tab saved, so no tab overwrites another's lines or clears.
 * Storage blocked or full: from then on the log of this page lives in memory only. */
export function addonLog(): { readonly log: AddonLog; change: (op: LogOp) => void } {
  let log = $state.raw(loadAddonLog());
  let pending: LogOp[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let memoryOnly = false;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!pending.length) return;
    const stored = memoryOnly ? undefined : readAddonLog();
    const next = stored && applyLogOps(stored, pending);
    // The shown log already has every pending change: on a storage failure it stays as it is.
    pending = [];
    if (!next || !saveAddonLog(next)) return void (memoryOnly = true);
    log = next;
  };
  const change = (op: LogOp) => {
    pending.push(op);
    log = applyLogOps(log, [op]);
    timer ??= setTimeout(flush, 300);
  };
  $effect(() => {
    // key null: another tab cleared the whole storage.
    const onStorage = (e: StorageEvent) => {
      if (memoryOnly || (e.key !== LOG_KEY && e.key !== null)) return;
      const stored = readAddonLog();
      if (stored) log = applyLogOps(stored, pending);
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  });
  return {
    get log() {
      return log;
    },
    change,
  };
}
