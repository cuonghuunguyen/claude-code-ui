// Constants of user-markdown.svelte (React: module constants of user-markdown.tsx). The line-break plugin and the code plugin wrapper are shared: @web/user-markdown-plugins.ts.
import type { PluggableList } from "unified";
import { remarkLineBreaks } from "@web/user-markdown-plugins.ts";
import { defaultRehypePlugins, defaultRemarkPlugins } from "@/markdown/pipeline";

export { LONG_CODE, keyOf, remarkLineBreaks, userCodeFor } from "@web/user-markdown-plugins.ts";

const { raw: _raw, ...SAFE_REHYPE } = defaultRehypePlugins;
/** Typed HTML (`<Button>`) stays visible text: the default `raw` plugin would drop or restructure it. */
export const USER_REHYPE_PLUGINS = Object.values(SAFE_REHYPE) as PluggableList;
export const USER_REMARK_PLUGINS = [...Object.values(defaultRemarkPlugins), remarkLineBreaks] as PluggableList;
