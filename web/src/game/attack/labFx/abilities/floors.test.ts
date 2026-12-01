import { describe, expect, it } from "vitest";
import { burstPieces, planBurst, type BurstKit } from "../burst";
import { BOLT_B } from "./C3";
import { ICHI_B } from "./C6";
import { BRAIN_B } from "./C9";
import { CRABATRON_B } from "./C10";
import { MALPHUS_B } from "./IC3";
import { VALGOS_B } from "./IC4";
import { BALTHAZAR_B } from "./IC5";

/**
 * Batch 3's bursts read at 100% zoom (the lead, 1 Dec 2026): each kit's
 * floor piece is at least its floor wide on screen at 100%, while at 200%
 * the burst keeps its own size.
 */
const KITS: Record<string, BurstKit> = {
  C3: BOLT_B,
  C6: ICHI_B,
  C9: BRAIN_B,
  C10: CRABATRON_B,
  IC3: MALPHUS_B,
  IC4: VALGOS_B,
  IC5: BALTHAZAR_B,
};

describe("batch 3's size floors on screen", () => {
  for (const [id, kit] of Object.entries(KITS)) {
    it(`${id}: its ${kit.floor?.cell} at least ${kit.floor?.px} px wide on screen at 100%, its own size at 200%`, () => {
      expect(kit.floor).toBeDefined();
      for (const rank of [1, 2, 3]) {
        for (const classic of [false, true]) {
          // Only the moments that hold the floor piece (Bolt's landing, Valgos's crushed walls...).
          const moment = { ...kit, pieces: kit.pieces.filter((piece) => ((piece as { moment?: string }).moment ?? "") === ((kit.pieces.find((one) => one.cell === kit.floor!.cell) as { moment?: string }).moment ?? "")) };
          if (!burstPieces(moment, rank, false, classic).some((piece) => piece.cell === kit.floor!.cell)) continue;
          const widest = (zoom: number) =>
            Math.max(
              ...planBurst(moment, { from: { x: 0, y: 0 }, hit: { x: 30, y: 0 }, rank, classic, low: false, seed: 1, zoom })
                .upright.concat(planBurst(moment, { from: { x: 0, y: 0 }, hit: { x: 30, y: 0 }, rank, classic, low: false, seed: 1, zoom }).flat)
                .filter((spec) => spec.cell === kit.floor!.cell && !spec.add)
                .map((spec) => Math.max(spec.size0 ?? 0, spec.size1 ?? 0)),
            );
          expect(widest(1)).toBeGreaterThanOrEqual(kit.floor!.px - 1e-6);
          const native = Math.max(...burstPieces(moment, rank, false, classic).filter((piece) => piece.cell === kit.floor!.cell && piece.look === undefined).map((piece) => Math.max(...piece.size))) * [1, 1.08, 1.18][rank - 1]!;
          expect(widest(2)).toBeCloseTo(Math.max(native, kit.floor!.px / 2), 6);
        }
      }
    });
  }
});
