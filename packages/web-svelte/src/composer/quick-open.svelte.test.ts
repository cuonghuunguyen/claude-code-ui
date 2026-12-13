// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import QuickOpen from "./quick-open.svelte";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

const FILES: Record<string, string[]> = {
  "": ["README.md", "src/", "src/app.ts", "src/auth/login.ts"],
  a: ["src/app.ts", "src/auth/", "src/auth/login.ts"],
  au: ["src/auth/", "src/auth/login.ts"],
};

const settle = async () => {
  await new Promise((r) => setTimeout(r, 0));
  flushSync();
  await Promise.resolve();
  flushSync();
};

async function render(connected = true, initialQuery?: string) {
  const onSearch = vi.fn(async (q: string) => FILES[q] ?? []);
  const handlers = { onOpen: vi.fn(), onMention: vi.fn(), onClose: vi.fn(), onOpenTab: vi.fn() };
  const props = $state({ onSearch, connected, initialQuery, ...handlers });
  app = mount(QuickOpen, { target: document.body, props });
  await settle();
  const el = document.body;
  const input = el.querySelector<HTMLInputElement>('[data-testid="quick-open-input"]')!;
  const rows = () => [...el.querySelectorAll<HTMLElement>('[role="option"]')];
  const type = async (value: string) => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  };
  const key = async (k: string, init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init });
    input.dispatchEvent(e);
    await settle();
    return e;
  };
  const click = async (target: HTMLElement) => (target.click(), await settle());
  return { el, input, rows, type, key, click, onSearch, props, ...handlers };
}

it("focuses the search box and lists files, not folders, for an empty query", async () => {
  const { input, rows } = await render();
  expect(document.activeElement).toBe(input);
  expect(rows().map((r) => r.dataset.path)).toEqual(["README.md", "src/app.ts", "src/auth/login.ts"]);
  expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
});

it("results update while typing, in the ranked order the daemon returns", async () => {
  const { type, rows, onSearch } = await render();
  await type("au");
  expect(onSearch).toHaveBeenLastCalledWith("au");
  expect(rows().map((r) => r.dataset.path)).toEqual(["src/auth/login.ts"]);
});

it("arrow keys move the active row, wrapping; Enter opens it", async () => {
  const { key, rows, onOpen, input } = await render();
  await key("ArrowDown");
  expect(rows()[1]!.getAttribute("aria-selected")).toBe("true");
  expect(input.getAttribute("aria-activedescendant")).toBe(rows()[1]!.id);
  await key("ArrowUp");
  await key("ArrowUp");
  expect(rows()[2]!.getAttribute("aria-selected")).toBe("true");
  await key("Enter");
  expect(onOpen).toHaveBeenCalledWith("src/auth/login.ts");
});

it("Ctrl+Enter or Cmd+Enter inserts the active path as a mention", async () => {
  const { key, onMention, onOpen } = await render();
  await key("Enter", { ctrlKey: true });
  expect(onMention).toHaveBeenCalledWith("README.md");
  await key("Enter", { metaKey: true });
  expect(onMention).toHaveBeenCalledTimes(2);
  expect(onOpen).not.toHaveBeenCalled();
});

it("Enter does nothing while results for the typed query have not arrived", async () => {
  const { el, key, type, onOpen, onSearch } = await render();
  onSearch.mockReturnValueOnce(new Promise(() => {}));
  await type("x");
  await key("Enter");
  expect(onOpen).not.toHaveBeenCalled();
  expect(el.textContent).toContain("README.md"); // the previous results stay shown meanwhile
});

it("tapping a row opens it; its @ button inserts the mention instead", async () => {
  const { rows, click, onOpen, onMention } = await render();
  await click(rows()[1]!);
  expect(onOpen).toHaveBeenCalledWith("src/app.ts");
  await click(rows()[2]!.querySelector<HTMLButtonElement>('[data-testid="quick-open-mention"]')!);
  expect(onMention).toHaveBeenCalledWith("src/auth/login.ts");
  expect(onOpen).toHaveBeenCalledTimes(1);
});

it("Escape and a tap on the backdrop close it; Escape does not reach other handlers", async () => {
  const { el, key, click, onClose } = await render();
  const outside = vi.fn();
  window.addEventListener("keydown", outside);
  const e = await key("Escape");
  window.removeEventListener("keydown", outside);
  expect(e.defaultPrevented).toBe(true);
  expect(outside).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledTimes(1);
  await click(el.querySelector<HTMLElement>('[data-testid="quick-open-backdrop"]')!);
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("says so when nothing matches", async () => {
  const { el, type } = await render();
  await type("zzz");
  expect(el.textContent).toContain("No files found");
});

it("owns Escape and the arrow keys after a click moved focus off the search box", async () => {
  const { rows, onClose } = await render();
  const outside = vi.fn(); // like SessionPane's window Esc listener, which interrupts the turn
  window.addEventListener("keydown", outside);
  try {
    (document.activeElement as HTMLElement).blur();
    const press = async (k: string) => {
      const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
      document.body.dispatchEvent(e);
      await settle();
      return e;
    };
    await press("ArrowDown");
    expect(rows()[1]!.getAttribute("aria-selected")).toBe("true");
    const e = await press("Escape");
    expect(e.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(outside).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("keydown", outside);
  }
});

it("a click inside the dialog keeps focus in the search box", async () => {
  const { el, input } = await render();
  const title = el.querySelector<HTMLElement>("#quick-open-group")!;
  const e = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  title.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(input);
});

it("a failed search offers Retry, which searches again", async () => {
  const { el, type, onSearch, rows, click } = await render();
  onSearch.mockRejectedValueOnce(new Error("timed out"));
  await type("a");
  expect(el.textContent).toContain("timed out");
  const retry = [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Retry")!;
  await click(retry);
  expect(onSearch).toHaveBeenLastCalledWith("a");
  expect(rows().map((r) => r.dataset.path)).toEqual(["src/app.ts", "src/auth/login.ts"]);
});

it("offline it says so instead of searching, and searches once the daemon reconnects", async () => {
  const { el, onSearch, rows, props } = await render(false);
  expect(onSearch).not.toHaveBeenCalled();
  expect(el.textContent).toContain("Not connected to the daemon");
  props.connected = true;
  await settle();
  expect(onSearch).toHaveBeenLastCalledWith("");
  expect(rows()).toHaveLength(3);
});

it("GH-399 Alt+Enter and a middle click on a row open the file as a tab; Enter still opens in Files", async () => {
  const { key, rows, onOpen, onOpenTab } = await render();
  await key("Enter", { altKey: true });
  expect(onOpenTab).toHaveBeenLastCalledWith("README.md");
  expect(onOpen).not.toHaveBeenCalled();
  rows()[1]!.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
  await settle();
  expect(onOpenTab).toHaveBeenLastCalledWith("src/app.ts");
  await key("Enter");
  expect(onOpen).toHaveBeenCalledWith("README.md");
  expect(onOpenTab).toHaveBeenCalledTimes(2);
});

it("starts filtered by initialQuery (a bare file name with several matches)", async () => {
  const { onSearch, input, rows } = await render(true, "au");
  expect(onSearch).toHaveBeenCalledWith("au");
  expect(input.value).toBe("au");
  expect(rows().map((r) => r.dataset.path)).toEqual(["src/auth/login.ts"]);
});
