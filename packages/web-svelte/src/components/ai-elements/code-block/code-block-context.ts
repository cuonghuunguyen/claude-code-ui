import { context } from "@/lib/context";

/** The code of the nearest `CodeBlock` (read `.code`). */
export const CodeBlockContext = context<{ readonly code: string }>("CodeBlock", { code: "" });
