/**
 * Where each banner's subject is, for the HUD's name plate (owner, 27 Dec
 * 2026: "can the artwork fill the whole rectangle?"): the middle of its face,
 * from the painting's left and top, 0 to 1. The plate shows only the part of
 * the painting round it (`hudChip.css`), not the dark left the big card
 * writes the name on. `plateFaces.test.ts` keeps each far enough from the
 * painting's edges for that part to fill the plate.
 */
const PLATE_FACES: Readonly<Record<string, readonly [x: number, y: number]>> = {
  backyard: [0.735, 0.6],
  "moonlit-yard": [0.82, 0.4],
  "pokey-stampede": [0.78, 0.57],
  "frostmaws-throne": [0.74, 0.36],
  "swamp-tyrant": [0.765, 0.46],
  "krallens-hunt": [0.685, 0.52],
  "molten-fury": [0.69, 0.49],
  "last-wave": [0.72, 0.49],
  dominion: [0.745, 0.46],
  "snowed-in": [0.67, 0.42],
  "pumpkin-night": [0.825, 0.42],
  "turkey-run": [0.71, 0.52],
  "heap-kings-hall": [0.775, 0.4],
  "champions-cage": [0.8, 0.46],
  "land-baron": [0.74, 0.45],
  "into-the-fire": [0.705, 0.7],
  "golden-mushroom": [0.755, 0.42],
  "good-neighbours": [0.79, 0.34],
  "backyard-hero": [0.72, 0.34],
  "madness-king": [0.78, 0.44],
  warchief: [0.745, 0.25],
  "last-bastion": [0.81, 0.37],
  frostlord: [0.7, 0.32],
};

/** Where a painting keeps its subject by the banner spec: for a banner with no row above. */
const USUAL: readonly [number, number] = [0.76, 0.42];

export const plateFace = (id: string): readonly [x: number, y: number] => PLATE_FACES[id] ?? USUAL;
/** For the test: the banners with their own row. */
export const PLATE_FACE_IDS: readonly string[] = Object.keys(PLATE_FACES);
