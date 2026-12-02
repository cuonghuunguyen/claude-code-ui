// Equality helpers for `useStableValue` (lib/utils.ts): a map or set rebuilt on every render keeps its identity while its contents stay the same.

/** Same keys and `Object.is` values. */
export function sameRecord<V>(a: Record<string, V>, b: Record<string, V>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && Object.is(a[k], b[k]));
}

/** Same members. */
export function sameSet<V>(a: ReadonlySet<V>, b: ReadonlySet<V>): boolean {
  return a.size === b.size && [...a].every((v) => b.has(v));
}

/** Same items in the same order. */
export function sameList<V>(a: readonly V[], b: readonly V[]): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}
