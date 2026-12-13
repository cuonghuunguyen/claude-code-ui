// Replaces useSecond of retry-row.tsx: the current time, re-read each second while `on()`.
export function second(on: () => boolean): { readonly current: number } {
  let now = $state(Date.now());
  $effect(() => {
    if (!on()) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
  return {
    get current() {
      return now;
    },
  };
}
