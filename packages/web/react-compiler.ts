import babel from "@rolldown/plugin-babel";
import { reactCompilerPreset } from "@vitejs/plugin-react";

/**
 * React Compiler (Babel plugin, stable 1.0) for the Vite build and the Vitest web project, so both transform the same way.
 * A function the compiler cannot prove safe stays uncompiled (`panicThreshold: "none"`). `REACT_COMPILER_LOG=1` prints each one as `file:line reason`.
 * Babel stays on 7: with Babel 8 the compiler 1.0 bails on every destructured prop default.
 */
export function reactCompiler() {
  const log = process.env.REACT_COMPILER_LOG === "1";
  return babel({
    presets: [
      reactCompilerPreset({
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
