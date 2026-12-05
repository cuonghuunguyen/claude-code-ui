// Copied from the React source (discussion-panel.tsx). `request` of the discussion.* messages (the panel adds `sessionId`).
export type DiscussionRequest = (m: { type: string } & Record<string, unknown>) => Promise<unknown>;
