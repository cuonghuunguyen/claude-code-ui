// Connection badge state of the app shell (App.tsx): React-free.
import type { ConnectionStatus } from "./client.ts";

/** Dot color per status; reconnecting pulses (not under reduced motion). */
export const CONNECTION_STYLE: Record<ConnectionStatus, string> = {
  connected: "bg-success",
  reconnecting: "bg-warning animate-pulse motion-reduce:animate-none",
  offline: "bg-destructive",
  unauthorized: "bg-destructive",
};

/** i18n key of the badge text. */
export const connectionKey = (status: ConnectionStatus) => `app.main.conn.${status}` as const;
