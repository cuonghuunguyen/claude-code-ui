// `/export` and `/copy` (GH-1310): the transcript as Markdown. Thinking, notices and tool results are left out.
import { PEER_LINK, peerMessageOf } from "@claude-ui/protocol";
import type { TimelineItem } from "./store.ts";
import { toolSummary } from "./tools.ts";

const line = (tool: string, input: unknown) => {
  const s = toolSummary(input).trim();
  return s ? `- ${tool}: ${s}` : `- ${tool}`;
};

/** `# <title>`, then each prompt under `## You`, each reply under `## Assistant` (a turn's consecutive texts share one heading), one line per tool call, a divider for a compaction. */
export function transcriptMarkdown(title: string, items: TimelineItem[]): string {
  const out: string[] = [`# ${title.trim() || "Session"}`];
  let reply = false;
  for (const it of items) {
    if (it.kind === "context") {
      out.push(it.calls.map((c) => line(c.tool, c.input)).join("\n"));
      continue;
    }
    const p = it.part;
    if (p.type === "user_text") {
      reply = false;
      const peer = peerMessageOf(p.text);
      if (peer) out.push(`## Message from worker ${peer.name}\n\n${peer.text}`);
      else if (p.text.startsWith(PEER_LINK)) out.push(`## Peer link\n\n${p.text.slice(PEER_LINK.length).trim()}`);
      else out.push(`## You\n\n${[p.text, ...p.images.map(() => "[image]")].filter(Boolean).join("\n\n")}`);
    } else if (p.type === "assistant_text") {
      out.push(reply ? p.text : `## Assistant\n\n${p.text}`);
      reply = true;
    } else if (p.type === "tool_call") out.push(line(p.tool, p.input));
    else if (p.type === "compaction") {
      reply = false;
      out.push("---\n*Conversation compacted*");
    }
  }
  // Consecutive tool lines form one list.
  return `${out.reduce((s, block, i) => (i === 0 ? block : `${s}${block.startsWith("- ") && out[i - 1]!.startsWith("- ") ? "\n" : "\n\n"}${block}`), "")}\n`;
}

/** `<title slug>-<first 8 of the id>.md`; `session` when the title has no letters or digits. */
export function exportFileName(title: string, id: string): string {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return `${slug || "session"}-${id.slice(0, 8)}.md`;
}
