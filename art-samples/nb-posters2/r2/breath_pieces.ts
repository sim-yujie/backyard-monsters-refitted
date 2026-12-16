// Dump Take C (the live Modern Korath breath) pieces at a few moments, for breath_still.py.
import { TAKE_C } from "../../../web/src/game/attack/breath/breath3dC";
const out: Record<string, unknown> = {};
for (const ageMs of [350, 500, 650, 800]) {
  out[String(ageMs)] = TAKE_C.pieces({ level: 6, mouth: { x: 0, y: 0 }, target: { x: 320, y: 120 }, ageMs, seed: 7, pace: TAKE_C.pace });
}
console.log(JSON.stringify(out));
