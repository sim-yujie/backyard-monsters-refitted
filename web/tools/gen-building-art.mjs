/**
 * Regenerates `src/game/yard/buildingArtData.ts` from the Flash client's props
 * table.
 *
 *   cd web && node tools/gen-building-art.mjs
 *
 * The source of truth is `client/scripts/YARD_PROPS.as`, where every building
 * entry carries an `imageData` block: a `baseurl` folder plus one sub-object per
 * *image level* — the level at which the art changes, not every level the
 * building can reach. Each sub-object names the file and the pixel offset of the
 * bitmap's top-left corner relative to the building's isometric origin, for the
 * default, damaged and destroyed states.
 *
 * Display names come from the game's own English string table
 * (`server/public/gamestage/assets/archived/en.v612.txt`), because the props
 * table stores a `#b_key#` placeholder rather than a name. Both sections of
 * that file are searched, and the handful of types it predates are named from
 * `docs/specs/`; see `LATE_NAMES` below.
 *
 * Nothing here runs in the browser and nothing in the client imports it.
 */

import { closeSync, existsSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { spurtzLadder } from "./lib/spurtz.mjs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { UNDER_HALL, underHallHp } from "./lib/infernoYard.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");

const PROPS = resolve(repo, "client/scripts/YARD_PROPS.as");
const OUTPOST_PROPS = resolve(repo, "client/scripts/OUTPOST_YARD_PROPS.as");
const INFERNO_PROPS = resolve(repo, "client/scripts/INFERNOYARDPROPS.as");
const STRINGS = resolve(repo, "server/public/gamestage/assets/archived/en.v612.txt");
const OUT = resolve(here, "../src/game/yard/buildingArtData.ts");
const INFERNO_OUT = resolve(here, "../src/game/yard/buildingArtInfernoData.ts");
const MANIFEST = resolve(here, "../test/fixtures/building-art-files.json");
const ASSETS = resolve(repo, "server/public/assets");

/**
 * The props file, with `//` line comments stripped.
 *
 * Several entries keep dead image lines commented out — the Inferno Portal's
 * shadows for levels 1 to 4 are the clearest case (`YARD_PROPS.as:6832`, `:6836`,
 * `:6840`, `:6844`) — and reading those as live would put files on screen that
 * the game never draws. No string literal in this file contains `//`, so
 * stripping to end of line is safe. Line numbers are taken from the original
 * text, so citations still point at the right place.
 */
const original = readFileSync(PROPS, "utf8");
const source = original.replace(/\/\/[^\n]*/g, "");

/**
 * The English strings, both sections of them.
 *
 * The file has two: `core`, whose keys are wrapped in hashes — `#b_townhall#` —
 * and `game`, whose keys are bare. The props table's `"name"` is spelled either
 * way depending on the entry's vintage (`YARD_PROPS.as:3070` against `:4028`),
 * so both have to be searched or every decoration falls through to its key and
 * the yard shows "bdg_acorn" (issue #51).
 */
const language = JSON.parse(readFileSync(STRINGS, "utf8"));
const strings = { ...language.game, ...language.core };

/**
 * Names for the types added after the last archived string table.
 *
 * The seven Inferno and Map Room 3 buildings, and one decoration, carry a
 * `#key#` that neither section of `en.v612.txt` has, so there is nothing to
 * look up. The names are the game's own, recorded in
 * `docs/specs/base-building.md` §"Buildings outside Map Room 2" and
 * `docs/specs/combat.md` §"Towers"; without them the planner's Find panel
 * offers "bi_blackspurtzcannon".
 */
const LATE_NAMES = {
  "#b_siegefactory#": "Siege Factory",
  "#b_siegeworks#": "Siege Works",
  bdg_dave_trophy: "D.A.V.E. Trophy",
  "#bi_spurtzcannon#": "Spurtz Cannon",
  "#bi_blackspurtzcannon#": "Black Spurtz Cannon",
  "#b_stronghold#": "Stronghold",
  "#b_resourceop#": "Resource Outpost",
  "#b_opdefender#": "Outpost Defender",
};

/**
 * A key nothing names, made readable: prefix off, underscores to spaces, title
 * case. The same rule `buildingName` applies at run time, so a type added to
 * the props table before the strings catch up reads as words rather than as a
 * key.
 */
const prettify = (key) =>
  key
    .replaceAll("#", "")
    .replace(/^(?:bdg|bldg|bi|hwn|b)_/, "")
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

/** The display name for a props entry's `"name"`. */
const displayName = (key) => strings[key] ?? LATE_NAMES[key] ?? prettify(key);

/** Index of the matching `}` for the `{` at `open`. */
const matchBrace = (text, open) => {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      // Skip a string literal; AS3 has no escapes worth worrying about here.
      i = text.indexOf('"', i + 1);
      if (i < 0) break;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  throw new Error(`Unbalanced braces from ${open}`);
};

/**
 * Every `"imageData": { ... }` block in a comment-stripped props text, with the
 * id of the entry holding it. `file` is the name its citations use.
 */
const readBlocks = (source, file) => {
  const lineOf = (index) => source.slice(0, index).split("\n").length;
  const blocks = [];
  const marker = /"imageData"\s*:\s*\{/g;
  for (let hit = marker.exec(source); hit; hit = marker.exec(source)) {
    const open = hit.index + hit[0].length - 1;
    const close = matchBrace(source, open);
    const body = source.slice(open, close + 1);

    // The owning entry's fields all precede `imageData`; the nearest earlier
    // `"id":` is therefore this entry's.
    const before = source.slice(0, hit.index);
    const idHit = [...before.matchAll(/"id"\s*:\s*(\d+)/g)].pop();
    if (!idHit) continue;

    const nameHit = [...before.matchAll(/"name"\s*:\s*"([^"]*)"/g)].pop();
    const clsHit = [...before.matchAll(/"type"\s*:\s*"([^"]*)"/g)].pop();
    const sizeHit = [...before.matchAll(/"size"\s*:\s*(\d+)/g)].pop();

    // `hp` follows imageData in every entry, so it is read forwards from here,
    // stopping at the next entry's `"id":` so a missing array cannot borrow the
    // next building's.
    const after = source.slice(close, source.indexOf('"id"', close));
    const hpHit = /"hp"\s*:\s*\[([^\]]*)\]/.exec(after);
    const hp = hpHit
      ? hpHit[1]
          .split(",")
          .map((one) => Number(one.trim()))
          .filter((one) => Number.isFinite(one))
      : [];

    blocks.push({
      id: Number(idHit[1]),
      name: nameHit?.[1] ?? "",
      kind: clsHit?.[1] ?? "",
      size: sizeHit ? Number(sizeHit[1]) : 0,
      hp,
      body,
      line: lineOf(hit.index),
      file,
    });
  }
  return blocks;
};

const blocks = readBlocks(source, "YARD_PROPS.as");

/**
 * The outpost core (112), which only the outpost props table draws.
 *
 * An outpost yard swaps in `OUTPOST_YARD_PROPS._outpostProps` wholesale
 * (`client/scripts/GLOBAL.as:716-723`), but every other type an outpost can
 * hold already has art in the main table, so only the types named here are
 * read from it. The core's `hp` is its 200,000 (`OUTPOST_YARD_PROPS.as:5244`).
 */
const OUTPOST_ONLY_TYPES = new Set([112]);
{
  const outpost = readFileSync(OUTPOST_PROPS, "utf8").replace(/\/\/[^\n]*/g, "");
  const extra = readBlocks(outpost, "OUTPOST_YARD_PROPS.as").filter((one) =>
    OUTPOST_ONLY_TYPES.has(one.id),
  );
  if (extra.length !== OUTPOST_ONLY_TYPES.size) {
    throw new Error("OUTPOST_YARD_PROPS.as: an outpost-only type has lost its imageData");
  }
  if (extra.some((one) => blocks.some((main) => main.id === one.id))) {
    throw new Error("YARD_PROPS.as now draws an outpost-only type; drop it from OUTPOST_ONLY_TYPES");
  }
  blocks.push(...extra);
}

/**
 * An offset: Flash writes most as whole numbers but a few as decimals
 * (`new Rectangle(4, 13.5, 27, 31)` on the Inferno Incubator, `INFERNOYARDPROPS.as:1046`).
 * Matching only digits silently dropped those entries, and with them the part
 * of the building they draw.
 */
const NUM = "(-?\\d+(?:\\.\\d+)?)";

/** `["file.png", new Point(-30, -19)]` -> `{ file, x, y }`. */
const readImage = (level, key) => {
  const hit = new RegExp(
    `"${key}"\\s*:\\s*\\[\\s*"([^"]+)"\\s*,\\s*new Point\\(\\s*${NUM}\\s*,\\s*${NUM}\\s*\\)`,
  ).exec(level);
  if (!hit) return null;
  return { file: hit[1], x: Number(hit[2]), y: Number(hit[3]), w: 0, h: 0 };
};

/**
 * `["anim.1.png", new Rectangle(-46, -15, 90, 83), 15]` -> the same shape plus
 * the frame size.
 *
 * A few buildings — the Monster Bunker is the clearest — ship no still `top` at
 * all and are drawn entirely from an animation strip. The strip is a horizontal
 * run of `frames` cells of `w` x `h` (`BFOUNDATION.as:1495-1496`), and the
 * rectangle's x/y is the same top-left offset a Point would carry
 * (`BFOUNDATION.as:1250-1252` reads `[1].x`/`[1].y` either way). Recording the
 * frame size lets the web client draw cell 0 as a still.
 */
const readStrip = (level, key) => {
  const hit = new RegExp(
    `"${key}"\\s*:\\s*\\[\\s*"([^"]+)"\\s*,\\s*new Rectangle\\(\\s*${NUM}\\s*,\\s*${NUM}\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)\\s*\\)`,
  ).exec(level);
  if (!hit) return null;
  return {
    file: hit[1],
    x: Number(hit[2]),
    y: Number(hit[3]),
    w: Number(hit[4]),
    h: Number(hit[5]),
  };
};

/** The still image for a state, falling back to frame 0 of its strip. */
const readTop = (level, suffix) =>
  readImage(level, `top${suffix}`) ?? readStrip(level, `anim${suffix}`);

/**
 * `["anim.3.png", new Rectangle(-27, -50, 55, 47), 30]` -> the strip plus its
 * frame count.
 *
 * Same shape as `readStrip`, but carrying the third element the Flash client
 * reads as `_animFrames` (`BFOUNDATION.as:1134`). All 86 animation entries in
 * the props table have one, so a missing count means the regex is wrong rather
 * than the data being sparse, and the caller treats it as absent.
 */
const readAnim = (level, key) => {
  const hit = new RegExp(
    `"${key}"\\s*:\\s*\\[\\s*"([^"]+)"\\s*,\\s*new Rectangle\\(\\s*${NUM}\\s*,\\s*${NUM}\\s*,` +
      `\\s*(\\d+)\\s*,\\s*(\\d+)\\s*\\)\\s*,\\s*(\\d+)`,
  ).exec(level);
  if (!hit) return null;
  return {
    file: hit[1],
    x: Number(hit[2]),
    y: Number(hit[3]),
    w: Number(hit[4]),
    h: Number(hit[5]),
    frames: Number(hit[6]),
  };
};

/**
 * The three animation layers for one state, in the order they stack.
 *
 * The Flash client loads `anim`, `anim2` and `anim3` into separate containers
 * drawn in that order above the top (`BFOUNDATION.as:1127-1200`), and only the
 * Monster Lab and the Siege Lab use more than the first. There is no
 * `animdestroyed` anywhere in the table, so a wrecked building has no animation
 * at all — which is why the destroyed state is not read here.
 */
const readAnims = (level, suffix) =>
  [
    readAnim(level, `anim${suffix}`),
    readAnim(level, `anim2${suffix}`),
    readAnim(level, `anim3${suffix}`),
  ].filter((one) => one !== null);

/** The table's entries for one props file's blocks, ascending by id. */
const entriesOf = (blocks) => {
const entries = [];
const seen = new Set();

for (const block of blocks) {
  // The first props table in the file is the main yard's. Outpost and Inferno
  // tables live in their own files, but a few ids appear twice inside
  // YARD_PROPS itself; the first wins, matching `_buildingProps[id - 1]`.
  if (seen.has(block.id)) continue;
  seen.add(block.id);

  const baseurl = /"baseurl"\s*:\s*"([^"]*)"/.exec(block.body)?.[1];
  if (!baseurl) continue;

  // Each image level is `"<n>": { ... }` directly inside the block. The
  // Inferno Portal (id 127) is the one entry whose keys are bare numbers rather
  // than strings, so both spellings have to be accepted or it drops out of the
  // table entirely.
  const levels = [];
  const levelMarker = /(?:"(\d+)"|(?<![\w"])(\d+))\s*:\s*\{/g;
  for (let hit = levelMarker.exec(block.body); hit; hit = levelMarker.exec(block.body)) {
    const open = hit.index + hit[0].length - 1;
    const close = matchBrace(block.body, open);
    const body = block.body.slice(open, close + 1);
    levelMarker.lastIndex = close;

    const top = readTop(body, "");
    if (!top) continue;

    levels.push({
      level: Number(hit[1] ?? hit[2]),
      top,
      damaged: readTop(body, "damaged"),
      destroyed: readTop(body, "destroyed"),
      shadow: readImage(body, "shadow"),
      shadowDamaged: readImage(body, "shadowdamaged"),
      shadowDestroyed: readImage(body, "shadowdestroyed"),
      anims: readAnims(body, ""),
      animsDamaged: readAnims(body, "damaged"),
    });
  }

  if (levels.length === 0) continue;
  levels.sort((a, b) => a.level - b.level);

  entries.push({
    id: block.id,
    name: displayName(block.name),
    kind: block.kind,
    size: block.size,
    baseurl,
    // A Spurtz Cannon's one level has its fixed health (`lib/spurtz.mjs`).
    hp: spurtzLadder(block.id, block.hp),
    levels,
    line: block.line,
    file: block.file,
  });
}

entries.sort((a, b) => a.id - b.id);
return entries;
};

const entries = entriesOf(blocks);

/* ── Emit ─────────────────────────────────────────────────────────────────── */

const image = (value) =>
  value === null
    ? "null"
    : value.w > 0
      ? `["${value.file}",${value.x},${value.y},${value.w},${value.h}]`
      : `["${value.file}",${value.x},${value.y}]`;

const anim = (value) => `["${value.file}",${value.x},${value.y},${value.w},${value.h},${value.frames}]`;

const animList = (values) => `[${values.map(anim).join(",")}]`;

/**
 * A level tuple, with the two animation slots left off when both are empty.
 *
 * Only 53 of the 131 types animate at all, so emitting the slots
 * unconditionally would add two dead entries to every row for nothing. The
 * tuple type makes them optional; `resolveArt` reads them with `?? []`.
 */
const level = (entry) => {
  const fixed =
    `[${entry.level},${image(entry.top)},${image(entry.damaged)},${image(entry.destroyed)},` +
    `${image(entry.shadow)},${image(entry.shadowDamaged)},${image(entry.shadowDestroyed)}`;
  if (entry.anims.length === 0 && entry.animsDamaged.length === 0) return `${fixed}]`;
  if (entry.animsDamaged.length === 0) return `${fixed},${animList(entry.anims)}]`;
  return `${fixed},${animList(entry.anims)},${animList(entry.animsDamaged)}]`;
};

/** A row as emitted, without its comment line. */
const rowText = (entry) =>
  `  [${entry.id}, ${JSON.stringify(entry.name)}, ${JSON.stringify(entry.baseurl)}, [\n` +
  entry.levels.map((one) => `    ${level(one)},`).join("\n") +
  `\n  ], [${entry.hp.join(",")}], ${entry.size}],`;

/** Rows as emitted, each under its comment line. */
const rowsOf = (list) =>
  list
    .map(
      (entry) =>
        `  // ${entry.id} ${entry.name}${entry.kind ? ` (${entry.kind})` : ""} ` +
        `— ${entry.file}:${entry.line}\n` +
        rowText(entry),
    )
    .join("\n");

const body = rowsOf(entries);

const header = `/**
 * Building art, one row per building type. GENERATED — do not edit by hand.
 *
 * Source: \`client/scripts/YARD_PROPS.as\`, the \`imageData\` block of each entry
 * in \`_yardProps\` (declared at :9). Regenerate with
 * \`node tools/gen-building-art.mjs\` from \`web/\`.
 *
 * A row is \`[typeId, name, folder, levels]\`. \`folder\` is the \`baseurl\` the
 * Flash client prefixed every filename with, and is served by the game server
 * under \`/assets/\`. \`levels\` holds one entry per *image* level — the levels at
 * which the art changes, which is usually far fewer than the levels a building
 * can reach. A level with no entry of its own uses the nearest lower one; see
 * \`resolveArt\` in buildingArt.ts, mirroring \`BFOUNDATION.as:896-914\`.
 *
 * Each image is \`[file, offsetX, offsetY]\`, where the offset places the
 * bitmap's top-left corner relative to the building's isometric origin
 * (\`BFOUNDATION.as:1108-1111\`, \`:1250-1252\`). Shadows are JPEGs with no alpha
 * and are drawn with a multiply blend (\`BFOUNDATION.as:1108\`).
 */

/**
 * \`[file, offsetX, offsetY]\`, or null when this building has no such image.
 *
 * A fourth and fifth number mean the file is a horizontal animation strip and
 * only its first \`width\` x \`height\` cell should be drawn: a handful of
 * buildings, the Monster Bunker among them, ship no still art at all.
 */
export type ArtImage =
  | readonly [file: string, x: number, y: number]
  | readonly [file: string, x: number, y: number, width: number, height: number]
  | null;

/**
 * One animation layer: a horizontal strip of \`frames\` cells of \`width\` x
 * \`height\`, the first of which sits at \`x\`, \`y\` from the building's origin.
 *
 * Cell \`i\` is the rectangle \`(i * width, 0, width, height)\`
 * (\`BFOUNDATION.as:1495\`).
 */
export type ArtAnim = readonly [
  file: string,
  x: number,
  y: number,
  width: number,
  height: number,
  frames: number,
];

/**
 * \`[level, top, topDamaged, topDestroyed, shadow, shadowDamaged, shadowDestroyed,
 * anims?, animsDamaged?]\`.
 *
 * The two animation lists hold \`anim\`, \`anim2\` and \`anim3\` in the order they
 * stack above the top, and are omitted entirely for the 78 types that have
 * none. There is no destroyed list because the props table has no
 * \`animdestroyed\` anywhere: a wrecked building does not animate.
 */
export type ArtLevel = readonly [
  level: number,
  top: ArtImage,
  damaged: ArtImage,
  destroyed: ArtImage,
  shadow: ArtImage,
  shadowDamaged: ArtImage,
  shadowDestroyed: ArtImage,
  anims?: readonly ArtAnim[],
  animsDamaged?: readonly ArtAnim[],
];

export type ArtRow = readonly [
  type: number,
  name: string,
  folder: string,
  levels: readonly ArtLevel[],
  /** Maximum health per level, \`hp[level - 1]\`. Empty when the props table has none. */
  hp: readonly number[],
  /**
   * The props table's \`size\`. A build-menu size class for most buildings, but
   * the actual footprint for decorations
   * (\`client/scripts/BDECORATION.as:20-25\`). 0 when the entry has none.
   */
  size: number,
];

export const BUILDING_ART_ROWS: readonly ArtRow[] = [
`;

writeFileSync(OUT, `${header}${body}\n];\n`, "utf8");

/* ── The Inferno table ───────────────────────────────────────────────────────
 * The Inferno yard swaps in `INFERNOYARDPROPS` for the whole props table
 * (`BASE.isInfernoMainYardOrOutpost`), so its buildings wear their own art
 * (`buildings/i*`) and health ladders. Only the rows that differ from the main
 * table's are written: the rest of its 135 are the surface entries copied
 * across, and the client falls back to the main row for them.
 */
const infernoSource = readFileSync(INFERNO_PROPS, "utf8").replace(/\/\/[^\n]*/g, "");
const mainRows = new Map(entries.map((entry) => [entry.id, rowText(entry)]));
/**
 * Inferno files the props table names that are not on the server's disk,
 * as `"<type> <folder><file>"`: the art helpers' list (WP 1.18). Each is left
 * out of the row, so that state falls back to the default picture as a state
 * with no picture does (`BFOUNDATION.as:921-923`). A row whose default top is
 * missing at any level is dropped whole, and the type draws from the main
 * table.
 */
const infernoMissing = [];

/** The entry with its absent files left out, or null when a default top is absent. */
const onDisk = (entry) => {
  const keep = (image) => {
    if (!image) return image;
    if (existsSync(resolve(ASSETS, entry.baseurl, image.file))) return image;
    infernoMissing.push(`${entry.id} ${entry.baseurl}${image.file}`);
    return null;
  };
  const keepAll = (list) => list.filter((one) => keep(one) !== null);
  const levels = entry.levels.map((one) => ({
    ...one,
    top: keep(one.top),
    damaged: keep(one.damaged),
    destroyed: keep(one.destroyed),
    shadow: keep(one.shadow),
    shadowDamaged: keep(one.shadowDamaged),
    shadowDestroyed: keep(one.shadowDestroyed),
    anims: keepAll(one.anims),
    animsDamaged: keepAll(one.animsDamaged),
  }));
  return levels.every((one) => one.top !== null) ? { ...entry, levels } : null;
};

/**
 * Inferno art Flash never had. The Yard Planner could not be built in the
 * Inferno, so `INFERNOYARDPROPS.as` points it at the surface folder; its own
 * picture is a painting (owner's pick, 29 Oct 2026, option C in
 * `art-samples/inferno-yardplanner/`) on the surface footprint. Each is the
 * Inferno entry with its folder swapped and the offsets of the files that
 * moved: a taller painting stands on the same base, so its y goes up.
 */
const INFERNO_ADDED = {
  10: {
    baseurl: "buildings/iyardplanner/",
    offsets: { "top.1.png": [-45, -42], "top.1.damaged.png": [-58, -29] },
  },
};

const infernoAll = entriesOf(readBlocks(infernoSource, "INFERNOYARDPROPS.as"));
// The Under Hall's health at levels 7-10 is beta 12's (`lib/infernoYard.mjs`), on top of Flash's six.
for (const entry of infernoAll) {
  if (entry.id === UNDER_HALL) entry.hp = underHallHp(entry.hp, `INFERNOYARDPROPS.as:${entry.line}`);
}
const infernoEntries = infernoAll
  .filter((entry) => mainRows.get(entry.id) !== rowText(entry))
  .map(onDisk)
  .filter((entry) => entry !== null);

for (const [id, { baseurl, offsets }] of Object.entries(INFERNO_ADDED)) {
  const entry = infernoAll.find((one) => one.id === Number(id));
  if (!entry || infernoEntries.some((one) => one.id === entry.id)) {
    throw new Error(`INFERNOYARDPROPS.as: type ${id} has changed; review INFERNO_ADDED`);
  }
  const moved = (image) =>
    image && offsets[image.file] ? { ...image, x: offsets[image.file][0], y: offsets[image.file][1] } : image;
  const levels = entry.levels.map((one) => ({ ...one, top: moved(one.top), damaged: moved(one.damaged) }));
  const added = onDisk({ ...entry, baseurl, levels, file: "INFERNO_ADDED, after INFERNOYARDPROPS.as" });
  if (!added) throw new Error(`INFERNO_ADDED: ${baseurl} has no default picture`);
  infernoEntries.push(added);
}

/**
 * Inferno types that keep the main table's art but go by another name. The
 * Incubator Control Centre (owner, 2 Nov 2026) is Flash's unused Inferno
 * Hatchery Control Center row (`INFERNOYARDPROPS.as:1289-1330`), the same
 * folder and pictures: the Classic look draws Flash's HCC in the Inferno, the
 * Modern look its own 3D (`INFERNO_BUILDING_3D_ART`).
 */
const INFERNO_RENAMED = {
  16: "Incubator Control Centre",
  // The Infernal Monster Lab (beta 9, owner, 21 Nov 2026): Flash's blocked
  // Inferno Monster Lab row; Classic draws Flash's surface Lab, Modern its 3D.
  116: "Infernal Lab",
};

for (const [id, name] of Object.entries(INFERNO_RENAMED)) {
  const entry = infernoAll.find((one) => one.id === Number(id));
  if (!entry || infernoEntries.some((one) => one.id === entry.id)) {
    throw new Error(`INFERNOYARDPROPS.as: type ${id} has changed; review INFERNO_RENAMED`);
  }
  const renamed = onDisk({ ...entry, name, file: "INFERNO_RENAMED, after INFERNOYARDPROPS.as" });
  if (!renamed) throw new Error(`INFERNO_RENAMED: ${entry.baseurl} has no default picture`);
  infernoEntries.push(renamed);
}
infernoEntries.sort((a, b) => a.id - b.id);

writeFileSync(
  INFERNO_OUT,
  `/**
 * Building art in the Inferno yard: one row per type whose art or health
 * differs from the main table's. GENERATED — do not edit by hand.
 *
 * Source: \`client/scripts/INFERNOYARDPROPS.as\`, which the Flash client swaps
 * in for the whole props table on an Inferno yard. Regenerate with
 * \`node tools/gen-building-art.mjs\` from \`web/\`. Rows have the shape of
 * \`BUILDING_ART_ROWS\` (\`buildingArtData.ts\`); a type with no row here draws
 * from the main table.
 */

import type { ArtRow } from "./buildingArtData";

export const INFERNO_ART_ROWS: readonly ArtRow[] = [
${rowsOf(infernoEntries)}
];
`,
  "utf8",
);

/* ── Manifest ─────────────────────────────────────────────────────────────────
 * Which of the files the table names are actually on the game server's disk.
 * The unit tests read this rather than the filesystem, so they still mean
 * something when they run somewhere the server checkout is not.
 */

/**
 * A PNG's pixel size, read from its IHDR header.
 *
 * Eight signature bytes, then a four-byte length and the tag `IHDR`, then width
 * and height as big-endian 32-bit integers. Every animation strip in the props
 * table is a PNG, so nothing else needs decoding and no image library is
 * needed. Null when the file is absent or is not a PNG.
 */
const pngSize = (path) => {
  if (!existsSync(path)) return null;
  const head = Buffer.alloc(24);
  const handle = openSync(path, "r");
  try {
    if (readSync(handle, head, 0, 24, 0) < 24) return null;
  } finally {
    closeSync(handle);
  }
  if (head.toString("latin1", 1, 4) !== "PNG" || head.toString("latin1", 12, 16) !== "IHDR") {
    return null;
  }
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
};

/**
 * The real pixel size of every animation strip, keyed by `folder + file`.
 *
 * The table records a frame size and a frame count; the test multiplies them
 * back out and checks the strip is exactly that wide, which is the one thing
 * that catches a mis-parsed rectangle. Reading the sizes here rather than in
 * the test keeps the test filesystem-free, the same bargain the file listing
 * below makes.
 */
const strips = {};

const folders = {};
const missing = [];

const allEntries = [...entries, ...infernoEntries];

for (const entry of allEntries) {
  for (const level of entry.levels) {
    for (const one of [...level.anims, ...level.animsDamaged]) {
      const key = `${entry.baseurl}${one.file}`;
      strips[key] ??= pngSize(resolve(ASSETS, entry.baseurl, one.file));
    }
  }
}

for (const entry of allEntries) {
  // Several types share one folder — every flower is `decorations/flowers/` —
  // so the listing accumulates rather than replacing what a previous type found.
  const present = folders[entry.baseurl]?.files ?? [];
  for (const level of entry.levels) {
    for (const image of [
      level.top,
      level.damaged,
      level.destroyed,
      level.shadow,
      level.shadowDamaged,
      level.shadowDestroyed,
      ...level.anims,
      ...level.animsDamaged,
    ]) {
      if (!image || present.includes(image.file)) continue;
      if (existsSync(resolve(ASSETS, entry.baseurl, image.file))) present.push(image.file);
      else missing.push(`${entry.id} ${entry.baseurl}${image.file}`);
    }
  }
  folders[entry.baseurl] = {
    exists: existsSync(resolve(ASSETS, entry.baseurl)),
    files: present.sort(),
  };
}

writeFileSync(
  MANIFEST,
  `${JSON.stringify(
    {
      note:
        "Generated by web/tools/gen-building-art.mjs. Which files named by " +
        "buildingArtData.ts exist under server/public/assets/.",
      assetRoot: "server/public/assets/",
      folders,
      strips,
      missing: missing.sort(),
      infernoMissing: infernoMissing.sort(),
    },
    null,
    2,
  )}\n`,
  "utf8",
);

console.log(`${entries.length} building types -> ${OUT}`);
console.log(`${infernoEntries.length} Inferno rows -> ${INFERNO_OUT}`);
console.log(`Inferno files not on disk:\n${infernoMissing.join("\n")}`);
console.log(`${Object.keys(folders).length} folders, ${missing.length} missing files -> ${MANIFEST}`);
console.log(
  entries
    .map((e) => `${e.id}\t${e.name}\t${e.baseurl}\t${e.levels.map((l) => l.level).join(",")}`)
    .join("\n"),
);
