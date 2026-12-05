import { useEffect, useRef, useState } from "react";
import { nextRevealLength } from "./smooth.ts";

/** Returns the prefix of `text` to show now. Text that was never streamed is shown at once. */
export function useSmoothText(text: string, streaming: boolean): string {
  const [shown, setShown] = useState(streaming ? 0 : text.length);
  const shownRef = useRef(shown);
  const animate = useRef(streaming);
  if (streaming) animate.current = true;

  useEffect(() => {
    if (!animate.current) return void setShown((shownRef.current = text.length));
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      shownRef.current = nextRevealLength(shownRef.current, text.length, now - last);
      last = now;
      setShown(shownRef.current);
      if (shownRef.current < text.length) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text]);

  return text.slice(0, shown);
}
