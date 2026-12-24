import { postJson } from "./http";
import type { TrojanApi, TrojanSpringResponse } from "./trojan";

/**
 * Unwrapping the Christmas present (beta 13,
 * `docs/design/christmas-present.md`): the Trojan Horse's call on its own
 * route, answered and finished the same way (`api/trojan.ts`).
 *
 *   POST /api/:apiVersion/bm/raid/gift
 */
const GIFT_UNWRAP_PATH = "/api/:apiVersion/bm/raid/gift";

export const unwrapGift = (): Promise<TrojanSpringResponse> => postJson<TrojanSpringResponse>(GIFT_UNWRAP_PATH);

export const giftApi: TrojanApi = { spring: unwrapGift };
