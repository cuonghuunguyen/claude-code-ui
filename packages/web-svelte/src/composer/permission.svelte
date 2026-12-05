<script lang="ts">
  import type { Snippet } from "svelte";
  import type { PermissionRequest } from "@web/store.ts";
  import type { PermissionAnswer } from "./permission.types.ts";

  interface Props {
    part: PermissionRequest;
    onRespond: (a: PermissionAnswer) => void;
    mode?: Snippet;
    /** Stops the turn (Esc). The panel replaces the prompt box, so without it a phone could not (GH-165). */
    onStop?: () => void;
    /** The Focus page (GH-159): a "high" request shows "High tier · always asks" and offers no Always allow; "low" words the rule line as what Always allow saves. Absent: the session's own panel. */
    tier?: "low" | "high";
  }

  let { part, onRespond, mode, onStop, tier }: Props = $props();
  void [part, onRespond, mode, onStop, tier];
</script>

<div data-stub="permission"></div>
