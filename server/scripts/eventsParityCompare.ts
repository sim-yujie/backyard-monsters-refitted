/**
 * Compares two `eventsParity.ts` outputs (before / after the stored events
 * schedule) and prints every difference, then a summary:
 *
 *   bun scripts/eventsParityCompare.ts before.jsonl after.jsonl
 *
 * Compared at every sample time both runs printed: everything, except the
 * count of events the server holds (`live`: the old list carried 120 months
 * of Krallen Hunts, the new one its runs up to 460 days ahead) and the
 * weekend runs' new `checkinCoins` field (the check-in amount, now per run;
 * `checkin` compares the amount itself). Event definitions are compared for
 * every id both printed. Runs only the new code has (the yearly holidays'
 * and frost raids' next year) are listed as additions.
 */
import { readFileSync } from "node:fs";

type Line = Record<string, unknown>;

const read = (path: string) => {
  const samples = new Map<number, Line>();
  const defs = new Map<string, unknown>();
  for (const text of readFileSync(path, "utf8").split("\n")) {
    if (!text.trim()) continue;
    const line = JSON.parse(text) as Line;
    if (typeof line.def === "string") defs.set(line.def, line.value);
    else samples.set(line.t as number, line);
  }
  return { samples, defs };
};

/** JSON with sorted keys, so key order never counts. */
const canon = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v
  );

const dropCheckin = (weekend: unknown): unknown => {
  if (!weekend || typeof weekend !== "object") return weekend;
  const strip = (run: unknown) => {
    if (!run || typeof run !== "object") return run;
    const { checkinCoins: _drop, ...rest } = run as Record<string, unknown>;
    return rest;
  };
  const w = weekend as { active: unknown; next: unknown };
  return { active: strip(w.active), next: strip(w.next) };
};

const [beforePath, afterPath] = process.argv.slice(2);
const before = read(beforePath!);
const after = read(afterPath!);

const FIELDS = ["visible", "kinds", "hunt", "weekend", "boosts", "checkin", "frost", "loot", "takeover", "wave", "yard", "krallenMinimum"];
const additions = new Map<string, string>();
let compared = 0;
let differences = 0;
const iso = (t: number) => new Date(t * 1000).toISOString();

for (const [t, old] of before.samples) {
  const now = after.samples.get(t);
  if (!now) continue;
  compared++;
  for (const field of FIELDS) {
    let a = old[field];
    let b = now[field];
    if (field === "weekend") {
      a = dropCheckin(a);
      b = dropCheckin(b);
    }
    if (field === "visible") {
      // A run the old code never had is an addition, not a difference.
      const oldIds = new Set((a as unknown[][]).map((row) => row[0] as string));
      const extra = (b as unknown[][]).filter((row) => !oldIds.has(row[0] as string) && !before.defs.has(row[0] as string));
      for (const row of extra) if (!additions.has(row[0] as string)) additions.set(row[0] as string, `${row[1]} from ${iso(t)}`);
      b = (b as unknown[][]).filter((row) => !extra.includes(row));
    }
    if ((field === "kinds" || field === "hunt" || field === "frost") && canon(a) !== canon(b)) {
      // Seasons and frost raids of runs the old code never had.
      const extraOn = (now.visible as unknown[][]).some((row) => row[1] === "active" && !before.defs.has(row[0] as string));
      const frostExtra = field === "frost" && t >= Date.UTC(2027, 1, 1) / 1000;
      if (extraOn || frostExtra) {
        additions.set(`${field}@${iso(t).slice(0, 10)}`, `${canon(a)} -> ${canon(b)}`);
        continue;
      }
    }
    if (canon(a) !== canon(b)) {
      differences++;
      if (differences <= 40) console.log(`DIFF ${iso(t)} ${field}\n  before ${canon(a).slice(0, 600)}\n  after  ${canon(b).slice(0, 600)}`);
    }
  }
}

let defsCompared = 0;
for (const [id, def] of before.defs) {
  if (!after.defs.has(id)) continue;
  defsCompared++;
  if (canon(def) !== canon(after.defs.get(id))) {
    differences++;
    console.log(`DEF DIFF ${id}\n  before ${canon(def).slice(0, 800)}\n  after  ${canon(after.defs.get(id)).slice(0, 800)}`);
  }
}

const onlyBefore = [...before.samples.keys()].filter((t) => !after.samples.has(t)).length;
const onlyAfter = [...after.samples.keys()].filter((t) => !before.samples.has(t)).length;
const additionDays = [...additions.keys()].filter((key) => key.includes("@")).length;
console.log(`\nSamples compared: ${compared} (only before: ${onlyBefore}, only after: ${onlyAfter}); definitions compared: ${defsCompared}`);
console.log(`Differences: ${differences}`);
console.log(`Runs only the new schedule has (yearly repeats): ${[...additions].filter(([key]) => !key.includes("@")).map(([id, when]) => `${id} (${when})`).join(", ") || "none"}`);
const spans = new Map<string, string[]>();
for (const key of [...additions.keys()].filter((one) => one.includes("@"))) {
  const [field, day] = key.split("@") as [string, string];
  spans.set(field, [...(spans.get(field) ?? []), day]);
}
console.log(`Sample fields changed only by those runs: ${additionDays}: ${[...spans].map(([field, days]) => `${field} ${days[0]}..${days.at(-1)} (${days.length} days)`).join("; ")}`);
