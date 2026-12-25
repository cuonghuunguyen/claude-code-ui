import type { Engine } from "@claude-ui/protocol";

/** Product names: not translated. */
export const ENGINE_NAME: Record<Engine, string> = { claude: "Claude", opencode: "OpenCode", codex: "Codex" };
/** The name of an engine off the wire: a newer daemon may name one this web does not know; then the raw value. */
export const engineName = (engine: string): string => (Object.hasOwn(ENGINE_NAME, engine) ? ENGINE_NAME[engine as Engine] : engine);
