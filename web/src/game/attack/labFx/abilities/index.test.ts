import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { INFERNO_LAB_ABILITIES, LAB_ABILITIES, monsterEntry } from "@/game/monsters/monsterCatalogue";
import { LAB_FX_TAKES, addsLight, labFxSheetFile } from "../kit";
import { LAB_FX_ABILITIES } from ".";

/**
 * The table of every Lab ability's effect, and the checks every ability's
 * kit must pass, whoever builds it: its sheet is on disk with every cell it
 * uses, and take B's style rules (`docs/labfx-style-b.md`) hold.
 */

const SHEETS = resolve(__dirname, "../../../../../../server/public/assets/fx/labfx");

describe("the Lab effects table", () => {
  it("lists all 23 Lab abilities once, by their monster's id, with the catalogue's names", () => {
    const ids = [...LAB_ABILITIES, ...INFERNO_LAB_ABILITIES].map((ability) => ability.id);
    expect(LAB_FX_ABILITIES.map((entry) => entry.id).sort()).toEqual([...ids].sort());
    expect(ids).toHaveLength(23);
    for (const ability of [...LAB_ABILITIES, ...INFERNO_LAB_ABILITIES]) {
      const entry = LAB_FX_ABILITIES.find((one) => one.id === ability.id)!;
      expect(entry.name).toBe(ability.name);
      expect(entry.monster).toBe(monsterEntry(ability.id)?.name);
    }
  });

  it("takes A and C are the pilot's, Fink and Bandito only", () => {
    for (const take of ["a", "c"] as const) {
      expect(LAB_FX_ABILITIES.filter((entry) => entry.kit(take)).map((entry) => entry.id)).toEqual(["C4", "C7"]);
    }
  });
});

describe("every ability's kit", () => {
  const kits = LAB_FX_ABILITIES.flatMap((entry) =>
    LAB_FX_TAKES.flatMap((take) => {
      const kit = entry.kit(take);
      return kit ? [{ entry, take, kit }] : [];
    }),
  );

  it("has its sheet on disk, every look it needs", () => {
    expect(kits.length).toBeGreaterThanOrEqual(6);
    for (const { entry, take, kit } of kits) {
      for (const classic of [false, true]) {
        const file = labFxSheetFile(take, entry.id, kit.sheet, classic);
        expect(existsSync(resolve(SHEETS, file)), file).toBe(true);
      }
    }
  });

  it("names every cell its pieces use, each with its reach measured", () => {
    for (const { entry, kit } of kits) {
      for (const piece of kit.pieces ?? []) expect(kit.sheet.cells, entry.id).toContain(piece.cell);
      for (const cell of kit.sheet.cells) expect(kit.sheet.reach[cell], `${entry.id} ${cell}`).toBeGreaterThan(0);
    }
  });

  describe("take B's style", () => {
    const takeB = kits.filter(({ take }) => take === "b");

    it("Classic adds no light: a piece laid on as light is Modern's only", () => {
      expect(takeB.length).toBeGreaterThanOrEqual(2);
      for (const { entry, kit } of takeB) {
        for (const piece of kit.pieces ?? []) if (addsLight(piece)) expect(piece.look, `${entry.id} ${piece.cell}`).toBe("modern");
      }
    });

    it("every pale stroke has its dark ink copy under it, drawn first", () => {
      for (const { entry, kit } of takeB) {
        const pieces = kit.pieces ?? [];
        pieces.forEach((piece, index) => {
          if (!piece.light || piece.tint !== "core") return;
          const ink = pieces
            .slice(0, index)
            .find((one) => one.cell === piece.cell && one.tint === "ink" && one.from === piece.from && one.low === piece.low);
          expect(ink, `${entry.id} ${piece.cell}`).toBeDefined();
        });
      }
    });
  });
});
