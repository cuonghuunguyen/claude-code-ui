// The desktop app (packages/desktop, Tauri) injects this marker before the page scripts run; a plain browser has none.
export type DesktopBridge = { version: string; platform: string };

export const desktop: DesktopBridge | undefined = (globalThis as { __CLAUDE_UI_DESKTOP__?: DesktopBridge }).__CLAUDE_UI_DESKTOP__;
export const IS_DESKTOP = !!desktop;
