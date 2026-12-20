// dist/desktop-boot.js, run by the desktop app's bundled Node (desktop-boot.ts); `dist/` of the bundled app is its parent folder.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "./desktop-boot.ts";

process.exitCode = await main(process.argv.slice(2), dirname(fileURLToPath(import.meta.url)));
