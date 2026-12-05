import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createKeepAwake, loadKeepAwake, OFF, saveKeepAwake, subscribeKeepAwake, wakeLockSupported, type KeepAwakeSetting, type KeepAwakeStatus } from "./keep-awake.ts";

export const useKeepAwakeSetting = (): KeepAwakeSetting => useSyncExternalStore(subscribeKeepAwake, loadKeepAwake, () => OFF);

/** Setting + controller for App: `anyRunning` gates the lock when "only while running" is set. */
export function useKeepAwake(anyRunning: boolean) {
  const setting = useKeepAwakeSetting();
  const supported = wakeLockSupported();
  const [live, setLive] = useState<{ status: KeepAwakeStatus; error?: string }>({ status: "off" });
  const ctl = useRef<ReturnType<typeof createKeepAwake>>(undefined);
  useEffect(() => {
    if (!supported) return;
    const c = createKeepAwake({ wakeLock: navigator.wakeLock, doc: document, onStatus: (status) => setLive({ status, error: c.error() }) });
    ctl.current = c;
    return () => (c.dispose(), (ctl.current = undefined));
  }, [supported]);
  useEffect(() => ctl.current?.update(setting.on, !setting.onlyRunning || anyRunning), [setting.on, setting.onlyRunning, anyRunning, supported]);
  const status: KeepAwakeStatus = !supported ? "unsupported" : setting.on ? live.status : "off";
  return { status, error: live.error, supported, setting, toggle: () => saveKeepAwake({ ...setting, on: !setting.on }) };
}
