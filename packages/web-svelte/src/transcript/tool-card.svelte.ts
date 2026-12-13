// Replaces useExpanded (tool-card.tsx).
// ponytail: ids of cards the user expanded, kept outside the components so a remount (a Read merging into a context group,
// a tab switch, an item leaving the rendered window) keeps the state; never pruned, only expanded ids land here.
const expanded = new Set<string>();

/** Per-card expand state, collapsed by default (docs/spec.md "Session view UX"); `force` holds the card open. Use `open` and `onOpenChange` on a Tool / Collapsible. */
export function useExpanded(id: () => string, force: () => boolean = () => false): { readonly open: boolean; onOpenChange: (next: boolean) => void } {
  let open = $state(expanded.has(id()));
  return {
    get open() {
      return open || force();
    },
    onOpenChange(next: boolean) {
      if (next) expanded.add(id());
      else expanded.delete(id());
      open = next;
    },
  };
}
