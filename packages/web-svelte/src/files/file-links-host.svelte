<script lang="ts">
  import { CwdContext, FileBaseContext, FileLinkContext } from "@/lib/context";
  import MessageResponse from "@/markdown/message-response.svelte";
  import { FILE_LINK_PROPS } from "./file-links.ts";

  let { text, open, base, cwd = "/w" }: { text: string; open?: (path: string, line?: number) => void; base?: { base: string; root: string }; cwd?: string } = $props();
  CwdContext.set({ current: cwd });
  if (open) FileLinkContext.set(open);
  if (base) FileBaseContext.set(base);
</script>

<MessageResponse mode="static" children={text} {...FILE_LINK_PROPS} />
