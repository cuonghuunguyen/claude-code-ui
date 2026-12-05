// Replaces usePanelAsk (panel-ask-react.ts). Call during component init; `fn` is read at each ask.
import { onPanelAsk, type Handler, type PanelAskKind } from "@web/panel-ask.ts";

export function panelAsk<K extends PanelAskKind>(kind: () => K, fn: Handler<K>) {
  $effect(() => onPanelAsk(kind(), (a) => fn(a)));
}
