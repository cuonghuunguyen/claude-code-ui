// Replaces useNow (focus-page.tsx). Call during component init.

/** Date.now() refreshed every `ms`: the wait times tick. */
export function now(ms: number): { readonly current: number } {
  let value = $state(Date.now());
  $effect(() => {
    const id = setInterval(() => (value = Date.now()), ms);
    return () => clearInterval(id);
  });
  return {
    get current() {
      return value;
    },
  };
}
