// @module-tag user-visible
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptySession, type SessionView } from "@web/store.ts";
import { clearDrafts } from "@web/drafts.ts";
import { saveVoiceSettings } from "@web/voice-settings.ts";
import type { Recording } from "@web/voice.ts";
import SessionPane from "@/transcript/session-pane.svelte";

Element.prototype.scrollIntoView ??= () => {};
// jsdom has no microphone: the recorder is a fake, the button and the prompt box are real.
const startRecording = vi.hoisted(() => vi.fn<() => Promise<Recording>>());
vi.mock("@web/voice.ts", () => ({ startRecording }));
beforeEach(() => {
  vi.stubGlobal("AudioWorkletNode", class {});
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => {} } });
});
let unmount = () => {};
afterEach(() => (unmount(), localStorage.clear(), clearDrafts(), vi.unstubAllGlobals(), startRecording.mockReset()));

const noop = () => {};
async function render() {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const onPrompt = vi.fn(async () => {});
  const pane = (view: SessionView) => root.render(SessionPane, {
    scrollKey: 0, onInserted: noop, view, models: [{ value: "default", displayName: "Default", description: "" }], connected: true,
    session: { id: "s1", cwd: "/tmp", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"] },
    onModel: noop, onMode: noop, onEffort: noop, onUpload: async () => "", onVoice: async () => ({ base: "/" }), onBash: async () => {}, onPrompt, onSearch: async () => [], onInterrupt: noop,
    onRewindPreview: async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false }), onRewind: async () => {}, onRespond: noop, onAnswer: noop,
  });
  pane(emptySession());
  await settle();
  unmount = () => (root.unmount(), el.remove());
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const box = el.querySelector("textarea")!;
  const type = (text: string) => act(async () => ((box.value = text), box.setSelectionRange(text.length, text.length), box.dispatchEvent(new Event("input", { bubbles: true }))));
  const click = async (id: string) => (await act(async () => q(id)!.click()), await settle());
  return { el, q, box, type, click, onPrompt, show: async (view: SessionView) => (await act(async () => pane(view)), await settle()) };
}
const recording = (over: Partial<Recording> = {}): Recording => ({ stop: async () => "sửa lỗi này", cancel: vi.fn(), ready: Promise.resolve(), ...over });

it("no microphone button until Dictation is turned on in Settings", async () => {
  const { q } = await render();
  await vi.waitFor(() => expect(q("send")).toBeTruthy());
  expect(q("voice")).toBeNull();
  await act(async () => saveVoiceSettings({ on: true }));
  await vi.waitFor(() => expect(q("voice")).toBeTruthy());
});

it("a second click puts the speech at the caret after the typed text, and does not send it", async () => {
  saveVoiceSettings({ on: true });
  startRecording.mockResolvedValue(recording());
  const { q, box, type, click, onPrompt } = await render();
  await vi.waitFor(() => expect(q("voice")).toBeTruthy());
  await type("Ghi chú:");
  await click("voice");
  expect(q("voice")!.getAttribute("aria-label")).toBe("Stop and insert the text");
  await click("voice");
  await vi.waitFor(() => expect(box.value).toBe("Ghi chú: sửa lỗi này "));
  expect(onPrompt).not.toHaveBeenCalled();
});

it.each([
  ["the microphone is refused", () => startRecording.mockRejectedValue(new DOMException("no", "NotAllowedError")), "blocked the microphone"],
  ["the engine download fails while recording", () => startRecording.mockImplementation(async () => recording({ ready: Promise.reject(new Error("could not download")) })), "could not download"],
])("%s: the reason shows, the typed text stays and the button works again", async (_name, arrange, message) => {
  saveVoiceSettings({ on: true });
  arrange();
  const { q, box, type, click } = await render();
  await vi.waitFor(() => expect(q("voice")).toBeTruthy());
  await type("keep me");
  await click("voice");
  await vi.waitFor(() => expect(q("prompt-error")?.textContent).toContain(message));
  expect(box.value).toBe("keep me");
  expect(q("voice")!.dataset.phase).toBe("idle");
});

it("no speech heard: says so and inserts nothing", async () => {
  saveVoiceSettings({ on: true });
  startRecording.mockResolvedValue(recording({ stop: async () => "" }));
  const { q, box, click } = await render();
  await vi.waitFor(() => expect(q("voice")).toBeTruthy());
  await click("voice");
  await click("voice");
  await vi.waitFor(() => expect(q("prompt-error")?.textContent).toContain("No speech heard"));
  expect(box.value).toBe("");
});

it.each([
  ["after", false, "Ghi chú: sửa lỗi này"],
  ["before", false, "Ghi chú: sửa lỗi này"],
  ["after", true, "npm test sửa lỗi này"],
])("a permission request during a recording: the speech is in the box when it is back, text ready %s that (shell command typed: %s)", async (when, shell, expected) => {
  saveVoiceSettings({ on: true });
  let ready = (_: string) => {};
  const r = recording({ stop: vi.fn(() => new Promise<string>((ok) => (ready = ok))) });
  startRecording.mockResolvedValue(r);
  const { el, q, type, click, show } = await render();
  await vi.waitFor(() => expect(q("voice")).toBeTruthy());
  await type("Ghi chú:");
  await click("voice");
  const req = { type: "permission_request", id: "p1", requestId: "r1", toolUseId: "t1", tool: "Bash", input: { command: "ls" }, suggestions: [], settled: false, at: 1 } as never;
  const asked: SessionView = { ...emptySession(), order: ["p1"], parts: new Map([["p1", req]]) };
  await show(asked);
  expect(el.querySelector('[data-testid="voice"]')).toBeNull();
  expect(r.stop).toHaveBeenCalledOnce();
  const finish = async () => (await act(async () => ready("sửa lỗi này")), await settle());
  if (when === "before") await finish();
  await show(emptySession());
  if (when === "after") {
    // A shell command typed meanwhile is in no draft: it must stay too.
    if (shell) {
      const box = el.querySelector("textarea")!;
      const put = (v: string) => act(async () => ((box.value = v), box.setSelectionRange(v.length, v.length), box.dispatchEvent(new Event("input", { bubbles: true }))));
      await put("");
      await act(async () => box.dispatchEvent(new KeyboardEvent("keydown", { key: "!", bubbles: true, cancelable: true })));
      if (!box.placeholder.includes("shell")) await put("!");
      expect(box.placeholder).toContain("shell command");
      await put("npm test");
    }
    await finish();
  }
  await vi.waitFor(() => expect([...el.querySelectorAll("textarea")].map((t) => t.value.trim())).toEqual([expected]));
});
