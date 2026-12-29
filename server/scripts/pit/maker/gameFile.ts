import { readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { DesignedYard } from "../../../src/game-data/tribes/inferno/designedYardTypes.js";
import { gauntletYards } from "../../../src/game-data/tribes/inferno/gauntlet/index.js";
import { molochTribes } from "../../../src/game-data/tribes/inferno/molochTribes.js";
import type { SaveData } from "../../../src/types/EntityData.js";
import { PLOT_STEPS, type PitBuilding, type PitYard } from "../yard.js";
import { DESIGNS } from "./ideas/index.js";

/**
 * A pit floor as the game keeps it, `gauntlet/yard-NN.ts`: the Inferno yard
 * editor's own file, so the editor opens it like one it saved. The editor's
 * module (`controllers/tribeEditor/infernoEditor.ts`) cannot be imported
 * outside the server, so its file's text is repeated here; the test holds the
 * two together.
 */
const DIR = fileURLToPath(new URL("../../../src/game-data/tribes/inferno/gauntlet/", import.meta.url));
const pad = (n: number): string => String(n).padStart(2, "0");

export const labelOf = (floor: number, design: string): string => `Floor ${floor} - ${design}`;
/** The idea of a floor already in the game, or null. */
export const savedIdea = (floor: number): string | null => {
  const design = gauntletYards[floor]?.label.split(" - ")[1] ?? "";
  return DESIGNS.get(design)?.idea.name ?? null;
};

export const gameYard = (yard: PitYard, design: string, savedAt: string): DesignedYard => ({
  slot: "gauntlet",
  n: yard.floor,
  label: labelOf(yard.floor, design),
  from: "blank",
  savedAt,
  yard: {
    ...structuredClone(molochTribes.find((one) => one.baseid === "201")!),
    baseid: "0",
    type: "iwm",
    name: "",
    buildingdata: Object.fromEntries(yard.buildings.map(([t, l, X, Y], id) => [String(id), { X, Y, t, ...(l > 1 && { l }), id }])),
    storedata: { ENL: { q: PLOT_STEPS } },
    buildinghealthdata: {},
    monsters: { ...yard.monsters },
    academy: Object.fromEntries(Object.entries(yard.academy).map(([id, level]) => [id, { level }])),
    lockerdata: {},
  } as unknown as SaveData,
});

/** Reads a game file back as a maker's yard, for the checks. A floor the owner saved in the editor under another label has no design to name. */
export const pitYardOf = ({ n, label, yard }: DesignedYard): PitYard => {
  const design = DESIGNS.get(label.split(" - ")[1] ?? "")?.design;
  const buildings = Object.values(yard.buildingdata as Record<string, { t: number; l?: number; X: number; Y: number }>).map(({ t, l, X, Y }): PitBuilding => [t, l ?? 1, X, Y]);
  return {
    floor: n,
    hall: buildings.find(([t]) => t === 14)?.[1] ?? 0,
    idea: design?.idea ?? label,
    answer: design?.answer ?? "Changed by hand.",
    seed: 1,
    monsters: yard.monsters as Record<string, number>,
    academy: Object.fromEntries(Object.entries(yard.academy as Record<string, { level: number }>).map(([id, { level }]) => [id, level])),
    buildings,
  };
};

export const fileSource = (yard: DesignedYard): string => `import type { DesignedYard } from "../designedYardTypes.js";

/**
 * Gauntlet yard ${yard.n}: ${yard.label}.
 * Saved by the Inferno yard editor (\`controllers/tribeEditor/infernoEditor.ts\`);
 * open it there to change it rather than editing this file by hand.
 */
export const designedYard: DesignedYard = ${JSON.stringify(yard, null, 2)};
`;

export const indexSource = (numbers: readonly number[]): string => `import type { DesignedYard } from "../designedYardTypes.js";
${numbers.map((n) => `import { designedYard as yard${pad(n)} } from "./yard-${pad(n)}.js";`).join("\n")}

/**
 * Every Gauntlet yard the Inferno yard editor saved, by number (written by
 * \`controllers/tribeEditor/infernoEditor.ts\`; read by \`../designedYards.ts\`).
 * One file per yard, \`yard-NN.ts\`, beside this one.
 */
export const gauntletYards: Readonly<Record<number, DesignedYard>> = {
${numbers.map((n) => `  ${n}: yard${pad(n)},`).join("\n")}
};
`;

/** Writes the floor's file and the folder's index; returns the file. */
export const writeGameFile = (yard: PitYard, design: string): string => {
  const file = `${DIR}yard-${pad(yard.floor)}.ts`;
  writeFileSync(file, fileSource(gameYard(yard, design, new Date().toISOString())));
  const numbers = readdirSync(DIR).flatMap((name) => /^yard-(\d+)\.ts$/.exec(name)?.[1] ?? []).map(Number).sort((a, b) => a - b);
  writeFileSync(`${DIR}index.ts`, indexSource(numbers));
  return file;
};
