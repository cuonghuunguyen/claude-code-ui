// @module-tag user-visible
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Pairing from "./pairing-form.svelte";
import { q, render, settle, typeInto } from "./settings-test-utils.svelte";

const TOKEN = "aB3_-xYz0123456789abcdefghijklmnopqrstuv";
const reload = vi.fn();
let view: ReturnType<typeof render>;
beforeEach(async () => {
  localStorage.clear();
  reload.mockClear();
  view = render(Pairing, { reload });
  await settle();
});
afterEach(() => {
  view.unmount();
  vi.unstubAllGlobals();
});

const input = () => q<HTMLInputElement>("pairing-input")!;
const error = () => q("pairing-error");
const paste = (value: string) => typeInto(input(), value);
const submit = async () => {
  document.querySelector("form")!.requestSubmit();
  await settle();
};

it("explains the card, labels the field and focuses it", () => {
  expect(q("pairing-needed")!.textContent).toContain("it is not paired");
  expect(document.querySelector("label")!.textContent).toBe("Pairing link or token");
  expect(document.activeElement).toBe(input());
  expect(input().getAttribute("autocomplete")).toBe("off");
});

it("a value that is not a pairing link or token shows an error and asks the daemon nothing", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  paste("hello");
  await submit();
  expect(error()!.textContent).toBe("That is not a pairing link or token.");
  expect(error()!.getAttribute("role")).toBe("alert");
  expect(input().getAttribute("aria-describedby")).toBe(error()!.id);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(localStorage.getItem("claude-ui.token")).toBeNull();
});

it("a token the daemon accepts (204) is stored and the page reloads; the token is sent only as a bearer header", async () => {
  const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  paste(`https://box.tail1234.ts.net/#token=${TOKEN}`);
  await submit();
  expect(fetchMock).toHaveBeenCalledWith("/auth", { headers: { authorization: `Bearer ${TOKEN}` } });
  expect(localStorage.getItem("claude-ui.token")).toBe(TOKEN);
  expect(reload).toHaveBeenCalledOnce();
  expect(input().value).toBe("");
});

it("a token the daemon refuses (401) shows the message and stores nothing", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
  paste(TOKEN);
  await submit();
  expect(error()!.textContent).toContain("does not accept that token");
  expect(localStorage.getItem("claude-ui.token")).toBeNull();
  expect(reload).not.toHaveBeenCalled();
});

it("an unreachable daemon shows its own message", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("network"))));
  paste(TOKEN);
  await submit();
  expect(error()!.textContent).toBe("Cannot reach the daemon.");
  expect(localStorage.getItem("claude-ui.token")).toBeNull();
});
