import babel from "@rolldown/plugin-babel";
import { reactCompilerPreset } from "@vitejs/plugin-react";

/**
 * React Compiler (Babel plugin, stable 1.0) for the Vite build and the Vitest web project, so both transform the same way.
 * Opt-in (`compilationMode: "annotation"`): only a function with a `"use memo"` directive is compiled. Everywhere else the app renders text
 * through the module-level `t`, `specOf` and similar readers of module state; a compiled component would cache that text by its props and
 * keep the old language or key binding after a change (about 100 components call such a reader, directly or through a helper).
 * A function the compiler cannot prove safe stays uncompiled (`panicThreshold: "none"`). `REACT_COMPILER_LOG=1` prints each one as `file:line reason`.
 * Babel stays on 7: with Babel 8 the compiler 1.0 bails on every destructured prop default.
 */
export function reactCompiler() {
  const log = process.env.REACT_COMPILER_LOG === "1";
  return babel({
    presets: [
      reactCompilerPreset({
        compilationMode: "annotation",
        panicThreshold: "none",
        logger: log
          ? {
              logEvent(file, e) {
                if (e.kind === "CompileError") console.warn(`[react-compiler] ${file}:${e.fnLoc?.start.line ?? "?"} ${e.detail.reason}`);
                else if (e.kind === "PipelineError") console.warn(`[react-compiler] ${file}:${e.fnLoc?.start.line ?? "?"} ${e.data}`);
              },
            }
          : null,
      }),
    ],
  });
}
