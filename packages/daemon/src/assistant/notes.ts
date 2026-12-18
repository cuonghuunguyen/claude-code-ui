// The Assistant's notes (docs/spec.md "Assistant"): one file per Assistant session, `<assistantDir>/notes/<sessionId>.md`, that the
// agent rewrites with notes_write and that is added to its context at every prompt (UserPromptSubmit hook).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ToolError } from "../daemon-mcp.ts";
import type { AssistantTool } from "./tools.ts";

export const NOTES_MAX = 8000;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

export function notesPath(dir: string, id: string): string {
  if (!ID.test(id)) throw new ToolError("bad session id");
  return join(dir, "notes", `${id}.md`);
}

/** The notes of session `id`; "" when there are none. */
export function readNotes(dir: string, id: string): string {
  try {
    return readFileSync(notesPath(dir, id), "utf8").slice(0, NOTES_MAX);
  } catch {
    return "";
  }
}

/** The text added to the model's context at each prompt; undefined without notes. */
export function notesContext(dir: string, id: string): string | undefined {
  const text = readNotes(dir, id).trim();
  return text ? `<assistant-notes>\n${text}\n</assistant-notes>` : undefined;
}

export const notesTools = (dir: string): AssistantTool[] => [
  {
    name: "notes_write",
    description: `Replace your notes (up to ${NOTES_MAX} characters). They are shown to you again at every message of this conversation: keep what you must remember (the user's preferences, open tasks, ids of sessions you watch).`,
    shape: { text: z.string().max(NOTES_MAX) },
    permission: "allow",
    alwaysLoad: true,
    run: async (ctx, { text }: { text: string }) => {
      const file = notesPath(dir, ctx.sessionId);
      mkdirSync(join(dir, "notes"), { recursive: true });
      writeFileSync(file, text, "utf8");
      return { saved: true, chars: text.length };
    },
  },
];
