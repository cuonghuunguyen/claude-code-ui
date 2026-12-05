// React side of addons.ts: the addon log hook and the contexts the web app provides. The pure logic stays in addons.ts.
import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { applyLogOps, EMPTY_ADDONS, LOG_KEY, loadAddonLog, readAddonLog, saveAddonLog, type AddonApi, type AddonCommandRun, type AddonLog, type AddonsState, type LogOp } from "./addons.ts";

/** The addon log of this browser, shared by its tabs: a tab keeps its unsaved changes and applies them on top of the stored log when it saves
 * (at most every 300 ms, on pagehide and on unmount) and when another tab saved, so no tab overwrites another's lines or clears.
 * Storage blocked or full: from then on the log of this page lives in memory only (it shows every line, no other tab's).
 * shortcut: memory-only lasts until a reload even if the quota frees up; retry the save when that matters.
 * shortcut: changes of two tabs within one 300 ms window merge in save order, not time order (a clear in one tab does not remove a line
 * another tab logged just before it but saves after it; a `keep` list does not know an addon installed in that window). Upgrade with per-op times if it matters. */
export function useAddonLog(): readonly [AddonLog, (op: LogOp) => void] {
  const [log, setLog] = useState(() => loadAddonLog());
  const pending = useRef<LogOp[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const memoryOnly = useRef(false);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (!pending.current.length) return;
    const stored = memoryOnly.current ? undefined : readAddonLog();
    const next = stored && applyLogOps(stored, pending.current);
    // The shown log already has every pending change: on a storage failure it stays as it is.
    pending.current = [];
    if (!next || !saveAddonLog(next)) return void (memoryOnly.current = true);
    setLog(next);
  }, []);
  const change = useCallback(
    (op: LogOp) => {
      pending.current.push(op);
      setLog((l) => applyLogOps(l, [op]));
      timer.current ??= setTimeout(flush, 300);
    },
    [flush],
  );
  useEffect(() => {
    // key null: another tab cleared the whole storage.
    const onStorage = (e: StorageEvent) => {
      if (memoryOnly.current || (e.key !== LOG_KEY && e.key !== null)) return;
      const stored = readAddonLog();
      if (stored) setLog(applyLogOps(stored, pending.current));
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);
  return [log, change] as const;
}

export const AddonsContext = createContext<AddonsState>(EMPTY_ADDONS);
export const AddonApiContext = createContext<AddonApi>({ insert() {}, status() {}, toast() {}, refused() {}, log() {} });
/** Status texts by session, then addon (the status bar shows them). */
export const AddonStatusContext = createContext<Record<string, Record<string, string>>>({});

/** Runs an addon command for a session (App provides it). */
export const AddonCommandContext = createContext<(sessionId: string, c: AddonCommandRun) => void>(() => {});
