// Replaces useMenuGate (selection-menu.tsx). Call during component init.
/**
 * `shown` turns true `ms` after `key` last changed while `active` (a drag does not flash the menu); `dismiss` hides it until the key changes again; `show` brings it back at once.
 * `key` and `active` are getters. Usage: `const gate = menuGate(() => String(seq), () => !!sel); gate.shown; gate.dismiss(); gate.show();`
 */
export function menuGate(key: () => string, active: () => boolean, ms = 150) {
  let shown = $state(false);
  $effect(() => {
    key();
    const on = active();
    shown = false;
    if (!on) return;
    const id = setTimeout(() => (shown = true), ms);
    return () => clearTimeout(id);
  });
  return {
    get shown() {
      return shown && active();
    },
    dismiss: () => void (shown = false),
    show: () => void (shown = true),
  };
}
