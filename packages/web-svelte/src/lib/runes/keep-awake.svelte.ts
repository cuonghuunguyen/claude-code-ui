// Replaces useKeepAwakeSetting, useKeepAwake (keep-awake-react.ts). keepAwake() must run during component init.
import { createKeepAwake, loadKeepAwake, saveKeepAwake, subscribeKeepAwake, wakeLockSupported, type KeepAwakeStatus } from "@web/keep-awake.ts";
import { external } from "../external.svelte.ts";

export const keepAwakeSetting = () => external(subscribeKeepAwake, loadKeepAwake);

/** Setting + controller for App: `anyRunning` gates the lock when "only while running" is set. */
export function keepAwake(anyRunning: () => boolean) {
  const setting = keepAwakeSetting();
  const supported = wakeLockSupported();
  let live = $state<{ status: KeepAwakeStatus; error?: string }>({ status: "off" });
  let ctl: ReturnType<typeof createKeepAwake> | undefined;
  $effect(() => {
    if (!supported) return;
    const c: ReturnType<typeof createKeepAwake> = createKeepAwake({ wakeLock: navigator.wakeLock, doc: document, onStatus: (status) => (live = { status, error: c.error() }) });
    ctl = c;
    return () => (c.dispose(), (ctl = undefined));
  });
  $effect(() => {
    const s = setting.current;
    ctl?.update(s.on, !s.onlyRunning || anyRunning());
  });
  return {
    get status(): KeepAwakeStatus {
      return !supported ? "unsupported" : setting.current.on ? live.status : "off";
    },
    get error() {
      return live.error;
    },
    supported,
    get setting() {
      return setting.current;
    },
    toggle: () => saveKeepAwake({ ...setting.current, on: !setting.current.on }),
  };
}
