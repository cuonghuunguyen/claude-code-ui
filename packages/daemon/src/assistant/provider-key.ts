// The access key of an Assistant session (docs/spec.md "Assistant: access"): its Engine and model, so a model switch applies at once.
import { assistantProviderKey } from "@claude-ui/protocol";

/** `engineModel`: the session's Engine and model now (undefined: unknown session). `defaultModel`: the model OpenCode would use for `default`. */
export function createProviderKeys(deps: { engineModel: (id: string) => { engine: string; model: string } | undefined; defaultModel: () => Promise<string | undefined> }) {
  // The key an OpenCode `default` model had when last asked: only the synchronous answer of a watch event, never trusted by a tool call.
  const learned = new Map<string, string>();
  const explicit = (id: string) => {
    const em = deps.engineModel(id);
    return em && { engine: em.engine, key: assistantProviderKey(em.engine as never, em.model) };
  };
  return {
    providerKey: (id: string): string | undefined => {
      const e = explicit(id);
      return e && (e.key ?? learned.get(id));
    },
    /** Resolved at every tool call: a `default` model is asked again, so a changed OpenCode default never keeps the old provider's access. Unknown: no access. */
    resolveProvider: async (id: string): Promise<string | undefined> => {
      const e = explicit(id);
      // Codex has no provider keys: asking OpenCode for its default model would start it and grant its provider.
      if (!e || e.engine === "codex") return undefined;
      if (e.key !== undefined) return (learned.delete(id), e.key);
      const model = await deps.defaultModel().catch(() => undefined);
      const key = model ? assistantProviderKey("opencode", model) : undefined;
      if (key) learned.set(id, key);
      else learned.delete(id);
      return key;
    },
  };
}
