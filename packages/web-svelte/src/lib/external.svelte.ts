import { createSubscriber } from "svelte/reactivity";

/**
 * Svelte counterpart of React's `useSyncExternalStore`: `external(subscribe, getSnapshot).current` is reactive.
 * The store subscription starts with the first reactive reader (effect, `$derived`, template) and stops when the last one is gone.
 * A notification re-runs readers only when the snapshot changed (`Object.is`, as React does), so equal snapshots cause no re-render.
 */
export function external<T>(subscribe: (onChange: () => void) => () => void, getSnapshot: () => T): { readonly current: T } {
  let last: T | undefined;
  let seen = false;
  const track = createSubscriber((update) =>
    subscribe(() => {
      const next = getSnapshot();
      if (seen && Object.is(next, last)) return;
      update();
    }),
  );
  return {
    get current(): T {
      track();
      const next = getSnapshot();
      last = next;
      seen = true;
      return next;
    },
  };
}
