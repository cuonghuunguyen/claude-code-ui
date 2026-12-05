// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { PlanUsage } from "@claude-ui/protocol";
import { t } from "@web/i18n.ts";
import PlanMeter from "./plan-meter.svelte";
import type { PlanAccounts, PlanProject } from "./plan-meter.types.ts";

const OAUTH_UNAVAILABLE = t("app.plan.oauthUnavailable");
const now = Date.now();
const usage: PlanUsage = {
  plan: "team",
  status: "allowed",
  windows: [
    { kind: "session", label: "Current session", percent: 55, resetsAt: now + (2 * 60 + 5) * 60_000 + 30_000, severity: "normal", active: true },
    { kind: "weekly_all", label: "Current week (all models)", percent: 44, resetsAt: now + (2 * 24 + 3) * 3_600_000 + 30_000, severity: "normal", active: false },
    { kind: "weekly_scoped", label: "Current week (Fable)", percent: 2, resetsAt: null, severity: "normal", active: false },
  ],
};

let app: ReturnType<typeof mount> | undefined;
const stop = () => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
};
afterEach(() => {
  stop();
  localStorage.removeItem("claude-ui.usageRing");
  vi.useRealTimers();
});

const tick = async () => {
  flushSync();
  await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
function render(u: PlanUsage, switcher?: PlanAccounts, project?: PlanProject) {
  app = mount(PlanMeter, { target: document.body, props: { usage: u, switcher, project } });
  flushSync();
}
const meter = () => document.querySelector<HTMLElement>('[data-testid="plan-meter"]')!;
const text = (e: Element) => e.textContent!.replace(/\s+/g, " ").trim();
const open = async () => {
  meter().click();
  await tick();
  return document.querySelector<HTMLElement>('[data-testid="plan-usage"]')!;
};
const accounts = (more: Partial<PlanAccounts> = {}): PlanAccounts => ({ accounts: [{ id: "a1", name: "bad" }], active: "a1", envToken: false, onSwitch: vi.fn(), ...more });
const project = (more: Partial<PlanProject> = {}): PlanProject => ({ name: "Acme", account: "bad", globalName: "Personal", onGlobal: vi.fn(), onSettings: vi.fn(), ...more });

it("shows the server's headline window as percent, the label names window and reset", () => {
  render(usage);
  expect(text(meter())).toBe("55%");
  expect(meter().dataset.level).toBe("ok");
  expect(meter().getAttribute("aria-label")).toMatch(/^Plan usage: Current session 55%, resets .* \(in 2h 5m\), show details$/);
});

it("click opens each window with percent and reset time", async () => {
  render(usage);
  const pop = await open();
  const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="plan-window"]')];
  expect(rows.map((r) => r.querySelector("span")!.textContent)).toEqual(["Current session", "Current week (all models)", "Current week (Fable)"]);
  expect(rows.map((r) => r.querySelectorAll("span")[1]!.textContent)).toEqual(["55%", "44%", "2%"]);
  expect(rows[0]!.textContent).toContain("(in 2h 5m)");
  expect(rows[1]!.textContent).toContain("(in 2d 3h)");
  expect(pop.textContent).toContain("Team plan");
});

it("warns past the threshold, with an icon (not color only); another window's warning shows that window", () => {
  render({ ...usage, windows: [{ ...usage.windows[0]!, percent: 72 }, { ...usage.windows[1]!, percent: 86 }] });
  expect(meter().dataset.level).toBe("warning");
  expect(text(meter())).toBe("86%");
  expect(meter().querySelector('[data-testid="plan-warning-icon"]')).not.toBeNull();
  expect(meter().getAttribute("aria-label")).toMatch(/^Plan usage warning: Current week \(all models\) 86%, resets .*, show details$/);
  expect(meter().title).toMatch(/^Plan usage warning: Current week \(all models\) 86%/);
});

it("limit hit: a rejected rate_limit_event shows its reset time; the relative reset time counts down while open", async () => {
  vi.useFakeTimers({ now, toFake: ["Date", "setInterval", "clearInterval"] });
  render({ ...usage, status: "rejected", statusLimit: "Current week (Opus)", statusResetsAt: now + 65 * 60_000 + 30_000 });
  expect(meter().dataset.level).toBe("limit");
  expect(meter().getAttribute("aria-label")).toMatch(/^Plan usage: limit reached: Current week \(Opus\), resets /);
  await open();
  const limit = () => text(document.querySelector('[data-testid="plan-limit"]')!);
  expect(limit()).toMatch(/^Limit reached: Current week \(Opus\)\. Resets .* \(in 1h 5m\)$/);
  vi.advanceTimersByTime(60_000);
  flushSync();
  expect(limit()).toMatch(/\(in 1h 4m\)$/);
});

it("Usage ring shows Weekly: the weekly window's percent, the popover still lists every window", async () => {
  localStorage.setItem("claude-ui.usageRing", "weekly");
  render(usage);
  expect(text(meter())).toBe("44%");
  expect(meter().getAttribute("aria-label")).toContain("Current week (all models) 44%");
  await open();
  expect(document.querySelectorAll('[data-testid="plan-window"]').length).toBe(3);
});

it("Usage ring shows Session while a weekly window is at its limit: session percent, limit icon and level stay", () => {
  localStorage.setItem("claude-ui.usageRing", "session");
  render({ ...usage, windows: [usage.windows[0]!, { ...usage.windows[1]!, percent: 100 }, usage.windows[2]!] });
  expect(text(meter())).toBe("55%");
  expect(meter().dataset.level).toBe("limit");
  expect(meter().querySelector('[data-testid="plan-warning-icon"]')).not.toBeNull();
});

it("env token without windows: muted '–' with a 44px touch width, titled unavailable; the popover says to run claude login", async () => {
  render({ plan: null, status: "allowed", windows: [], auth: "oauth_token" });
  expect(text(meter())).toBe("–");
  expect(meter().className).toContain("max-md:min-w-11");
  expect(meter().title).toBe(OAUTH_UNAVAILABLE);
  expect(meter().getAttribute("aria-label")).toBe(`${OAUTH_UNAVAILABLE}, show details`);
  expect(meter().dataset.unavailable).toBe("true");
  expect(meter().dataset.level).toBe("ok");
  const pop = await open();
  expect(document.querySelector('[data-testid="plan-auth-note"]')!.textContent).toContain("claude login");
  expect(document.querySelectorAll('[data-testid="plan-window"]')).toHaveLength(0);
  expect(pop.textContent).not.toMatch(/[A-Z][a-z]+ plan(?! usage)/);
});

it("env token with event windows: ring shows the percent, the popover notes the limited windows", { tags: ["regression"] }, async () => {
  render({ ...usage, plan: null, windows: usage.windows.slice(0, 2), auth: "oauth_token" });
  expect(text(meter())).toBe("55%");
  expect(meter().dataset.unavailable).toBeUndefined();
  await open();
  expect(document.querySelector('[data-testid="plan-auth-note"]')!.textContent).toContain("CLAUDE_CODE_OAUTH_TOKEN");
  expect(document.querySelectorAll('[data-testid="plan-window"]')).toHaveLength(2);
});

it("env token, no windows, limit reached: the name says the limit, not unavailable", { tags: ["regression"] }, () => {
  render({ plan: null, status: "rejected", windows: [], auth: "oauth_token", statusLimit: "Current session" });
  expect(meter().title).toMatch(/^Plan usage: limit reached: Current session/);
  expect(meter().title).not.toBe(OAUTH_UNAVAILABLE);
});

it("the label and popover name the active account; the switcher lists CLI login and token accounts (Default only with an env token); the active row is checked", async () => {
  render({ ...usage, account: "bad" }, accounts());
  expect(meter().getAttribute("aria-label")).toMatch(/^bad: Plan usage/);
  const pop = await open();
  expect(pop.querySelector('[data-testid="plan-account"]')!.textContent).toBe("Account: bad");
  const rows = [...pop.querySelectorAll<HTMLElement>('[data-testid="plan-account-option"]')];
  expect(rows.map((r) => [text(r), r.getAttribute("aria-checked")])).toEqual([["CLI login", "false"], ["bad", "true"]]);
  expect(rows.every((r) => r.className.includes("max-md:h-11") && r.className.includes("pointer-coarse:h-11"))).toBe(true);
  stop();
  render(usage, accounts({ envToken: true, active: "" }));
  const rows2 = [...(await open()).querySelectorAll<HTMLElement>('[data-testid="plan-account-option"]')];
  expect(rows2.map((r) => text(r))).toEqual(["Default (daemon environment)", "CLI login", "bad"]);
  expect(rows2[0]!.getAttribute("aria-checked")).toBe("true");
});

it("clicking another row calls onSwitch with its id and keeps the popover open", async () => {
  const onSwitch = vi.fn();
  render(usage, accounts({ onSwitch }));
  const pop = await open();
  pop.querySelectorAll<HTMLElement>('[data-testid="plan-account-option"]')[0]!.click();
  await tick();
  expect(onSwitch).toHaveBeenCalledWith("cli");
  expect(document.querySelector('[data-testid="plan-usage"]')).not.toBeNull();
});

it("no other choice, no switcher; a rejected limit points at the switcher", async () => {
  render(usage, accounts({ accounts: [], active: "cli" }));
  expect((await open()).querySelector('[data-testid="plan-accounts"]')).toBeNull();
  stop();
  render({ ...usage, status: "rejected" }, accounts());
  expect(text((await open()).querySelector('[data-testid="plan-limit"]')!)).toContain("Switch account below.");
});

it("Project scope: the chip names the account with an icon; the label names account and Project; no chip in global scope", () => {
  render({ ...usage, account: "bad" }, accounts(), project());
  const chip = meter().querySelector<HTMLElement>('[data-testid="plan-account-chip"]')!;
  expect(text(chip)).toBe("bad");
  expect(chip.querySelector("svg")).not.toBeNull();
  expect(chip.querySelector("svg")!.getAttribute("class")).not.toContain("max-md:hidden");
  expect(chip.querySelector("[data-testid='plan-account-name']")!.getAttribute("class")).toContain("max-md:hidden");
  expect(meter().getAttribute("aria-label")).toMatch(/^bad \(Project Acme\): Plan usage: Current session 55%.*, show details$/);
  stop();
  render({ ...usage, account: "bad" }, accounts());
  expect(meter().querySelector('[data-testid="plan-account-chip"]')).toBeNull();
});

it("Project scope popover: Global row first; picking writes through onSwitch, Global through onGlobal; footer opens the Project settings and closes the popover", async () => {
  const p = project();
  const onSwitch = vi.fn();
  render({ ...usage, account: "bad" }, accounts({ onSwitch }), p);
  const pop = await open();
  expect(pop.querySelector('[data-testid="plan-account"]')!.textContent).toBe("Account: bad");
  expect(text(pop.querySelector('[data-testid="plan-project"]')!)).toBe("Set by Project Acme");
  expect(pop.querySelector('[data-testid="plan-accounts"] p')!.textContent).toBe("Account for this Project");
  const rows = [...pop.querySelectorAll<HTMLElement>('[data-testid="plan-account-option"]')];
  expect(rows.map((r) => [text(r), r.getAttribute("aria-checked")])).toEqual([["Global (Personal)", "false"], ["CLI login", "false"], ["bad", "true"]]);
  rows[1]!.click();
  flushSync();
  expect(onSwitch).toHaveBeenCalledWith("cli");
  rows[0]!.click();
  flushSync();
  expect(p.onGlobal).toHaveBeenCalledTimes(1);
  expect(onSwitch).toHaveBeenCalledTimes(1);
  pop.querySelector<HTMLElement>('[data-testid="plan-project-settings"]')!.click();
  await tick();
  await new Promise((r) => setTimeout(r, 300));
  flushSync();
  expect(p.onSettings).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[data-testid="plan-usage"]')).toBeNull();
});

it("global scope popover: no Project line, no Global row, no Project settings link", async () => {
  render({ ...usage, account: "bad" }, accounts());
  const pop = await open();
  expect(pop.querySelector('[data-testid="plan-project"]')).toBeNull();
  expect(pop.querySelector('[data-testid="plan-project-settings"]')).toBeNull();
  expect(pop.querySelectorAll('[data-testid="plan-account-option"]')).toHaveLength(2);
});
