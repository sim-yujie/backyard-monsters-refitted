import { describe, expect, it } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import { ownYardTarget } from "@/game/attack/ownYardTarget";
import { readHatchYard } from "./hatchPlan";
import { infernoHatchOf } from "./hccInferno";
import { carriedInfernoAcademy, surfaceAcademy } from "./infernoOnSurface";
import { juiceLevel } from "./juice";

/** A surface yard's load as the server answers it (desk inferno-ranks1, 15 Dec 2026). */
const saveOf = (fields: Record<string, unknown>): BaseLoadResponse =>
  ({ error: 0, currenttime: 2_000_000, baseid: "1001", ...fields }) as unknown as BaseLoadResponse;

/** Before the Descent: an Inferno yard with a trained, ranked Spurtz, and no `infernohatch`. */
const BEFORE_DESCENT = {
  type: "main",
  academy: { C6: { level: 4, powerup: 1 } },
  infernoacademy: { IC1: { level: 4, powerup: 2 } },
  buildingdata: { "5": { id: 5, t: 22, l: 1, X: 0, Y: 0, m: { IC1: 3, C6: 1 } } },
  champion: [],
};

describe("surfaceAcademy: the Inferno monsters' carried levels and ranks", () => {
  it("lays the Inferno yard's entries over the main academy, Inferno monsters only", () => {
    const save = saveOf({ ...BEFORE_DESCENT, infernoacademy: { IC1: { level: 4, powerup: 2 }, C6: { level: 6 } } });
    expect(surfaceAcademy(save)).toEqual({ C6: { level: 4, powerup: 1 }, IC1: { level: 4, powerup: 2 } });
  });

  it("reads on an outpost too (its defence reads the owner's Inferno yard), never on the Inferno yard", () => {
    expect(carriedInfernoAcademy(saveOf({ ...BEFORE_DESCENT, type: "outpost" }))).toEqual({
      IC1: { level: 4, powerup: 2 },
    });
    const inferno = saveOf({ ...BEFORE_DESCENT, type: "inferno", academy: { IC1: { level: 2 } } });
    expect(surfaceAcademy(inferno)).toEqual({ IC1: { level: 2 } });
  });

  it("with no Inferno yard is the save's own academy", () => {
    const { infernoacademy: _none, ...plain } = BEFORE_DESCENT;
    const save = saveOf(plain);
    expect(surfaceAcademy(save)).toBe(save.academy);
  });
});

describe("before the Descent the client reads the Inferno levels and ranks the server defends with", () => {
  it("no HCC Inferno roster yet", () => {
    expect(infernoHatchOf(saveOf(BEFORE_DESCENT))).toEqual({});
  });

  it("own-yard practice: the bunker's Spurtz defend at Inferno level 4 with rank 2", () => {
    const target = ownYardTarget(saveOf(BEFORE_DESCENT), {
      monsters: {},
      levels: {},
      champions: [],
      flingerLevel: 0,
      catapultLevel: 0,
      sources: [],
      siege: null,
      resources: null,
    });
    const forces = (target.load as { defenderforces?: { defenderLevels?: unknown; defenderRanks?: unknown } })
      .defenderforces;
    expect(forces?.defenderLevels).toEqual({ C6: 4, IC1: 4 });
    expect(forces?.defenderRanks).toEqual({ C6: 1, IC1: 2 });
  });

  it("the HCC and hatcheries read the Inferno level", () => {
    expect(readHatchYard(saveOf(BEFORE_DESCENT), 2_000_000).levels).toMatchObject({ C6: 4, IC1: 4 });
  });

  it("the Juicer pays an Inferno monster at its Inferno level, as the server's juice does", () => {
    expect(juiceLevel(saveOf(BEFORE_DESCENT), "IC1")).toBe(4);
    expect(juiceLevel(saveOf(BEFORE_DESCENT), "IC2")).toBe(1);
  });
});
