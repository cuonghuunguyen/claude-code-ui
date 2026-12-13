// Shared setup of the app-terminal-lazy*.svelte.test.ts files: the app over a fake client and a fake xterm, to test the code-split terminal panel.
// Each test file stays its own module graph, so the panel is not loaded yet when it moves a pane. Import this module first: the mocks here
// are registered before the app is imported. A test file that gates the panel (vi.mock of @/files/terminal-panel.svelte) declares that mock itself.
import { afterEach, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";

export const ID = "11111111-2222-3333-4444-555555555555";
const session: SessionListItem = { id: ID, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title: "Demo", lastActivity: 0, archived: false, transcript: true };
/** How often the fake xterm was focused. */
export const term = { focused: 0 };
vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    options = {};
    cols = 80;
    rows = 24;
    loadAddon() {}
    open() {}
    focus() {
      term.focused++;
    }
    write() {}
    reset() {}
    onData() {}
    onResize() {}
    onSelectionChange() {}
    onScroll() {}
    attachCustomKeyEventHandler() {}
    dispose() {}
  },
}));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));
vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));
const { renderApp, settle } = await import("./app-test-utils.svelte.ts");
const { replies, resetFakeDaemon } = await import("./app-fake-daemon.ts");

export let el: HTMLElement;
let page: ReturnType<typeof renderApp>;
afterEach(() => (page.unmount(), window.dispatchEvent(new Event("pagehide")), localStorage.clear(), sessionStorage.clear()));

export const TERM = `terminal:${ID}`;
export async function start(layout: unknown) {
  resetFakeDaemon();
  Object.assign(replies, {
    "session.list": { sessions: [session], projects: ["/p/demo"] },
    "session.subscribe": { logEpoch: "e1", session },
    "models.list": { models: [] },
    "fs.list": { entries: [] },
    "terminal.list": { terminals: [{ id: "t1", title: "Terminal 1" }] },
    "terminal.attach": { buffer: "" },
  });
  localStorage.setItem("claude-ui.layout", JSON.stringify(layout));
  location.hash = `#${ID}`;
  page = renderApp();
  el = page.el;
  await settle();
}
export const tab = (area: string, p: string) => el.querySelector<HTMLElement>(`[data-testid="${area}"] [data-pane-tab="${p}"]`)!;
export const moveByContextMenu = async (t: HTMLElement) => {
  t.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  await settle();
  document.querySelector<HTMLElement>('[data-testid="pane-move"]')!.click();
  await settle();
};
