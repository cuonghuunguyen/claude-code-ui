// @module-tag regression
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it } from "vitest";
import { setAssistantCwd } from "@web/tabs.ts";
import Avatar from "./tabs-bar-project-avatar.svelte";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  setAssistantCwd(undefined);
});

it("a tab restored before the list names the Assistant folder shows the bot icon once the list arrives", () => {
  app = mount(Avatar, { target: document.body, props: { cwd: "/cfg/assistant" } });
  flushSync();
  expect(document.body.querySelector("svg")).toBeNull();
  setAssistantCwd("/cfg/assistant");
  flushSync();
  expect(document.body.querySelector("svg")).not.toBeNull();
});
