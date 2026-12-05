<script lang="ts">
  // The menu section of one tag: header (icon and name), then Remove Tag… (red). `Sep` is the caller's separator, rendered after the section.
  // `Item` / `Sep`: the menu's item and separator components (Menu or ContextMenu); Item gets `class`, `disabled`, `onclick`, `data-testid` and children.
  import type { Component } from "svelte";
  import TagIcon from "@lucide/svelte/icons/tag";
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";

  // biome-ignore lint/suspicious/noExplicitAny: the caller's menu components.
  type Props = { name: string; busy: boolean; onRemove: () => void; Item: Component<any>; Sep: Component<any> };
  let { name, busy, onRemove, Item, Sep }: Props = $props();
</script>

<div role="group" aria-label={name}>
  <div class="flex items-center gap-1 px-2 pt-1 font-medium text-muted-foreground text-xs" data-testid="tag-menu-head">
    <TagIcon class="size-3 shrink-0" aria-hidden="true" />
    <span class="truncate">{name}</span>
  </div>
  <Item class={cn("text-destructive max-md:min-h-11")} disabled={busy} onclick={onRemove} data-testid="tag-remove">
    {t("sidebar.git.tagRemove")}
  </Item>
</div>
<Sep />
