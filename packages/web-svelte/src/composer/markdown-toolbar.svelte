<script lang="ts" module>
  import BoldIcon from "@lucide/svelte/icons/bold";
  import CodeIcon from "@lucide/svelte/icons/code";
  import ItalicIcon from "@lucide/svelte/icons/italic";
  import LinkIcon from "@lucide/svelte/icons/link";
  import ListIcon from "@lucide/svelte/icons/list";
  import SquareCodeIcon from "@lucide/svelte/icons/square-code";
  import type { Component } from "svelte";
  import { FORMAT_KEYS, type MarkdownFormat } from "@web/markdown-format.ts";
  import type { Key } from "@web/i18n.ts";

  const BUTTONS: { format: MarkdownFormat; name: Key; icon: Component<{ class?: string }>; key?: keyof typeof FORMAT_KEYS }[] = [
    { format: "bold", name: "session.markdownToolbar.bold", icon: BoldIcon, key: "bold" },
    { format: "italic", name: "session.markdownToolbar.italic", icon: ItalicIcon, key: "italic" },
    { format: "code", name: "session.markdownToolbar.code", icon: CodeIcon, key: "code" },
    { format: "codeBlock", name: "session.markdownToolbar.codeBlock", icon: SquareCodeIcon },
    { format: "link", name: "session.markdownToolbar.link", icon: LinkIcon },
    { format: "bulletList", name: "session.markdownToolbar.bulletList", icon: ListIcon },
  ];
</script>

<script lang="ts">
  import { applyFormat } from "@web/markdown-apply.ts";
  import { IS_MAC, keyLabels } from "@web/shortcuts.ts";
  import { GHOST } from "@web/toolbar-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Formatting row at the top of the prompt box: plain-text markdown edits, no WYSIWYG. One Tab stop, arrows move (WAI-ARIA toolbar). `input`: the prompt textarea. */
  interface Props {
    input: HTMLTextAreaElement | null /* bindable: ref -> $bindable element */;
    disabled?: boolean;
  }

  let { input = $bindable(), disabled }: Props = $props();
  let active = $state(0);
  const refs: (HTMLButtonElement | null)[] = [];

  function move(e: KeyboardEvent) {
    const n = BUTTONS.length;
    const next = { ArrowRight: (active + 1) % n, ArrowLeft: (active + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    active = next;
    refs[next]?.focus();
  }
</script>

<!-- The buttons hold the focus (roving tabindex); same DOM as the React toolbar, no tabindex on the row. -->
<!-- svelte-ignore a11y_interactive_supports_focus -->
<div role="toolbar" aria-label={t("session.markdownToolbar.label")} data-testid="markdown-toolbar" data-part="markdown-toolbar" class="flex items-center gap-1 px-2 pt-2 pointer-coarse:gap-2" onkeydown={move}>
  {#each BUTTONS as b, i (b.format)}
    {@const spec = b.key && FORMAT_KEYS[b.key]}
    {@const letter = spec ? keyLabels(spec)[1]! : ""}
    {@const Icon = b.icon}
    <button
      bind:this={refs[i]}
      type="button"
      aria-label={t(b.name)}
      title={spec ? `${t(b.name)} (${IS_MAC ? `⌘${letter}` : `Ctrl+${letter}`})` : t(b.name)}
      aria-keyshortcuts={spec ? `${IS_MAC ? "Meta" : "Control"}+${letter}` : undefined}
      data-testid={`format-${b.format}`}
      {disabled}
      tabindex={i === active ? 0 : -1}
      class="{GHOST} flex w-7 shrink-0 items-center justify-center px-0! max-md:h-11! max-md:w-11 pointer-coarse:w-11"
      onmousedown={(e) => e.preventDefault()}
      onfocus={() => (active = i)}
      onclick={() => input && applyFormat(input, b.format)}
    >
      <Icon class="size-4" />
    </button>
  {/each}
</div>
