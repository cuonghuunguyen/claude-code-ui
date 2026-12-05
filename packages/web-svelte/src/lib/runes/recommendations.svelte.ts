// Replaces useRecommendationsOn (recommendations-react.ts).
import { recommendationsOn as get, subscribeRecommendations } from "@web/recommendations.ts";
import { external } from "../external.svelte.ts";

export const recommendationsOn = () => external(subscribeRecommendations, get);
