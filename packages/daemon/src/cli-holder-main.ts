// Entry of the CLI holder process (cli-holder.ts); the daemon spawns it detached. Built as dist/cli-holder.js.
import { holderMain } from "./cli-holder.ts";

holderMain(process.argv.slice(2), process.env);
