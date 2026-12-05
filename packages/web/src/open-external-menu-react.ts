import { createContext, useContext } from "react";
import type { OpenExternal } from "./open-external-menu.ts";

export const OpenExternalContext = createContext<OpenExternal | undefined>(undefined);
export const useOpenExternal = () => useContext(OpenExternalContext);
