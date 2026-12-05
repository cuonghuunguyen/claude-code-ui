// Types shared by the session pane files (React: inline in App.tsx).
/** back.set / back.done / back.brief of this session's marks. */
export type BackRequest = (m: { type: "back.set" | "back.done" | "back.brief"; sessionId: string; partId: string } & Record<string, unknown>) => Promise<unknown>;
