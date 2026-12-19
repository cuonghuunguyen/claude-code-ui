// @module-tag user-visible
import { expect, it } from "vitest";
import type { Part } from "@claude-ui/protocol";
import { exportFileName, transcriptMarkdown } from "./transcript-export.ts";
import type { TimelineItem } from "./store.ts";

const part = (p: Part): TimelineItem => ({ kind: "part", part: p });
const call = (id: string, tool: string, input: object) => ({ type: "tool_call", id, toolUseId: id, tool, input, status: "done" }) as Part;

it("the Markdown has the title, each prompt and reply in order, one line per tool call and no thinking", () => {
  const md = transcriptMarkdown("Fix login", [
    part({ type: "user_text", id: "u1", text: "say hi", images: ["x"] }),
    part({ type: "thinking", id: "t1", text: "secret plan", streaming: false } as Part),
    part({ type: "assistant_text", id: "a1", text: "hi", streaming: false }),
    part(call("c1", "Bash", { command: "ls -la\nsecond line" })),
    { kind: "context", id: "g", calls: [call("c2", "Read", { file_path: "src/a.ts" }) as never, call("c3", "Grep", { pattern: "foo" }) as never] },
    part({ type: "assistant_text", id: "a2", text: "done", streaming: false }),
    part({ type: "compaction", id: "k", summary: "s" } as Part),
    part({ type: "user_text", id: "u2", text: "again", images: [] }),
  ]);
  expect(md).toBe(
    "# Fix login\n\n## You\n\nsay hi\n\n[image]\n\n## Assistant\n\nhi\n\n- Bash: ls -la\n- Read: src/a.ts\n- Grep: foo\n\ndone\n\n---\n*Conversation compacted*\n\n## You\n\nagain\n",
  );
  expect(md).not.toContain("secret plan");
});

it("the file name is a slug of the title plus the start of the id; an empty title gives session", () => {
  expect(exportFileName("Fix the Login bug!", "ses_1234567890")).toBe("fix-the-login-bug-ses_1234.md");
  expect(exportFileName("", "abcdefghij")).toBe("session-abcdefgh.md");
  expect(exportFileName("日本語", "abcdefghij")).toBe("session-abcdefgh.md");
});
