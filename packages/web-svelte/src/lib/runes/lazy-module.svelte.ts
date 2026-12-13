/**
 * A module loaded on first read of `current` (undefined until it is there), shared by every reader: the Svelte side of React `lazy`.
 * Unlike `{#await import()}`, a reader that mounts after the load renders the module at once, with no pending branch in between.
 */
export function lazyModule<M>(load: () => Promise<M>): { readonly current: M | undefined } {
  let mod = $state.raw<M>();
  let started = false;
  return {
    get current() {
      if (!started) {
        started = true;
        load().then(
          (m) => (mod = m),
          () => (started = false),
        );
      }
      return mod;
    },
  };
}
