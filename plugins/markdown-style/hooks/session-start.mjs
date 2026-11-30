// SessionStart hook: hands the response format rule to the model as additionalContext.
// A resumed or forked session already has it in its transcript: only startup, clear and compact add it.
import { readFileSync } from "node:fs";

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {}
if (input.source === "resume" || input.source === "fork") process.exit(0);
const additionalContext = readFileSync(new URL("../response-format.md", import.meta.url), "utf8").replace(/\r\n/g, "\n").trim();
process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } }));
