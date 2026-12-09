// Dumps the 43 yards with their snowflake points (the "seal" layout) for the guide pictures: bun yards.ts > yards.json
import { WASTELAND_SLOTS } from "../../server/src/game-data/events/wastelandMap.ts";
import { yardPoint } from "../../web/src/game/wasteland/wastelandMap.ts";
const yards = WASTELAND_SLOTS.map((s) => ({
  baseid: s.baseid, ring: s.ring, arm: s.arm, place: s.place, kind: s.kind,
  fedBy: s.fedBy.map((i) => WASTELAND_SLOTS[i]!.baseid),
  point: yardPoint({ ring: s.ring, arm: s.arm, place: s.place }, "seal"),
}));
console.log(JSON.stringify(yards));
