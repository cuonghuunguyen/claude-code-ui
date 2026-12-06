// Replaces useKeyboardOpen (menu-keyboard-react.ts). Menus opened from the keyboard (Enter, Space, Shift+F10) put the focus on the first item.
// Wire: `{...kb.trigger}` on the opener, `onOpenChange={kb.onOpenChange}` / `onOpenChangeComplete={kb.onOpenChangeComplete}` on the menu root, `bind:this={kb.popup}` on the popup.
export function keyboardOpen() {
  let kb = false;
  let popup = $state.raw<HTMLElement | null>(null);
  // Shift+F10 / the Menu key: browsers differ in the contextmenu event they send after it (button, coordinates), so the key itself is the sign.
  let hint = false;
  return {
    get popup() {
      return popup;
    },
    set popup(el: HTMLElement | null) {
      popup = el;
    },
    trigger: {
      onkeydown: (e: { key: string; shiftKey: boolean }) => void (hint = e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)),
      onpointerdown: () => void (hint = false),
    },
    onOpenChange: (open: boolean, event: Event) => {
      const e = event as MouseEvent;
      kb = open && (hint || e.type === "keydown" || (e.type === "click" && e.detail === 0) || (e.type === "contextmenu" && e.button === 0));
    },
    onOpenChangeComplete: (open: boolean) => {
      const first = () => popup?.querySelector<HTMLElement>('[role="menuitem"]');
      if (open && kb) {
        first()?.focus();
        // The focus manager may put the focus on the popup after this; take it back once.
        requestAnimationFrame(() => document.activeElement !== first() && popup?.contains(document.activeElement) !== false && first()?.focus());
      }
      kb = false;
      hint = false;
    },
  };
}
