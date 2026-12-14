import { quality, type Quality } from "@/game/quality";
import { lowerQuality } from "@/game/safeMode";
import { smoothYardCap } from "./smoothMarks";

/**
 * The level the yard's own look is drawn at (its living yard, its snow): the Quality, and Low at
 * once when the smoothness guard took its yard Low step (patch 11.6, `smoothMarks.ts`), before the
 * next page load holds the whole game's Quality there.
 */
export const yardLookQuality = (): Quality => lowerQuality(quality(), smoothYardCap());
