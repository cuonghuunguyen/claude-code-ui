// @module-tag regression
// The access key of an OpenCode `default` model follows OpenCode's current default model at every tool call (review of GH-1289).
import { describe, expect, it } from "vitest";
import { createProviderKeys } from "../src/assistant/provider-key.ts";

describe("provider key of an Assistant session", () => {
  it("a changed OpenCode default model changes the key at the next call; an unknown default leaves no access", async () => {
    let def: string | undefined = "deepseek/chat";
    const keys = createProviderKeys({ engineModel: () => ({ engine: "opencode", model: "default" }), defaultModel: async () => def });
    expect(await keys.resolveProvider("a1")).toBe("opencode/deepseek");
    expect(keys.providerKey("a1")).toBe("opencode/deepseek");
    def = "openai/gpt";
    expect(await keys.resolveProvider("a1")).toBe("opencode/openai");
    expect(keys.providerKey("a1")).toBe("opencode/openai");
    def = undefined;
    expect(await keys.resolveProvider("a1")).toBeUndefined();
    expect(keys.providerKey("a1")).toBeUndefined();
  });

  it("an explicit model needs no lookup, Claude is its own key, an unknown session has none", async () => {
    const keys = createProviderKeys({
      engineModel: (id) => (id === "c" ? { engine: "claude", model: "default" } : id === "o" ? { engine: "opencode", model: "anthropic/sonnet" } : undefined),
      defaultModel: async () => {
        throw new Error("not asked");
      },
    });
    expect(await keys.resolveProvider("c")).toBe("claude");
    expect(await keys.resolveProvider("o")).toBe("opencode/anthropic");
    expect(await keys.resolveProvider("x")).toBeUndefined();
    expect(keys.providerKey("x")).toBeUndefined();
  });

  it("a Codex Assistant has no provider access and does not ask OpenCode", async () => {
    const keys = createProviderKeys({
      engineModel: () => ({ engine: "codex", model: "default" }),
      defaultModel: async () => {
        throw new Error("not asked");
      },
    });
    expect(await keys.resolveProvider("a1")).toBeUndefined();
    expect(keys.providerKey("a1")).toBeUndefined();
  });
});
