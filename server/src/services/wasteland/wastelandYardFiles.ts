import { mkdir, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { WASTELAND_SLOTS, type WastelandSlot } from "../../game-data/events/wastelandMap.js";
import { WASTELAND_YARD_FOLDER, type WastelandYard } from "../../game-data/events/wastelandYardTypes.js";

/**
 * Writes the Frozen Wasteland's yard files (`game-data/events/wasteland-yards/`):
 * one `yard-NN.ts` per yard and the folder's `index.ts`. Used by the tribe
 * yard editor's Wasteland mode (`controllers/tribeEditor/wastelandEditor.ts`)
 * and by the import of live yards (`scripts/wasteland/importLiveYards.ts`).
 */

/** The folder `wasteland-yards/` lives in; `WASTELAND_EDITOR_DATA_DIR` moves it (tests). */
export const wastelandDataDir = (env: Record<string, string | undefined> = process.env): string =>
  env.WASTELAND_EDITOR_DATA_DIR ?? fileURLToPath(new URL("../../game-data/events/", import.meta.url));

const RING_NAME = ["Outer leaf", "Outer junction", "Inner leaf", "Inner junction", "Ice Throne"] as const;

/** What a slot is called: "Outer leaf 2, arm 3", "Outer junction, arm 1", "Ice Throne". */
export const slotName = (slot: Pick<WastelandSlot, "ring" | "arm" | "place">): string => {
  const ring = RING_NAME[slot.ring] ?? `Ring ${slot.ring}`;
  if (slot.arm === null) return ring;
  const several = slot.ring === 0 || slot.ring === 2;
  return `${ring}${several ? ` ${slot.place + 1}` : ""}, arm ${slot.arm + 1}`;
};

/** The slot of Wasteland yard `n` (1-43), or undefined. */
export const slotOfYard = (n: number): WastelandSlot | undefined => WASTELAND_SLOTS[n - 1];

const pad = (n: number): string => String(n).padStart(2, "0");

export const wastelandFileName = (n: number): string => `yard-${pad(n)}.ts`;

/** One building per line: 43 files of up to ~600 buildings stay short to read and to diff. */
const buildingLines = (yard: WastelandYard): string =>
  Object.entries(yard.buildingdata)
    .map(([key, building]) => `    ${JSON.stringify(key)}: ${JSON.stringify(building)},`)
    .join("\n");

/** The source of one yard's file. */
export const wastelandYardSource = (yard: WastelandYard): string => {
  const slot = slotOfYard(yard.n);
  const where = slot ? `${slotName(slot)} (base id ${slot.baseid}, toughness ${slot.toughness})` : `yard ${yard.n}`;
  return `import type { WastelandYard } from "../wastelandYardTypes.js";

/**
 * Frozen Wasteland yard ${yard.n}: ${where}.
 * Saved by the tribe yard editor's Wasteland mode (\`controllers/tribeEditor/wastelandEditor.ts\`);
 * open it there to change it rather than editing this file by hand.
 */
export const wastelandYard: WastelandYard = {
  n: ${yard.n},
  label: ${JSON.stringify(yard.label)},
  from: ${JSON.stringify(yard.from)},
  savedAt: ${JSON.stringify(yard.savedAt)},
  buildingdata: {
${buildingLines(yard)}
  },
};
`;
};

/** The source of the folder's `index.ts`, listing these yard numbers. */
export const wastelandIndexSource = (numbers: number[]): string => {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const imports = sorted.map((n) => `import { wastelandYard as yard${pad(n)} } from "./yard-${pad(n)}.js";`).join("\n");
  const entries = sorted.map((n) => `  ${n}: yard${pad(n)},`).join("\n");
  return `import type { WastelandYard } from "../wastelandYardTypes.js";
${imports ? `${imports}\n` : ""}
/**
 * Every Frozen Wasteland yard saved, by number (written by
 * \`controllers/tribeEditor/wastelandEditor.ts\` and \`scripts/wasteland/importLiveYards.ts\`;
 * read by \`../wastelandYards.ts\`). One file per yard, \`yard-NN.ts\`, beside this one.
 */
export const wastelandYardFiles: Readonly<Record<number, WastelandYard>> = {${entries ? `\n${entries}\n` : ""}};
`;
};

/** Writes the yard's file, then the folder's index (every `yard-NN.ts` there). Returns the yard's file. */
export const writeWastelandYard = async (yard: WastelandYard, root: string = wastelandDataDir()): Promise<string> => {
  const dir = path.join(root, WASTELAND_YARD_FOLDER);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, wastelandFileName(yard.n));
  await writeFile(file, wastelandYardSource(yard), "utf8");
  const numbers = (await readdir(dir))
    .map((name) => /^yard-(\d+)\.ts$/.exec(name)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);
  await writeFile(path.join(dir, "index.ts"), wastelandIndexSource(numbers), "utf8");
  return file;
};
