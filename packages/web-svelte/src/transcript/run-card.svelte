<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ToolStatus } from "@claude-ui/protocol";
  import type { InlineTokens } from "@web/tools.ts";

  interface Props {
    /** Expand-state key; the tool call id. */
    id: string;
    /** Card title: "Inline task", later "Fork". */
    label: string;
    /** One line after the label (truncated). */
    summary: string;
    status: ToolStatus;
    model?: string;
    usage?: InlineTokens;
    /** Run time, last in the meta (`3m 05s`). */
    elapsed?: string;
    turns?: { used: number; max?: number };
    filesChanged?: string[];
    /** Shown in the body below the steps (the result text, notes). */
    result?: Snippet;
    /** The run's child timeline. */
    steps: Snippet;
    stepCount: number;
    /** False: the run has no child parts although it ended (daemon restart): the steps section says so. Default true. */
    stepsKept?: boolean;
    /** Stop button while the run is pending or running; a rejection shows as an alert. */
    onCancel?: () => void | Promise<unknown>;
    /** A step waits for a permission answer: card and steps are held open. */
    awaiting?: boolean;
    /** Started with run_in_background (GH-1075): a Background badge in the header while it runs, and Stop asks first. */
    background?: boolean;
    /** Move to background (GH-1075): the Run in background button while the run is a foreground run; a rejection shows as an alert. */
    onBackground?: () => Promise<unknown>;
    /** Opens the run's subagent view (Open button right of the header, as on a subagent group). */
    onOpen?: () => void;
  }

  let { id, label, summary, status, model, usage, elapsed, turns, filesChanged, result, steps, stepCount, stepsKept, onCancel, awaiting, onOpen, background, onBackground }: Props = $props();
  void [id, label, summary, status, model, usage, elapsed, turns, filesChanged, result, steps, stepCount, stepsKept, onCancel, awaiting, onOpen, background, onBackground];
</script>

<div data-stub="run-card"></div>
