/** The parsed body of an announce turn: excerpt and outcome per Point. */
export function parseAnnounce(text: string): { on: string; outcome: string }[] {
  const out: { on: string; outcome: string }[] = [];
  for (const line of text.split("\n")) {
    const on = /^\d+\. On(?:: "(.*)"| your whole reply)$/.exec(line);
    if (on) out.push({ on: on[1] ?? "", outcome: "" });
    else if (line.startsWith("   Outcome: ") && out.length) out.at(-1)!.outcome = line.slice("   Outcome: ".length);
  }
  return out;
}
