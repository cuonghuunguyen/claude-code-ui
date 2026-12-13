<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { ITEM, POPUP } from "@web/session-action.ts";
  import { Menu, MenuContent, MenuItem, MenuLinkItem } from "@/components/ui/menu";
  import { ArtifactTabContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { keyboardOpen } from "@/lib/runes/menu-keyboard.svelte";

  /**
   * GH-512: a claude.ai artifact link. A plain click opens a menu (Preview when `onPreview`, Open in tab, Open on claude.ai); Ctrl/Cmd/Shift/Alt
   * and middle click keep the native new tab. Without ArtifactTabContext or `partId` it is a plain link.
   */
  interface Props {
    url: string;
    partId?: string;
    onPreview?: () => void;
    class?: string;
  }
  let { url, partId, onPreview, class: className }: Props = $props();

  const toTab = ArtifactTabContext.get();
  let open = $state(false);
  let anchor = $state<HTMLAnchorElement | null>(null);
  const kb = keyboardOpen();
  const menu = $derived(!!toTab && !!partId);
  const item = cn(ITEM, "pointer-coarse:min-h-11");

  function click(e: MouseEvent) {
    if (!menu || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    // Enter on a focused link is a click with detail 0: the menu then takes the focus.
    kb.onOpenChange(true, e);
    open = true;
  }
</script>

<a
  bind:this={anchor}
  href={url}
  target="_blank"
  rel="noopener noreferrer"
  title={t("session.toolCard.opensNewTab", { url })}
  class={className}
  aria-haspopup={menu ? "menu" : undefined}
  aria-expanded={menu ? open : undefined}
  onclick={click}
>
  {url}
</a>
{#if menu}
  <Menu bind:open onOpenChangeComplete={kb.onOpenChangeComplete}>
    <MenuContent {anchor} sideOffset={4} positionerClass="z-50" class={POPUP} finalFocus={anchor} bind:ref={kb.popup}>
      {#if onPreview}
        <MenuItem class={item} onclick={onPreview} data-testid="artifact-link-preview">
          {t("files.artifact.preview")}
        </MenuItem>
      {/if}
      <MenuItem class={item} onclick={() => toTab?.(partId!)} data-testid="artifact-link-tab">
        {t("files.openInTab")}
      </MenuItem>
      <MenuLinkItem class={item} href={url} target="_blank" rel="noopener noreferrer" data-testid="artifact-link-claude">
        {t("files.artifact.openOnClaude")}
      </MenuLinkItem>
    </MenuContent>
  </Menu>
{/if}
