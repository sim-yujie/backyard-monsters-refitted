import type { EntityManager } from "@mikro-orm/postgresql";
import { KNOWN_FLAG_BUGS, knownBugOf } from "./knownFlagBugs.js";
import { serverStarts } from "./serverStarts.js";

/**
 * The dashboard's Flagged list (owner, 11 Nov 2026): the players the cheat
 * checks caught, one row per player, newest first, from `bym.report`.
 *
 * A `report` row holds a player's entries as `{ message, timestamp }`, written
 * by three checks, each with its own message (`reportManager.ts`):
 *
 * - **fight** — the attack save disagreed with the server's replay of the
 *   battle (`combat/saveBattle.ts`): "Attack save on base 201 rejected
 *   (reject): disagrees with the replay on damage, attackloot". An attack
 *   with a fling fuller than the Flinger holds (`combat/recordFlingRoom.ts`)
 *   is one too, its one field `flingOverRoom`: "Attack save on base 201
 *   rejected (reject): fling over Flinger room, 2830 of 2250 in fling 1".
 * - **economy** — the yard save broke an economy rule
 *   (`economy/recordVerdict.ts`): "ECONOMY SAVE REJECTED (mode=reject): base
 *   1200, 30s since the last save — overCap [12] {...}; capMismatch".
 * - **attack** — the attack load's payload was tampered with
 *   (`maproom/validateAttack.ts`, `logAttackViolation`): "ATTACK VIOLATION:
 *   ...". These also ban the player and are what `attack_violations` counts.
 * - **yardSave** — a hand-made save of the player's own yard, refused
 *   (`base/ownerSave.ts`, `flagReports.ts`, from 17 Dec 2026): "YARD SAVE
 *   REFUSED: a hand-made save of main base 1234 [save 9]".
 * - **loot** — an attack save claimed more loot than the server credits
 *   (`controllers/base/save/baseSave.ts`, `flagReports.ts`, from 17 Dec 2026):
 *   "ATTACK LOOT CAPPED: base 1234, claimed r1 5000 of 3000 (replay) [save 9]".
 *
 * A fight entry ends with what its yard is (`saveBattle.ts`, `yardTag`, from
 * 11 Nov 2026): "[save 1200]" for a yard with a row, whose owner this page
 * looks up by that save id, or "[descent]", "[inferno-tribe]", "[mr1-tribe]"
 * for one without. An older fight entry has no tag and its base id alone can
 * name a Descent yard and some player's save at once ("201"), so it is shown
 * as "base 201", with no owner guessed. An economy entry is always the
 * player's own yard save, looked up by its base id.
 *
 * Anything else is listed as it is, as "other". "refused" is a save the
 * server did not take (the player got nothing from it); "flagged" is one it
 * took and only recorded (log mode).
 *
 * The list is tidied so the few real entries stand out (owner, desk card
 * flag-review1, 17 Dec 2026; {@link tidyEntries}): an entry that differs only
 * on a log-only figure (the siege) and one that came within 3 hours after the
 * server started (an update: pages opened before it disagree) are tucked away,
 * and entries on one yard minutes apart (a retry) fold into one try with a
 * count. So is an entry a known game bug caused, since fixed
 * (`knownFlagBugs.ts`; owner, desk card flag-tidy1, 18 Dec 2026). Nothing is
 * dropped: every entry is still returned, marked.
 *
 * Read-only: nothing here changes a player or a report.
 */

export type FlagKind = "fight" | "economy" | "attack" | "yardSave" | "loot" | "other";
export type FlagOutcome = "refused" | "flagged";

/**
 * What a yard is: one with a save row ("yard", its owner looked up), a yard
 * with none (an Inferno Descent yard, a Moloch tribe, a Map Room 1 tribe), or
 * "unknown" for an old fight entry that did not say.
 */
export type FlagYardKind = "yard" | "descent" | "inferno-tribe" | "mr1-tribe" | "event-yard" | "wasteland" | "unknown";

/** A yard an entry names, with whose it is. */
export interface FlagYard {
  /** Tells yards apart in the tallies: "save:1200", "descent:201", "base:201"... */
  key: string;
  kind: FlagYardKind;
  /** The base id; "" for a save id no row has any more. */
  baseid: string;
  /** The yard's owner now; null when no yard has that base id any more. */
  owner: { userid: number; username: string; bot: boolean } | null;
  /** `main`, `outpost`, `inferno`... as stored; null with no yard. */
  type: string | null;
}

/** One report entry, read. */
export interface FlagEntry {
  time: string;
  kind: FlagKind;
  /** Null for an attack violation or an entry this page cannot read. */
  outcome: FlagOutcome | null;
  /** What did not match: the fight's fields or the economy's rules. */
  fields: string[];
  /** The base the save was for; null when the message names none. */
  baseid: string | null;
  /** Its yard's {@link FlagYard.key}; null with no base. */
  yardKey: string | null;
  message: string;
}

export interface FlagCounts {
  fight: Record<FlagOutcome, number>;
  economy: Record<FlagOutcome, number>;
  attack: number;
  /** Hand-made yard saves refused. */
  yardSave: number;
  /** Attack saves that claimed more loot than allowed. */
  loot: number;
  other: number;
}

/**
 * Why an entry or try is tucked away: only the siege differs, a known game
 * bug since fixed caused it, or it came soon after an update.
 */
export type FlagQuiet = "siege" | "bug" | "update";

/** A known game bug as the dashboard names it (`knownFlagBugs.ts`). */
export interface FlagBug {
  id: string;
  label: string;
  fixedIn: string;
  why: string;
}

/** An entry, tidied: whether it came soon after an update, why it is tucked away, and its try. */
export interface TidyEntry extends FlagEntry {
  /** Came within {@link AFTER_UPDATE_MS} after a server start (a release or restart). */
  afterUpdate: boolean;
  /** The known bug, since fixed, that caused it ({@link KNOWN_FLAG_BUGS}); null for none. */
  bug: FlagBug | null;
  /** Why this entry alone is tucked away; null for a real one. */
  quiet: FlagQuiet | null;
  /** Its try's place, newest try 0: entries with the same number are one try (a retry folded in). */
  try: number;
}

/** One try: an entry and the retries folded into it, newest first. */
export interface FlagTry {
  entries: TidyEntry[];
  /**
   * Null when any entry in it is real; "siege" when all are siege only; else
   * "bug" when any is a known bug's; else "update".
   */
  quiet: FlagQuiet | null;
  /** The known bug of a "bug" try (its newest entry's that has one); null otherwise. */
  bug: FlagBug | null;
  /** Its newest entry's time. */
  time: string;
}

/** A player's entries, tidied ({@link tidyEntries}), counted by try. */
export interface FlagTidy {
  /** Real tries: not tucked away, a retry minutes apart counted once. */
  real: number;
  /** The real tries by kind, each once: refused if any of its real entries was. */
  realCounts: FlagCounts;
  /** The fields of the real tries, each once per try, most often first. */
  realFields: { name: string; count: number }[];
  /** The newest real try's time. */
  lastReal: string | null;
  /** Tries tucked away for coming soon after an update. */
  afterUpdate: number;
  /** Tries tucked away for differing only on the siege. */
  siegeOnly: number;
  /** Tries tucked away as a known bug's, by bug, in {@link KNOWN_FLAG_BUGS} order; only bugs with a try. */
  knownBugs: (FlagBug & { count: number })[];
  /** Entries folded into another as retries (entries less tries). */
  folded: number;
}

export interface FlaggedPlayer {
  userid: number;
  /** Their name now; the name on the report when the account is gone. */
  username: string;
  banned: boolean;
  gone: boolean;
  /** The row's own counters, as the checks kept them. */
  violations: number;
  attackViolations: number;
  counts: FlagCounts;
  /** Every field or rule that did not match, most often first. */
  fields: { name: string; count: number }[];
  /** Every yard the entries name, most often first. */
  yards: (FlagYard & { count: number })[];
  first: string | null;
  last: string | null;
  /** How many entries the row holds. */
  entries: number;
  banReason: { message: string; time: string | null } | null;
  /** The entries tidied: what is real, what is tucked away, what folded. */
  tidy: FlagTidy;
}

export interface FlaggedDetail {
  player: FlaggedPlayer;
  /** Every entry, newest first, each with its yard and its try ({@link TidyEntry}). */
  history: (TidyEntry & { yard: FlagYard | null })[];
}

/** Players on one page of the list, newest first; enough for the whole table today. */
export const FLAGGED_PAGE = 200;

/** A yard tag (`saveBattle.ts`, `yardTag`): "save 1200" or a yard with no row. */
const TAG = String.raw`(save \d+|descent|inferno-tribe|mr1-tribe|event-yard|wasteland)`;
const FIGHT = new RegExp(
  String.raw`^Attack save on base (\S+) (rejected|flagged) \(([a-z]+)\): disagrees with the replay on (.+?)(?: \[${TAG}\])?$`,
  "s",
);
/** An over-full fling (`combat/recordFlingRoom.ts`): a fight entry whose one field is `flingOverRoom`. */
const FLING = new RegExp(
  String.raw`^Attack save on base (\S+) (rejected|flagged) \(([a-z]+)\): fling over Flinger room(?:, [^[]*)?(?: \[${TAG}\])?$`,
  "s",
);
/** A hand-made yard save, refused (`base/flagReports.ts`, `yardSaveMessage`). */
const YARD_SAVE = /^YARD SAVE REFUSED: a hand-made save of (\S+) base (\S+)(?: \[save (\d+)\])?$/s;
/** Loot claimed over the limit (`base/flagReports.ts`, `cappedLootMessage`). */
const LOOT = new RegExp(String.raw`^ATTACK LOOT CAPPED: base (\S+), claimed (.+?) \(([a-z-]+)\)(?: \[${TAG}\])?$`, "s");
const ECONOMY = /^ECONOMY SAVE (REJECTED|FLAGGED) \(mode=([a-z]+)\): base (\S+), \d+s since the last save — (.*)$/s;
const ATTACK = /^ATTACK VIOLATION: /;
const RULE = /^([A-Za-z][\w-]*)/;

const outcomeOf = (word: string): FlagOutcome => (word.toLowerCase() === "rejected" ? "refused" : "flagged");

/** A yard key from a base id and a yard tag: "save:1200", "descent:201", or "base:201" with no tag. */
const keyOf = (baseid: string, tag: string | undefined): string =>
  tag === undefined ? `base:${baseid}` : tag.startsWith("save ") ? `save:${tag.slice(5)}` : `${tag}:${baseid}`;

/** The rule names of an economy entry's list ("overCap [12] {...}; capMismatch; and 3 more"). */
const economyRules = (listed: string): string[] => {
  const rules: string[] = [];
  for (const part of listed.split("; ")) {
    if (/^and \d+ more$/.test(part.trim())) continue;
    const rule = RULE.exec(part.trim())?.[1];
    if (rule && !rules.includes(rule)) rules.push(rule);
  }
  return rules;
};

/** One stored entry as the page shows it. Never throws: anything unreadable is "other". */
export const readEntry = (raw: unknown): FlagEntry | null => {
  if (!raw || typeof raw !== "object") return null;
  const { message, timestamp } = raw as { message?: unknown; timestamp?: unknown };
  if (typeof message !== "string") return null;
  const time = typeof timestamp === "string" && !Number.isNaN(Date.parse(timestamp)) ? new Date(timestamp).toISOString() : "";

  const fight = FIGHT.exec(message);
  if (fight) {
    const baseid = fight[1]!;
    const tag = fight[5];
    return {
      time,
      kind: "fight",
      outcome: outcomeOf(fight[2]!),
      fields: fight[4]!.split(",").map((field) => field.trim()).filter(Boolean),
      baseid,
      yardKey: keyOf(baseid, tag),
      message,
    };
  }
  const fling = FLING.exec(message);
  if (fling) {
    const baseid = fling[1]!;
    const tag = fling[4];
    return {
      time,
      kind: "fight",
      outcome: outcomeOf(fling[2]!),
      fields: ["flingOverRoom"],
      baseid,
      yardKey: keyOf(baseid, tag),
      message,
    };
  }
  const economy = ECONOMY.exec(message);
  if (economy) {
    return {
      time,
      kind: "economy",
      outcome: outcomeOf(economy[1]!),
      fields: economyRules(economy[4]!),
      baseid: economy[3]!,
      yardKey: `own:${economy[3]!}`,
      message,
    };
  }
  const yardSave = YARD_SAVE.exec(message);
  if (yardSave) {
    const baseid = yardSave[2]!;
    return {
      time,
      kind: "yardSave",
      outcome: "refused",
      fields: [],
      baseid,
      yardKey: yardSave[3] === undefined ? `own:${baseid}` : `save:${yardSave[3]}`,
      message,
    };
  }
  const loot = LOOT.exec(message);
  if (loot) {
    const baseid = loot[1]!;
    return {
      time,
      kind: "loot",
      outcome: "refused",
      // "r1 5000 of 3000, r4 20 of 0": the resources asked over the credit.
      fields: loot[2]!.split(", ").map((part) => part.split(" ")[0]!).filter((name) => /^r[1-4]$/.test(name)),
      baseid,
      yardKey: keyOf(baseid, loot[4]),
      message,
    };
  }
  if (ATTACK.test(message)) return { time, kind: "attack", outcome: null, fields: [], baseid: null, yardKey: null, message };
  return { time, kind: "other", outcome: null, fields: [], baseid: null, yardKey: null, message };
};

/** A report row's entries, read, newest first. */
export const readEntries = (report: unknown): FlagEntry[] =>
  (Array.isArray(report) ? report : [])
    .map(readEntry)
    .filter((entry): entry is FlagEntry => entry !== null)
    .sort((one, other) => other.time.localeCompare(one.time));

/** How long after a server start an entry counts as "after an update" (owner: "~3 h"). */
export const AFTER_UPDATE_MS = 3 * 60 * 60 * 1000;
/** The longest gap between two entries on one yard that still makes them one try (a retry). */
export const RETRY_GAP_MS = 10 * 60 * 1000;
/**
 * Fight fields a disagreement on is never refused (`combat/saveBattle.ts`,
 * `LOG_ONLY_FIELDS`, the siege): an entry with only these is tucked away.
 */
export const SIEGE_ONLY_FIELDS: ReadonlySet<string> = new Set(["attackersiege"]);
/** Kinds a stale page can cause; a tampered attack request ("attack") never is. */
const STALE_KINDS: ReadonlySet<FlagKind> = new Set(["fight", "economy", "yardSave", "loot"]);

/** Whether a time falls within {@link AFTER_UPDATE_MS} after one of the starts (oldest first). */
export const isAfterUpdate = (time: string, starts: readonly number[]): boolean => {
  const at = Date.parse(time);
  if (!Number.isFinite(at)) return false;
  // The latest start at or before `at`, by binary search.
  let low = 0;
  let high = starts.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (starts[mid]! <= at) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found >= 0 && at - starts[found]! < AFTER_UPDATE_MS;
};

/** A known bug as an entry carries it. */
const flagBug = (entry: FlagEntry): FlagBug | null => {
  const bug = knownBugOf(entry);
  return bug ? { id: bug.id, label: bug.label, fixedIn: bug.fixedIn, why: bug.why } : null;
};

/** Why one entry alone is tucked away, or null for a real one: the siege first, then a known bug, then an update. */
const quietOf = (entry: FlagEntry, afterUpdate: boolean, bug: FlagBug | null): FlagQuiet | null => {
  if (entry.kind === "fight" && entry.fields.length > 0 && entry.fields.every((field) => SIEGE_ONLY_FIELDS.has(field)))
    return "siege";
  if (bug) return "bug";
  if (afterUpdate && STALE_KINDS.has(entry.kind)) return "update";
  return null;
};

/**
 * A player's entries tidied for the Flagged list (owner, desk card
 * flag-review1, 17 Dec 2026):
 *
 * - **siege only** — a fight entry whose every field is log-only (the siege,
 *   never refused) is tucked away;
 * - **known bug** — an entry a known game bug since fixed caused (its check,
 *   yard and field inside the bug's time, `knownFlagBugs.ts`) is labelled
 *   with the bug and tucked away;
 * - **after an update** — any other entry a stale page can cause that came
 *   within {@link AFTER_UPDATE_MS} after a server start is marked and tucked
 *   away (a tampered attack request never is);
 * - **retries** — entries on the same yard, each within {@link RETRY_GAP_MS}
 *   of the one before, are one try, counted once; a try is real if any entry
 *   in it is.
 *
 * Nothing is dropped: every entry comes back, marked, in its try.
 *
 * @param entries - The entries, newest first ({@link readEntries}).
 * @param starts - The server starts, epoch ms, oldest first (`serverStarts.ts`).
 * @returns Every entry tidied (newest first) and the tries (newest first).
 */
export const tidyEntries = (
  entries: readonly FlagEntry[],
  starts: readonly number[],
): { entries: TidyEntry[]; tries: FlagTry[] } => {
  const groups: FlagEntry[][] = [];
  const lastByYard = new Map<string, { group: FlagEntry[]; at: number }>();
  // Oldest first, so each entry joins the try of the one just before it on its yard.
  for (const entry of [...entries].reverse()) {
    const at = Date.parse(entry.time);
    const last = entry.yardKey === null ? undefined : lastByYard.get(entry.yardKey);
    let group: FlagEntry[];
    if (last && Number.isFinite(at) && at - last.at <= RETRY_GAP_MS) {
      group = last.group;
      group.push(entry);
    } else {
      group = [entry];
      groups.push(group);
    }
    if (entry.yardKey !== null && Number.isFinite(at)) lastByYard.set(entry.yardKey, { group, at });
  }
  const tries: FlagTry[] = groups
    .map((group) => {
      const tidied = group.map((entry) => {
        const afterUpdate = isAfterUpdate(entry.time, starts);
        const bug = flagBug(entry);
        return { ...entry, afterUpdate, bug, quiet: quietOf(entry, afterUpdate, bug), try: 0 };
      });
      tidied.reverse();
      const quiet: FlagQuiet | null = tidied.some((entry) => entry.quiet === null)
        ? null
        : tidied.every((entry) => entry.quiet === "siege")
          ? "siege"
          : tidied.some((entry) => entry.quiet === "bug")
            ? "bug"
            : "update";
      const bug = quiet === "bug" ? (tidied.find((entry) => entry.quiet === "bug")?.bug ?? null) : null;
      return { entries: tidied, quiet, bug, time: tidied[0]!.time };
    })
    .sort((one, other) => other.time.localeCompare(one.time));
  tries.forEach((one, index) => {
    for (const entry of one.entries) entry.try = index;
  });
  return { entries: tries.flatMap((one) => one.entries), tries };
};

const emptyCounts = (): FlagCounts => ({
  fight: { refused: 0, flagged: 0 },
  economy: { refused: 0, flagged: 0 },
  attack: 0,
  yardSave: 0,
  loot: 0,
  other: 0,
});

const countEntry = (counts: FlagCounts, entry: Pick<FlagEntry, "kind" | "outcome">): void => {
  if (entry.kind === "fight" || entry.kind === "economy") counts[entry.kind][entry.outcome ?? "flagged"] += 1;
  else counts[entry.kind] += 1;
};

/** The tidy counts of a player's tries ({@link FlagTidy}). */
export const tidyOf = (tries: readonly FlagTry[], entries: number): FlagTidy => {
  const realCounts = emptyCounts();
  const realFields: string[] = [];
  let real = 0;
  let lastReal: string | null = null;
  let afterUpdate = 0;
  let siegeOnly = 0;
  const bugs = new Map<string, number>();
  for (const one of tries) {
    if (one.quiet === "siege") siegeOnly += 1;
    else if (one.quiet === "update") afterUpdate += 1;
    else if (one.quiet === "bug") bugs.set(one.bug!.id, (bugs.get(one.bug!.id) ?? 0) + 1);
    else {
      real += 1;
      const shown = one.entries.filter((entry) => entry.quiet === null);
      // The try's kind is its newest real entry's; refused if any real entry was.
      const head = shown[0]!;
      const refused = shown.some((entry) => entry.kind === head.kind && entry.outcome === "refused");
      countEntry(realCounts, { kind: head.kind, outcome: refused ? "refused" : head.outcome });
      realFields.push(...new Set(shown.flatMap((entry) => entry.fields)));
      if (head.time && (lastReal === null || head.time > lastReal)) lastReal = head.time;
    }
  }
  const knownBugs = KNOWN_FLAG_BUGS.filter((bug) => bugs.has(bug.id)).map((bug) => ({
    id: bug.id,
    label: bug.label,
    fixedIn: bug.fixedIn,
    why: bug.why,
    count: bugs.get(bug.id)!,
  }));
  return {
    real,
    realCounts,
    realFields: tally(realFields),
    lastReal,
    afterUpdate,
    siegeOnly,
    knownBugs,
    folded: entries - tries.length,
  };
};

const tally = (names: readonly string[]): { name: string; count: number }[] => {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((one, other) => other.count - one.count || one.name.localeCompare(other.name));
};

interface ReportRow {
  userid: number | string;
  report_username: string;
  username: string | null;
  banned: boolean | null;
  report: unknown;
  ban_reason: unknown;
  violations: number | string | null;
  attack_violations: number | string | null;
  lastupdate_at: Date | string | null;
}

/** The summary of one report row, its entries read, with the yards it names. */
export const summarise = (
  row: ReportRow,
  entries: readonly FlagEntry[],
  yards: ReadonlyMap<string, FlagYard>,
  tries: readonly FlagTry[] = tidyEntries(entries, []).tries,
): FlaggedPlayer => {
  const counts = emptyCounts();
  for (const entry of entries) countEntry(counts, entry);
  const timed = entries.map((entry) => entry.time).filter(Boolean).sort();
  const keys = entries.map((entry) => entry.yardKey).filter((key): key is string => key !== null);
  const ban = row.ban_reason as { message?: unknown; timestamp?: unknown } | null;
  return {
    userid: Number(row.userid),
    username: row.username ?? row.report_username,
    banned: row.banned === true,
    gone: row.username === null,
    violations: Number(row.violations ?? 0),
    attackViolations: Number(row.attack_violations ?? 0),
    counts,
    fields: tally(entries.flatMap((entry) => entry.fields)),
    yards: tally(keys).map(({ name, count }) => ({ ...yardOf(name, yards), count })),
    first: timed[0] ?? null,
    last: timed.at(-1) ?? null,
    entries: entries.length,
    banReason:
      ban && typeof ban.message === "string"
        ? { message: ban.message, time: typeof ban.timestamp === "string" ? ban.timestamp : null }
        : null,
    tidy: tidyOf(tries, entries.length),
  };
};

interface YardRow {
  basesaveid: number | string;
  baseid: string;
  type: string;
  userid: number | string | null;
  username: string | null;
  bot: boolean | null;
}

const ROWLESS: ReadonlySet<string> = new Set(["descent", "inferno-tribe", "mr1-tribe", "event-yard", "wasteland"]);

const splitKey = (key: string): [string, string] => {
  const colon = key.indexOf(":");
  return [key.slice(0, colon), key.slice(colon + 1)];
};

/**
 * The yard a key names: the row {@link yardsByKey} found, else a yard with no
 * save row by its kind, else (a save gone, or an old untagged fight entry)
 * plainly its base id, owner null. Never guesses an owner.
 */
export const yardOf = (key: string, found: ReadonlyMap<string, FlagYard>): FlagYard => {
  const known = found.get(key);
  if (known) return known;
  const [prefix, rest] = splitKey(key);
  if (ROWLESS.has(prefix)) return { key, kind: prefix as FlagYardKind, baseid: rest, owner: null, type: null };
  if (prefix === "save") return { key, kind: "yard", baseid: "", owner: null, type: null };
  return { key, kind: prefix === "own" ? "yard" : "unknown", baseid: rest, owner: null, type: null };
};

/**
 * The yards with a row these keys name, with their owners now and whether
 * each is a bot: "save:N" by save id, "own:B" (an economy entry's own yard)
 * by base id. Yards with no row are left to {@link yardOf}.
 */
const yardsByKey = async (em: EntityManager, keys: readonly string[]): Promise<Map<string, FlagYard>> => {
  const saveids = new Set<string>();
  const baseids = new Set<string>();
  for (const key of keys) {
    const [prefix, id] = splitKey(key);
    if (!/^\d+$/.test(id)) continue;
    if (prefix === "save") saveids.add(id);
    if (prefix === "own") baseids.add(id);
  }
  if (saveids.size === 0 && baseids.size === 0) return new Map();
  const rows = await em.execute<YardRow[]>(
    `SELECT s.basesaveid, s.baseid, s.type, u.userid, u.username, (b.userid IS NOT NULL AND b.state <> 'seeded') AS bot
       FROM bym.save s
       LEFT JOIN bym."user" u ON u.userid = s.saveuserid
       LEFT JOIN bym.bot b ON b.userid = s.saveuserid
      WHERE s.basesaveid = ANY(?::bigint[]) OR s.baseid = ANY(?::text[])`,
    [`{${[...saveids].join(",")}}`, `{${[...baseids].join(",")}}`],
  );
  const out = new Map<string, FlagYard>();
  for (const row of rows) {
    const yard = (key: string): FlagYard => ({
      key,
      kind: "yard",
      baseid: String(row.baseid),
      type: row.type,
      owner:
        row.userid === null || row.username === null
          ? null
          : { userid: Number(row.userid), username: row.username, bot: row.bot === true },
    });
    if (saveids.has(String(row.basesaveid))) out.set(`save:${row.basesaveid}`, yard(`save:${row.basesaveid}`));
    if (baseids.has(String(row.baseid))) out.set(`own:${row.baseid}`, yard(`own:${row.baseid}`));
  }
  return out;
};

const REPORT_COLUMNS = `r.userid, r.username AS report_username, u.username, u.banned, r.report, r.ban_reason,
       r.violations, r.attack_violations, r.lastupdate_at`;

const lastTime = (player: FlaggedPlayer, row: ReportRow): number =>
  player.last ? Date.parse(player.last) : row.lastupdate_at ? new Date(row.lastupdate_at).getTime() : 0;

/** Every flagged player, newest entry first. */
export const listFlaggedPlayers = async (em: EntityManager, limit: number = FLAGGED_PAGE): Promise<FlaggedPlayer[]> => {
  const rows = await em.execute<ReportRow[]>(
    `SELECT ${REPORT_COLUMNS}
       FROM bym.report r
       LEFT JOIN bym."user" u ON u.userid = r.userid
      ORDER BY r.lastupdate_at DESC NULLS LAST, r.userid
      LIMIT ?`,
    [limit],
  );
  const starts = await serverStarts(em);
  const read = rows.map((row) => {
    const entries = readEntries(row.report);
    return { row, entries, tries: tidyEntries(entries, starts).tries };
  });
  const yards = await yardsByKey(
    em,
    read.flatMap(({ entries }) => entries.map((entry) => entry.yardKey).filter((key): key is string => key !== null)),
  );
  return read
    .map(({ row, entries, tries }) => ({ row, player: summarise(row, entries, yards, tries) }))
    .sort((one, other) => lastTime(other.player, other.row) - lastTime(one.player, one.row) || one.player.userid - other.player.userid)
    .map(({ player }) => player);
};

/** One flagged player with every entry, or null when they have no report row. */
export const flaggedPlayer = async (em: EntityManager, userid: number): Promise<FlaggedDetail | null> => {
  const [row] = await em.execute<ReportRow[]>(
    `SELECT ${REPORT_COLUMNS}
       FROM bym.report r
       LEFT JOIN bym."user" u ON u.userid = r.userid
      WHERE r.userid = ?`,
    [userid],
  );
  if (!row) return null;
  const entries = readEntries(row.report);
  const tidied = tidyEntries(entries, await serverStarts(em));
  const yards = await yardsByKey(
    em,
    entries.map((entry) => entry.yardKey).filter((key): key is string => key !== null),
  );
  return {
    player: summarise(row, entries, yards, tidied.tries),
    history: tidied.entries.map((entry) => ({
      ...entry,
      yard: entry.yardKey === null ? null : yardOf(entry.yardKey, yards),
    })),
  };
};
