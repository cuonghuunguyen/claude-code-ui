import { useEffect, useRef } from "react";
import { onPanelAsk, type Handler, type PanelAskKind } from "./panel-ask.ts";

/** `onPanelAsk` for a component: the latest `fn` runs, the subscription lasts as long as the component. */
export function usePanelAsk<K extends PanelAskKind>(kind: K, fn: Handler<K>) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => onPanelAsk(kind, (a) => latest.current(a)), [kind]);
}
