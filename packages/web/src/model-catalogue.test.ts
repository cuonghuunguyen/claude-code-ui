// @module-tag user-visible
import { describe, expect, it, vi } from "vitest";
import { ALL_CAPABILITIES, type ModelInfo } from "@claude-ui/protocol";
import { createModelCatalogue } from "./model-catalogue.ts";

const model = (value: string): ModelInfo => ({ value, displayName: value, description: "" }) as ModelInfo;
const withProviders = { ...ALL_CAPABILITIES, providers: true };
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("model catalogue", () => {
  it("providersChanged drops the lists and errors of every Side of that Engine only; the next load fetches again", async () => {
    const fetch = vi.fn(async (engine: string, cwd?: string) => [model(`${engine}:${cwd}`)]);
    const c = createModelCatalogue({ fetch });
    const here = { engine: "opencode" as const, capabilities: withProviders, cwd: "/a" };
    const side = { engine: "opencode" as const, capabilities: withProviders, side: "s1", cwd: "/b" };
    c.load(here);
    c.load(side);
    await tick();
    expect(c.list(here)).toHaveLength(1);
    expect(c.list(side)).toHaveLength(1);
    c.setDaemonList([model("claude")]);
    c.providersChanged("opencode");
    expect(c.list(here)).toHaveLength(0);
    expect(c.list(side)).toHaveLength(0);
    expect(c.list({ engine: "claude", capabilities: ALL_CAPABILITIES })).toHaveLength(1);
    c.load(here);
    await tick();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(c.list(here)).toHaveLength(1);
  });

  it("each folder has its own list: a project switch shows that folder's Default row, not the previous one's (GH-1214)", { tags: ["regression"] }, async () => {
    const fetch = vi.fn(async (engine: string, cwd?: string) => [model(`${engine}:${cwd}`)]);
    const c = createModelCatalogue({ fetch });
    const a = { engine: "opencode" as const, capabilities: withProviders, cwd: "/a" };
    const b = { engine: "opencode" as const, capabilities: withProviders, cwd: "/b" };
    c.load(a);
    await tick();
    expect(c.list(b)).toHaveLength(0);
    c.load(b);
    await tick();
    expect(c.list(a)[0]!.value).toBe("opencode:/a");
    expect(c.list(b)[0]!.value).toBe("opencode:/b");
    c.providersChanged("opencode");
    expect(c.list(a)).toHaveLength(0);
    expect(c.list(b)).toHaveLength(0);
  });

  it("an Engine with its own list and no providers is fetched once per machine (GH-1361)", async () => {
    const fetch = vi.fn(async (_engine: string, cwd?: string) => [model(cwd === "/s" ? "side-model" : "mock-model")]);
    const c = createModelCatalogue({ fetch });
    const codex = { engine: "codex" as const, capabilities: { ...ALL_CAPABILITIES, modelList: "onDemand" as const }, cwd: "/a" };
    c.load(codex);
    c.load({ ...codex, cwd: "/b" });
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(c.list(codex).map((m) => m.value)).toEqual(["mock-model"]);
    const side = { ...codex, side: "docker:a", cwd: "/s" };
    expect(c.list(side)).toEqual([]);
    c.load(side);
    await tick();
    expect(c.list({ ...side, cwd: "/t" }).map((m) => m.value)).toEqual(["side-model"]);
    expect(c.list(codex).map((m) => m.value)).toEqual(["mock-model"]);
  });

  it("an Engine without either is never fetched", () => {
    const fetch = vi.fn();
    const c = createModelCatalogue({ fetch });
    c.load({ engine: "claude", capabilities: ALL_CAPABILITIES });
    expect(fetch).not.toHaveBeenCalled();
  });
});
