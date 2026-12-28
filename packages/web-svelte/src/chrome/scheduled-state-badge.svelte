<script lang="ts">
  // The state of a Scheduled task: an icon and a word, never a colour alone.
  import Check from "@lucide/svelte/icons/check";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import Pause from "@lucide/svelte/icons/pause";
  import type { TaskStateName } from "@web/schedule-form.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  let { state }: { state: TaskStateName } = $props();
  const LOOK = {
    needs_you: { Icon: CircleAlert, tone: "text-warning" },
    running: { Icon: LoaderCircle, tone: "text-info" },
    done: { Icon: Check, tone: "text-muted-foreground" },
    paused: { Icon: Pause, tone: "text-muted-foreground" },
    active: { Icon: CircleCheck, tone: "text-success" },
  } as const;
  const look = $derived(LOOK[state]);
</script>

<span class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-1.5 text-xs leading-5 {look.tone}" data-testid="scheduled-state">
  <look.Icon class="size-3 {state === 'running' ? 'animate-spin motion-reduce:animate-none' : ''}" aria-hidden="true" />
  {t(`schedule.state.${state}`)}
</span>
