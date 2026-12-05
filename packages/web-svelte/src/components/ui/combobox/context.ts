import { getContext, setContext } from "svelte";

export type ComboboxCtx = { readonly value: string; trigger: HTMLElement | null };
export type ItemCtx = { readonly selected: boolean };
const ROOT = Symbol("combobox");
const ITEM = Symbol("combobox-item");
export const setRoot = (c: ComboboxCtx) => setContext(ROOT, c);
export const getRoot = () => getContext<ComboboxCtx | undefined>(ROOT);
export const setItem = (c: ItemCtx) => setContext(ITEM, c);
export const getItem = () => getContext<ItemCtx | undefined>(ITEM);
