// @module-tag user-visible
import { describe, expect, it, vi } from "vitest";
import { openAssistantTarget } from "./assistant-open.ts";

const actions = () => ({ openSettingsGroup: vi.fn(), openSettings: vi.fn(), openSession: vi.fn(), openFocus: vi.fn(), openProjectSettings: vi.fn() });

describe("openAssistantTarget (the Assistant's ui_open)", () => {
  it("opens Settings at the group that holds the section: keyboard is in General", () => {
    const a = actions();
    openAssistantTarget({ kind: "settings", section: "keyboard" }, a);
    expect(a.openSettingsGroup).toHaveBeenCalledWith("general");
    openAssistantTarget({ kind: "settings", section: "engines" }, a);
    expect(a.openSettingsGroup).toHaveBeenLastCalledWith("engines");
    expect(a.openSettings).not.toHaveBeenCalled();
  });
  it("opens Settings as it is without a section", () => {
    const a = actions();
    openAssistantTarget({ kind: "settings" }, a);
    expect(a.openSettings).toHaveBeenCalledOnce();
    expect(a.openSettingsGroup).not.toHaveBeenCalled();
  });
  it("opens a session tab, the Focus tab and the Project settings", () => {
    const a = actions();
    openAssistantTarget({ kind: "session", sessionId: "s1" }, a);
    openAssistantTarget({ kind: "focus" }, a);
    openAssistantTarget({ kind: "projectSettings", project: "/work/app" }, a);
    expect(a.openSession).toHaveBeenCalledWith("s1");
    expect(a.openFocus).toHaveBeenCalledOnce();
    expect(a.openProjectSettings).toHaveBeenCalledWith("/work/app");
  });
});
