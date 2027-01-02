<script lang="ts">
  import type { Part } from "@claude-ui/protocol";
  import { terminalResult } from "@web/tools.ts";
  import PeerMessage from "./peer-message.svelte";

  /** A `peer_send` call as the sender's row: name and text from its input, what happened from its result. */
  let { call, result }: { call: Extract<Part, { type: "tool_call" }>; result?: Extract<Part, { type: "tool_result" }> } = $props();

  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const input = $derived((call.input ?? {}) as Record<string, unknown>);
  const parsed = $derived(result && !result.isError ? terminalResult(result.output) : undefined);
  const out = $derived(parsed && !Array.isArray(parsed) ? parsed : {});
  const error = $derived.by(() => {
    if (!result?.isError) return undefined;
    const o: unknown = result.output;
    return typeof o === "string" ? o : Array.isArray(o) ? o.map((b) => (typeof b === "string" ? b : ((b as { text?: string } | null)?.text ?? ""))).join("") : JSON.stringify(o);
  });
  const status = $derived(
    typeof out.reply === "string" ? ("reply" as const) : out.timedOut ? ("timeout" as const) : out.delivered === "wake" ? ("woke" as const) : out.delivered === "waiting" ? ("waiting" as const) : undefined,
  );
</script>

<PeerMessage direction="to" name={str(input.to)} sessionId={str(out.sessionId)} text={str(input.text) ?? ""} {status} reply={str(out.reply)} {error} />
