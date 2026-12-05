<script lang="ts">
  import type { GuideHost } from "@web/guide.ts";

  interface Props {
    /** The steps of this run, fixed when it started: "Step i of N" counts them. */
    ids: string[];
    /** Step to open on (a reload resumes there). */
    start?: string;
    host: GuideHost;
    /** Below md (768px) the sidebar is a closed drawer and steps use their narrow variant. Default: follows the window. */
    narrow?: boolean;
    onStep?: (id: string) => void;
    /** "done": Next on the last step, Done, or the end card's action. "skipped": Skip tour, Esc, Close. */
    onEnd: (outcome: "done" | "skipped") => void;
    /** Where the focus goes at the end instead of where it was (Settings closed first). */
    returnFocus?: () => HTMLElement | null | undefined;
    /** Tests: jsdom has no layout. */
    visible?: (el: Element) => boolean;
  }

  let { ids, start, host, narrow, onStep, onEnd, returnFocus, visible }: Props = $props();
  void [ids, start, host, narrow, onStep, onEnd, returnFocus, visible];
</script>

<div data-stub="guide-tour"></div>
