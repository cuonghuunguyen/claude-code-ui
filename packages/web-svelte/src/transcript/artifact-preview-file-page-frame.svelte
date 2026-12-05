<script lang="ts">
  import type { connect } from "@web/client.ts";

  interface Props {
    path: string;
    cwd: string;
    client: Pick<ReturnType<typeof connect>, "request">;
    title: string;
    dirty?: boolean;
  }

  let { path, cwd, client, title, dirty }: Props = $props();
  void [path, cwd, client, title, dirty];
</script>

<div data-stub="artifact-preview-file-page-frame"></div>
