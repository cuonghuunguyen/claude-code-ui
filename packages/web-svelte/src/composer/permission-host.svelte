<script lang="ts">
  // Test host: provides the contexts the permission panel reads.
  import type { Engine } from "@claude-ui/protocol";
  import type { PermissionRequest } from "@web/store.ts";
  import type { OpenViewer } from "@web/viewer.ts";
  import { constant, PlanTabContext, SessionEngineContext, ViewerContext } from "@/lib/context";
  import Permission from "./permission.svelte";
  import type { PermissionAnswer } from "./permission.types.ts";

  let { part, onRespond = () => {}, viewer, planTab, engine, tier }: { part: PermissionRequest; onRespond?: (a: PermissionAnswer) => void; viewer?: OpenViewer; planTab?: () => void; engine?: Engine; tier?: "low" | "high" } = $props();
  if (viewer) ViewerContext.set(viewer);
  if (planTab) PlanTabContext.set(planTab);
  if (engine) SessionEngineContext.set(constant(engine));
</script>

<Permission {part} {onRespond} {tier} />
