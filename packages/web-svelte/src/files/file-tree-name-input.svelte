<script lang="ts">
  import { untrack } from "svelte";
  import { isImeKey } from "@web/ime.ts";
  import { opErrorText } from "@web/file-tree-menu.ts";
  import { nameProblemText } from "./file-tree-text.ts";

  /** The inline name field of a new file or folder and of a rename (Enter and blur commit, Escape cancels; blur with an invalid name cancels). */
  type Props = {
    initial: string;
    label: string;
    select: [number, number];
    windows: boolean;
    /** The name is already used in this folder. */
    taken: (name: string) => boolean;
    /** The daemon's refusal of the last commit. */
    error?: string;
    busy: boolean;
    describedBy: string;
    /** Resolves true when the field is done (it unmounts). */
    onCommit: (name: string) => Promise<boolean>;
    onCancel: () => void;
    /** The message to show under the field. */
    onMessage: (m: string | undefined) => void;
    onType: () => void;
  };
  let { initial, label, select, windows, taken, error, busy, describedBy, onCommit, onCancel, onMessage, onType }: Props = $props();

  let value = $state(untrack(() => initial));
  let finished = false;
  const name = $derived(value.trim());
  const problem = $derived(name === initial ? undefined : (nameProblemText(name, windows) ?? (taken(name) ? opErrorText("exists", "", name) : undefined)));
  const message = $derived(problem ?? error);
  $effect(() => onMessage(message));
  $effect(() => () => onMessage(undefined));
  const start = (el: HTMLInputElement) => {
    el.focus();
    el.setSelectionRange(...untrack(() => select));
  };

  async function submit(blur: boolean) {
    if (finished || busy) return;
    if (name === "" || name === initial || (blur && problem)) {
      finished = true;
      return onCancel();
    }
    if (problem) return;
    finished = true;
    if (!(await onCommit(name))) finished = false;
  }
</script>

<input
  {@attach start}
  bind:value
  readonly={busy}
  aria-busy={busy || undefined}
  aria-label={label}
  aria-invalid={message ? true : undefined}
  aria-describedby={message ? describedBy : undefined}
  spellcheck={false}
  autocomplete="off"
  class="h-6 min-w-0 flex-1 rounded-sm bg-background px-1 text-base text-foreground outline-none ring-2 ring-ring max-md:h-9 md:text-xs"
  data-testid="tree-name-input"
  oninput={() => onType()}
  onkeydown={(e) => {
    // The tree's navigation and type-ahead, and the panel's Escape, must not see these keys.
    e.stopPropagation();
    if (isImeKey(e)) return;
    if (e.key === "Enter") (e.preventDefault(), void submit(false));
    if (e.key === "Escape") {
      e.preventDefault();
      finished = true;
      onCancel();
    }
  }}
  onblur={() => void submit(true)}
  onclick={(e) => e.stopPropagation()}
  ondblclick={(e) => e.stopPropagation()}
  oncontextmenu={(e) => e.stopPropagation()}
  ontouchstart={(e) => e.stopPropagation()}
/>
