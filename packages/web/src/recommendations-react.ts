import { useSyncExternalStore } from "react";
import { recommendationsOn, subscribeRecommendations } from "./recommendations.ts";

export const useRecommendationsOn = () => useSyncExternalStore(subscribeRecommendations, recommendationsOn, () => false);
