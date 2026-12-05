<script lang="ts">
  import type { PaletteItem } from "@web/palette-types.ts";
  import type { Messages } from "./palette.types.ts";

  interface Props {
    items: PaletteItem[];
    start?: string;
    files?: { search: (query: string) => Promise<string[]>; open: (path: string) => void };
    /** Content search (`sessions.search`): a query of 2+ chars lists the messages that contain it. */
    messages?: Messages;
    /** Rows fetched once the first query is typed (they are search-only), e.g. the project's MCP servers. */
    more?: () => Promise<PaletteItem[]>;
    onClose: () => void;
  }

  let { items, start, files, messages, more, onClose }: Props = $props();
  void [items, start, files, messages, more, onClose];
</script>

<div data-stub="palette"></div>
