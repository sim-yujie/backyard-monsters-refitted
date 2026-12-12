/**
 * Drafts the pit's floors 1-10 as Gauntlet yards (beta 12, helper pit-core,
 * 12 Dec 2026) through the Inferno yard editor itself: each floor is sent to
 * the editor's "Save as Gauntlet yard N" route
 * (`POST /api/v1/dev/tribe-editor/inferno/save`,
 * `controllers/tribeEditor/infernoEditor.ts`), which writes
 * `src/game-data/tribes/inferno/gauntlet/yard-NN.ts`.
 *
 * These are DRAFTS with rising difficulty for the owner to open in the
 * editor, change and save again; once the owner has saved a floor, do not
 * run this again (it would overwrite it).
 *
 * Needs a local server with the editor on (`TRIBE_EDITOR=on`, `ENV=local`)
 * and a signed-in player's token:
 *
 *   EDITOR_URL=http://localhost:3581 EDITOR_TOKEN=<token> bun scripts/draftPitFloors.ts [floor ...]
 */

type Building = { X: number; Y: number; t: number; l?: number; id: number };

const UNDER_HALL = 14;
const COMPOUND = 128;
const SHARPSHOOTER = 21;
const BLAST = 130;
const QUAKE = 129;
const MAGMA = 132;
const WALL = 17;
const TRAP = 24;
const POD = 6;
const HARVESTERS = [1, 2, 3, 4];

const SIZE: Record<number, number> = { 14: 160, 128: 160, 21: 70, 130: 70, 129: 70, 132: 70, 17: 20, 24: 20, 6: 80, 1: 70, 2: 70, 3: 70, 4: 70 };

/** One floor's recipe: what it is built like, and its layout's shape. */
interface Floor {
  readonly n: number;
  readonly label: string;
  readonly hall: number;
  readonly sharpshooter: readonly number[];
  readonly blast: readonly number[];
  readonly quake: readonly number[];
  readonly magma: readonly number[];
  readonly walls: number;
  readonly wallLevel: number;
  readonly traps: number;
  readonly compound: number;
  readonly defenders: Readonly<Record<string, number>>;
  readonly defenderLevel: number;
  /** Rotates the layout a little each floor so no two look alike, degrees. */
  readonly turn: number;
  /** "core": one wall ring round the hall; "rings": core + outer; "cross": walls as four arms. */
  readonly shape: "open" | "core" | "rings" | "cross";
}

const L = (count: number, level: number): number[] => Array.from({ length: count }, () => level);

/** The ladder: "built like" from a light UH2 yard to a full UH4 yard with a strong garrison (draft §7). */
export const FLOORS: readonly Floor[] = [
  { n: 1, label: "Floor 1 - UH2 light", hall: 2, sharpshooter: L(2, 2), blast: L(2, 1), quake: [], magma: [], walls: 28, wallLevel: 1, traps: 4, compound: 0, defenders: {}, defenderLevel: 1, turn: 0, shape: "open" },
  { n: 2, label: "Floor 2 - UH2", hall: 2, sharpshooter: L(3, 2), blast: L(3, 2), quake: [], magma: [], walls: 30, wallLevel: 1, traps: 8, compound: 1, defenders: { IC1: 6 }, defenderLevel: 1, turn: 20, shape: "core" },
  { n: 3, label: "Floor 3 - UH3 light", hall: 3, sharpshooter: L(3, 3), blast: L(3, 2), quake: L(1, 1), magma: [], walls: 45, wallLevel: 1, traps: 10, compound: 2, defenders: { IC1: 8, IC2: 3 }, defenderLevel: 1, turn: 40, shape: "cross" },
  { n: 4, label: "Floor 4 - UH3", hall: 3, sharpshooter: L(3, 3), blast: L(3, 3), quake: L(2, 1), magma: L(1, 1), walls: 60, wallLevel: 1, traps: 15, compound: 2, defenders: { IC1: 10, IC2: 4 }, defenderLevel: 2, turn: 10, shape: "core" },
  { n: 5, label: "Floor 5 - UH3 full", hall: 3, sharpshooter: L(3, 3), blast: L(3, 3), quake: L(2, 1), magma: L(1, 1), walls: 60, wallLevel: 2, traps: 15, compound: 3, defenders: { IC1: 12, IC2: 6, IC3: 3 }, defenderLevel: 2, turn: 30, shape: "rings" },
  { n: 6, label: "Floor 6 - UH4 light", hall: 4, sharpshooter: L(4, 4), blast: L(3, 4), quake: L(2, 2), magma: L(1, 2), walls: 90, wallLevel: 2, traps: 18, compound: 3, defenders: { IC2: 8, IC3: 4 }, defenderLevel: 2, turn: 0, shape: "rings" },
  { n: 7, label: "Floor 7 - UH4", hall: 4, sharpshooter: L(4, 4), blast: L(4, 4), quake: L(2, 2), magma: L(2, 2), walls: 120, wallLevel: 2, traps: 20, compound: 4, defenders: { IC3: 6, IC4: 4 }, defenderLevel: 2, turn: 15, shape: "rings" },
  { n: 8, label: "Floor 8 - UH4 strong", hall: 4, sharpshooter: L(4, 5), blast: L(4, 4), quake: L(2, 3), magma: L(2, 2), walls: 120, wallLevel: 2, traps: 20, compound: 4, defenders: { IC3: 6, IC4: 4, IC5: 2 }, defenderLevel: 3, turn: 35, shape: "core" },
  { n: 9, label: "Floor 9 - UH4 max", hall: 4, sharpshooter: L(4, 5), blast: L(4, 5), quake: L(2, 3), magma: L(2, 3), walls: 120, wallLevel: 3, traps: 20, compound: 4, defenders: { IC4: 6, IC5: 3, IC7: 2 }, defenderLevel: 3, turn: 5, shape: "rings" },
  { n: 10, label: "Floor 10 - UH4 max, boss garrison", hall: 4, sharpshooter: L(4, 5), blast: L(4, 5), quake: L(2, 3), magma: L(2, 3), walls: 120, wallLevel: 3, traps: 20, compound: 4, defenders: { IC5: 4, IC6: 4, IC7: 3, IC8: 1 }, defenderLevel: 3, turn: 25, shape: "rings" },
];

const snap = (value: number): number => Math.round(value / 5) * 5;

/** Builds one floor's buildings: the hall in the middle, towers in rings, walls, traps, and loot outside. */
export const layoutOf = (floor: Floor): Building[] => {
  const out: Building[] = [];
  const taken: { x: number; y: number; s: number }[] = [];
  let id = 0;
  const free = (x: number, y: number, s: number, pad = 0): boolean =>
    taken.every((b) => x + s + pad <= b.x || b.x + b.s + pad <= x || y + s + pad <= b.y || b.y + b.s + pad <= y);
  const put = (t: number, cx: number, cy: number, level?: number, pad = 5): boolean => {
    const s = SIZE[t]!;
    const x = snap(cx - s / 2);
    const y = snap(cy - s / 2);
    if (!free(x, y, s, pad)) return false;
    taken.push({ x, y, s });
    out.push({ X: x, Y: y, t, ...(level !== undefined ? { l: level } : {}), id: id++ });
    return true;
  };
  /** Puts it at the first free spot near (cx, cy), spiralling out. */
  const near = (t: number, cx: number, cy: number, level?: number, pad = 5): void => {
    for (let r = 0; r < 600; r += 10) {
      for (let a = 0; a < 360; a += r === 0 ? 360 : 20) {
        const rad = (a * Math.PI) / 180;
        if (put(t, cx + r * Math.cos(rad), cy + r * Math.sin(rad), level, pad)) return;
      }
    }
    throw new Error(`No room for type ${t} on floor ${floor.n}`);
  };
  const polar = (radius: number, degrees: number) => {
    const rad = ((degrees + floor.turn) * Math.PI) / 180;
    return { x: radius * Math.cos(rad), y: radius * Math.sin(rad) };
  };

  put(UNDER_HALL, 0, 0, floor.hall, 0);
  // Walls first, so towers and traps go round them.
  const ring = (half: number, count: number) => {
    // Square ring of blocks at +-half, the segments centred on each side's middle.
    const perSide = Math.floor(count / 4);
    const extra = count - perSide * 4;
    for (let side = 0; side < 4; side++) {
      const length = perSide + (side < extra ? 1 : 0);
      for (let k = 0; k < length; k++) {
        const along = (k - (length - 1) / 2) * 20;
        const [x, y] =
          side === 0 ? [along, -half] : side === 1 ? [half, along] : side === 2 ? [along, half] : [-half, along];
        put(WALL, x, y, floor.wallLevel, 0);
      }
    }
  };
  if (floor.shape === "core") ring(130, floor.walls);
  if (floor.shape === "rings") {
    const inner = Math.min(floor.walls, 52);
    ring(130, inner);
    ring(330, floor.walls - inner);
  }
  if (floor.shape === "cross") {
    // Four arms out from the hall, between the towers.
    const perArm = Math.floor(floor.walls / 4);
    for (let arm = 0; arm < 4; arm++) {
      for (let k = 0; k < perArm; k++) {
        const p = polar(120 + k * 20, 45 + arm * 90);
        put(WALL, p.x, p.y, floor.wallLevel, 0);
      }
    }
  }
  if (floor.shape === "open") {
    // Short walls in front of each tower: placed after the towers below.
  }

  // The Compound beside the hall, inside the walls when there are any.
  if (floor.compound > 0) {
    const p = polar(floor.shape === "rings" ? 230 : 250, 180);
    near(COMPOUND, p.x, p.y, floor.compound);
  }
  // Quake and Magma close to the core; Sharpshooters and Blasts in a ring.
  const inner = [...floor.quake.map((l) => [QUAKE, l]), ...floor.magma.map((l) => [MAGMA, l])];
  inner.forEach(([t, l], i) => {
    const p = polar(200, 60 + (i * 360) / Math.max(1, inner.length));
    near(t!, p.x, p.y, l);
  });
  const outer = [
    ...floor.sharpshooter.map((l) => [SHARPSHOOTER, l]),
    ...floor.blast.map((l) => [BLAST, l]),
  ];
  // Sharpshooters and Blasts alternate round the ring.
  const ordered: number[][] = [];
  const ss = outer.filter(([t]) => t === SHARPSHOOTER);
  const bl = outer.filter(([t]) => t === BLAST);
  for (let i = 0; i < Math.max(ss.length, bl.length); i++) {
    if (ss[i]) ordered.push(ss[i]!);
    if (bl[i]) ordered.push(bl[i]!);
  }
  ordered.forEach(([t, l], i) => {
    const p = polar(floor.shape === "rings" ? 255 : 290, (i * 360) / ordered.length);
    near(t!, p.x, p.y, l);
  });
  if (floor.shape === "open") {
    // A short wall arc in front of every tower.
    const perTower = Math.floor(floor.walls / ordered.length);
    ordered.forEach((_, i) => {
      for (let k = 0; k < perTower; k++) {
        const p = polar(360, (i * 360) / ordered.length + (k - (perTower - 1) / 2) * 3.5);
        put(WALL, p.x, p.y, floor.wallLevel, 0);
      }
    });
  }
  // Traps on the ways in, outside the tower ring.
  for (let i = 0; i < floor.traps; i++) {
    const p = polar(floor.shape === "rings" ? 400 : 380, (i * 360) / floor.traps + 9);
    near(TRAP, p.x, p.y, 1, 0);
  }
  // Loot outside: a Pod per hall level and the four harvesters.
  const loot = [...Array.from({ length: Math.max(2, floor.hall) }, () => POD), ...HARVESTERS];
  loot.forEach((t, i) => {
    const p = polar(500, (i * 360) / loot.length + 22);
    near(t, p.x, p.y, Math.max(1, floor.hall - 1));
  });
  return out;
};

const url = process.env.EDITOR_URL ?? "http://localhost:3001";
const token = process.env.EDITOR_TOKEN;
if (!token) throw new Error("Set EDITOR_TOKEN to a signed-in player's token.");
const pick = process.argv.slice(2).map(Number).filter((n) => n >= 1);
for (const floor of FLOORS) {
  if (pick.length > 0 && !pick.includes(floor.n)) continue;
  const buildings = layoutOf(floor);
  const academy = Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [`IC${i + 1}`, { level: `IC${i + 1}` in floor.defenders ? floor.defenderLevel : 1 }])
  );
  const response = await fetch(`${url}/api/v1/dev/tribe-editor/inferno/save`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({
      slot: "gauntlet",
      n: floor.n,
      label: floor.label,
      from: "blank",
      overwrite: true,
      buildingdata: Object.fromEntries(buildings.map((b) => [String(b.id), b])),
      monsters: floor.defenders,
      academy,
    }),
  });
  const answer = (await response.json()) as { error?: unknown; file?: string };
  if (!response.ok) throw new Error(`Floor ${floor.n}: ${response.status} ${JSON.stringify(answer.error)}`);
  const count = (t: number) => buildings.filter((b) => b.t === t).length;
  const towers = count(SHARPSHOOTER) + count(BLAST) + count(QUAKE) + count(MAGMA);
  console.log(`Floor ${floor.n}: ${buildings.length} buildings, ${towers} towers, ${count(WALL)} walls, ${count(TRAP)} traps -> ${answer.file}`);
  // The save writes its file after answering; a `--watch` server restarts on it.
  await new Promise((resolve) => setTimeout(resolve, 1500));
}
