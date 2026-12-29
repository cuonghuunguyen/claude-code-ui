// Area: Scheduled tasks (`schedule.*`); the checks and the work are the scheduler's (scheduler.ts).
import type { ScheduleTypes } from "./areas.ts";
import type { DaemonContext } from "./daemon-context.ts";
import type { Area, Handlers, Respond } from "./dispatch.ts";
import type { ScheduleFailure } from "./scheduler.ts";

export function createScheduleArea(ctx: Pick<DaemonContext, "scheduler">): Area<ScheduleTypes> {
  const { scheduler } = ctx;
  const send = <T extends object>(r: Respond, result: T | ScheduleFailure, wrap: (ok: T) => object = (ok) => ok) =>
    "code" in result ? r.fail((result as ScheduleFailure).code, (result as ScheduleFailure).message) : r.reply(wrap(result as T));
  const id = (v: unknown) => (typeof v === "string" ? v : "");
  const handlers: Handlers<ScheduleTypes> = {
    "schedule.list": (_msg, r) => r.reply(scheduler.list()),
    "schedule.create": async (msg, r) => send(r, await scheduler.create(msg.task, msg.author === "agent" ? "agent" : "user"), (task) => ({ task })),
    "schedule.update": async (msg, r) => send(r, await scheduler.update(id(msg.taskId), msg.patch, msg.author === "agent" ? "agent" : "user"), (task) => ({ task })),
    "schedule.delete": async (msg, r) => send(r, await scheduler.remove(id(msg.taskId))),
    "schedule.run": async (msg, r) => send(r, await scheduler.runNow(id(msg.taskId)), (run) => ({ run })),
    "schedule.history": (msg, r) => send(r, scheduler.history(id(msg.taskId))),
  };
  return { handlers };
}
