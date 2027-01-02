// The error of an orchestration tool (orchestration.ts, peer-links.ts).
import { ToolError as DaemonToolError } from "./daemon-mcp.ts";

export class ToolError extends DaemonToolError {
  constructor(
    message: string,
    /** Reported to the web app (worker.close / worker.remove error code). */
    readonly code = "worker_failed",
  ) {
    super(message);
  }
}
