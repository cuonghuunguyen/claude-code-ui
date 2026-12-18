// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { Part } from "@claude-ui/protocol";
import Card from "./access-request-card.svelte";

type Access = Extract<Part, { type: "access_request" }>;
const part: Access = { type: "access_request", id: "r1", project: "billing", cwd: "/work/billing", reason: "read the failing job", settled: false };
let app: Record<string, unknown> | undefined;
const render = (props: { part: Access; answer?: (id: string, approve: boolean) => Promise<unknown> }) => {
  app = mount(Card, { target: document.body, props });
  flushSync();
};
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
  flushSync();
};
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

it("shows the project, level and reason; Approve and Deny send the answer for this request", async () => {
  const answer = vi.fn(async () => ({}));
  render({ part, answer });
  expect(q("access-request-card")!.textContent).toContain("access to billing");
  expect(q("access-request-reason")!.textContent).toBe("read the failing job");
  q("access-request-approve")!.click();
  await settle();
  expect(answer).toHaveBeenLastCalledWith("r1", true);
  q("access-request-deny")!.click();
  await settle();
  expect(answer).toHaveBeenLastCalledWith("r1", false);
});

it("a Side project's card names the Side", () => {
  render({ part: { ...part, side: "SSH: example-host" }, answer: vi.fn() });
  expect(q("access-request-card")!.textContent).toContain("access to billing on SSH: example-host");
});

it("a settled card shows the outcome and no buttons", () => {
  render({ part: { ...part, settled: true, approved: true }, answer: vi.fn() });
  expect(q("access-request-result")!.textContent).toBe("Approved");
  expect(q("access-request-approve")).toBeNull();
});

it("the daemon's refusal shows on the card and the buttons stay", async () => {
  render({ part, answer: vi.fn(async () => Promise.reject(new Error("This request is already answered."))) });
  q("access-request-approve")!.click();
  await settle();
  expect(q("access-request-error")!.textContent).toBe("This request is already answered.");
  expect(q("access-request-approve")).not.toBeNull();
});
