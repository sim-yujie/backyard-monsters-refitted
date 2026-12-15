import { academyLevel } from "@/game/monsters/housing";
import { juicerProblemText, juicerStatus } from "@/game/monsters/juice";
import { announceJuiced } from "@/game/monsters/juiceNews";
import { hatchCost } from "@/game/monsters/monsterCatalogue";
import { monsterRealmOf } from "@/game/monsters/realm";
import { actionKey, type YardActionResult, type YardStore } from "@/game/yard/YardStore";
import { post } from "./http";
import type { YardResponse } from "./types";
import { yardBody, type YardRefusal } from "./yard";

/**
 * The Monster Juicer's yard route (`docs/design/yard-buildings.md` §7.3; wire
 * contract in `docs/server-api.md` "Yard actions"):
 *
 *   POST /api/:apiVersion/bm/yard/juice   monsters (JSON {id: count})
 *
 * Juices housed monsters for `ceil(cResource × rate)` goo each, clamped to the
 * goo cap. Juicing out of a bunker is `bunker/remove` (`yardBunker.ts`).
 */

const JUICE_PATH = "/api/:apiVersion/bm/yard/juice";

/** `report` of `juice`. */
export interface JuiceReport {
  /** Monsters juiced, by id. */
  juiced: Record<string, number>;
  /** Goo that landed in storage. */
  goo: number;
  /** Goo the storage cap turned away. */
  lost: number;
  /** Magma that landed in the Inferno purse, from Inferno monsters juiced on the main yard or an outpost. */
  magma?: number;
  /** Magma the Inferno cap turned away. */
  magmaLost?: number;
  /** The Juicer's rate that applied. */
  rate: number;
}

/**
 * Juices `monsters` out of housing. Refusals: `mapRoom3`,
 * 400 `badRequest`, `noJuicer`, `busy`, `damaged`,
 * `notEnough { monster, have, need }`.
 */
export const juiceMonsters = (
  monsters: Readonly<Record<string, number>>,
  baseid?: string,
): Promise<YardResponse<JuiceReport>> =>
  post<YardResponse<JuiceReport>>(
    JUICE_PATH,
    yardBody({ monsters: JSON.stringify(monsters) }, baseid),
  );

export interface JuiceApi {
  juice: typeof juiceMonsters;
}

export const juiceApi: JuiceApi = { juice: juiceMonsters };

/** The queue key, for `store.isRunning`. */
export const JUICE_KEY = actionKey("juice", "housing");

export interface JuiceActions {
  /** Juices the selection. Refused locally when the Juicer cannot work or housing holds fewer. */
  juice(monsters: Readonly<Record<string, number>>): Promise<YardActionResult<JuiceReport>>;
}

const refuse = (reason: string, message: string, detail: Record<string, unknown> = {}): YardRefusal => ({
  reason,
  message,
  detail,
  local: true,
});

/**
 * The juice route through `store.run`, so it queues behind any request in
 * flight and re-checks, against the state the answer ahead of it left, that
 * the Juicer still works and the monsters are still there (T4).
 */
export const juiceActions = (store: YardStore, api: JuiceApi = juiceApi): JuiceActions => ({
  juice: async (monsters) => {
    // The Juicer and the hatch costs as they were when the request went out.
    const seen: { juicer: { id: number; level: number; rate: number } | null } = { juicer: null };
    const costs: Record<string, number> = {};
    const result = await store.run({
      key: JUICE_KEY,
      check: (reader) => {
        const status = juicerStatus(reader.save);
        if (!status.ok) {
          const reason =
            status.problem === "building" || status.problem === "upgrading" ? "busy" : status.problem;
          return refuse(reason, juicerProblemText(status.problem, monsterRealmOf(reader.kind)));
        }
        const entries = Object.entries(monsters).filter(([, n]) => n > 0);
        if (entries.length === 0) return refuse("badRequest", "Pick at least one monster to juice.");
        for (const [monster, need] of entries) {
          const have = Number(reader.save.monsters?.housed?.[monster] ?? 0);
          if (need > have) {
            return refuse("notEnough", "You do not have that many of that monster housed.", {
              monster,
              have,
              need,
            });
          }
        }
        seen.juicer = { id: status.id, level: status.level, rate: status.rate };
        for (const [monster] of entries) {
          costs[monster] = hatchCost(monster, academyLevel(reader.save.academy, monster)) ?? 0;
        }
        return null;
      },
      send: (_api, ...yard) => api.juice(monsters, ...yard),
    });
    // Drawing only: the yard walks the juiced monsters into the Juicer (`juicerShow.ts`).
    if (result.ok && seen.juicer) {
      const { id, level, rate } = seen.juicer;
      announceJuiced({ juicer: id, level, monsters: result.report.juiced, hatchCost: costs, rate });
    }
    return result;
  },
});
