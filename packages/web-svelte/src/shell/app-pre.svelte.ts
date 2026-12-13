// `$effect.pre` that waits for every slice: a pre effect runs when it is created, but it reads sibling slices that `createApp` builds later (the React render-phase writes read all state).
let queue: (() => void)[] | undefined;

/** Between `beginSlices()` and `endSlices()` a `pre` effect is queued (in creation order); outside, it is created at once. */
export const beginSlices = () => void (queue = []);
export function endSlices() {
  const q = queue ?? [];
  queue = undefined;
  for (const f of q) f();
}
function create(fn: () => void | (() => void)) {
  $effect.pre(fn);
}
export function pre(fn: () => void | (() => void)) {
  if (queue) queue.push(() => create(fn));
  else create(fn);
}
