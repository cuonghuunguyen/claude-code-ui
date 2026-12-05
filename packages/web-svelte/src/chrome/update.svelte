<script lang="ts">
  import type { Request } from "@web/client.ts";
  import type { UpdateInfo } from "./update.types.ts";

  interface Props {
    update: UpdateInfo;
    request: (m: Request) => Promise<unknown>;
  }

  let { update, request }: Props = $props();
  void [update, request];
</script>

<div data-stub="update"></div>
