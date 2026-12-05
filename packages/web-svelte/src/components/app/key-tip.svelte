<script lang="ts" module>
  import { shortcutById } from "@web/shortcuts.ts";

  /** The command a click counts for, or undefined: a mouse click (not touch, pen or keyboard) on an enabled [data-command] in the registry. */
  export function clickedCommand(e: MouseEvent, lastPointer: string | undefined): string | undefined {
    if (e.detail === 0) return undefined; // keyboard Enter/Space, el.click()
    const type = "pointerType" in e ? (e as PointerEvent).pointerType : lastPointer; // older Safari sends a MouseEvent: the pointerdown's type
    if (type !== "mouse") return undefined;
    const el = (e.target as Element | null)?.closest?.("[data-command]");
    if (!el || el.closest('[aria-disabled="true"]')) return undefined;
    const id = el.getAttribute("data-command")!;
    return shortcutById(id) ? id : undefined;
  }
</script>

<script lang="ts">
  // Key promoter toast (docs/spec.md "Keyboard shortcuts" › Shortcut tips): after the 2nd, 5th and 10th mouse click on a command button,
  // a toast names its shortcut, or offers to assign one. Never on touch; never takes focus; role=status (polite).
  import { recordClick, setKeyTipsOn } from "@web/key-tips.ts";
  import { shortcutTitle } from "@web/shortcut-titles.ts";
  import { keyText } from "@web/shortcuts.ts";
  import { keyTipsOn } from "@/lib/runes/key-tips.svelte";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import Toast from "./toast.svelte";

  let { hidden, onAssign, onTurnedOff }: { hidden: boolean; onAssign: (id: string) => void; onTurnedOff: () => void } = $props();
  const on = keyTipsOn();
  const specOf = keymap();
  let tip = $state<{ n: number; id: string }>();
  let n = 0;
  $effect(() => {
    if (!on.current) {
      tip = undefined; // switching off removes a shown or waiting tip
      return;
    }
    let last: string | undefined;
    const down = (e: PointerEvent) => void (last = e.pointerType);
    const click = (e: MouseEvent) => {
      const id = clickedCommand(e, last);
      if (id && recordClick(id)) tip = { n: ++n, id };
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("click", click, true);
    return () => (document.removeEventListener("pointerdown", down, true), document.removeEventListener("click", click, true));
  });

  // A modal dialog (any `aria-modal`) is open: the tip would sit over it, out of reach of its focus trap.
  let modal = $state(!!document.querySelector('[aria-modal="true"]'));
  $effect(() => {
    const check = () => (modal = !!document.querySelector('[aria-modal="true"]'));
    check();
    const mo = new MutationObserver(check);
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-modal"] });
    return () => mo.disconnect();
  });

  const shown = $derived(!!tip && !hidden && !modal);
  const s = $derived(tip && shortcutById(tip.id));
  const spec = $derived(tip && specOf(tip.id));
  const text = $derived(!tip || !s ? "" : spec ? `${shortcutTitle(s.id)}: ${keyText(spec)}` : t("keyTip.noShortcut", { title: shortcutTitle(s.id) }));
  // The polite live region is always mounted and gets its text after mount: screen readers announce a change, not a region created with its text.
  let said = $state("");
  $effect(() => {
    void tip?.n;
    said = shown ? text : "";
  });
  const close = () => (tip = undefined);
</script>

<div role="status" aria-live="polite" class="sr-only" data-testid="key-tip-status">{said}</div>
{#if tip && s && shown}
  {#key tip.n}
    {#if spec}
      <Toast message={text} action={{ label: t("keyTip.turnOff"), onClick: () => (setKeyTipsOn(false), onTurnedOff()) }} onClose={close} bigTargets silent />
    {:else}
      <Toast message={text} action={{ label: t("keyTip.assign"), onClick: () => onAssign(tip!.id) }} onClose={close} bigTargets silent />
    {/if}
  {/key}
{/if}
