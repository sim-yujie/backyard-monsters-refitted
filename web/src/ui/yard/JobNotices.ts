import type { CompletedJob } from "@/api/types";
import { attackNoticeRealm, attackNoticeStatsOf, type AttackNoticeStats } from "@/game/attack/attackNoticeStats";
import { labAbility, monsterEntry } from "@/game/monsters/monsterCatalogue";
import { siegeData } from "@/game/combat/rules/siege";
import { SIEGE_LAB_TYPE } from "@/game/yard/jobs";
import { championEntry } from "@/game/yard/championCatalogue";
import { typeName } from "@/game/yard/planner/summary";
import type { YardKind } from "@/game/yard/buildingCostData";
import { formatAmount } from "@/ui/format";
import { attackStatsRow } from "@/ui/attackNotice";
import { RESOURCE_KEYS, RESOURCE_NAMES, type ResourceRealm } from "@/ui/resourceIcon";

/**
 * "3 upgrades finished: Cannon Tower 5, Sniper Tower 3, Silo 7"
 * (`docs/design/yard-buildings.md` §3.1 "Notices").
 *
 * The server's catch-up says what finished in each answer (`completed`). The
 * yard once showed each answer's list as toasts; since #257 the server keeps
 * the same events in the player's notification list instead (one per kind of
 * job in a yard answer, so five upgrades landing in the same second are one
 * line rather than five), and this words each one for the bell's list
 * (`ui/notifications/NotificationPanel.ts`). Every building in a line is a
 * button that selects it, which is where a finished upgrade is looked at and
 * the next one started.
 *
 * What the owner's own `/base/load` finished while they were away is one
 * notification, every kind in it: "While you were away: 2 upgrades finished:
 * Cannon Tower 5, Silo 7" (issue #135). The starter base an empty yard was
 * given is told first, as a sentence of its own: "Your yard is ready: …"
 * (issue #154).
 */

/** The lead-in of the one line for what finished while the player was away. */
export const AWAY_PREFIX = "While you were away: ";

/** One building (or item) a line names. */
export interface JobNoticeItem {
  /** "Cannon Tower 5". */
  readonly label: string;
  /** The building to select on a click, or null for a store item. */
  readonly buildingId: number | null;
}

/** One group: every completed job of one kind in an answer. */
export interface JobNoticeGroup {
  readonly kind: string;
  /** "3 upgrades finished" or "Upgrade finished". */
  readonly heading: string;
  readonly items: readonly JobNoticeItem[];
  /**
   * Set for a kind told as one sentence around its items, "A " + "Map Room"
   * + " was added to your yard", rather than "heading: items".
   */
  readonly tail?: string;
  /**
   * Set for a kind told as a sentence of its own, ahead of the away line's
   * "While you were away" rather than under it: the starter base.
   */
  readonly standalone?: boolean;
  /**
   * On an attack notice that came with its numbers (since 28 Oct): who
   * attacked what, and the numbers, which the line shows as icons on a line of
   * their own instead of the sentence (the heading, kept for the tooltip and
   * the plain text).
   */
  readonly attack?: { readonly subject: string; readonly stats: AttackNoticeStats; readonly realm: ResourceRealm };
}

/** The store buffs a Phase 1 yard can hold, by code (`server/src/game-data/store/storeItems.ts`). */
const STORE_ITEM_NAMES: Readonly<Record<string, string>> = {
  BST: "Sharper Tools",
  CLOD: "Monster Locker overdrive",
  HOD: "Hatchery Overdrive 1",
  HOD2: "Hatchery Overdrive 2",
  HOD3: "Hatchery Overdrive 3",
  POD: "Production Overdrive",
  EXH: "Housing Expansion",
  PRO1: "Protection",
  PRO2: "Holiday Protection",
  PRO3: "Ultimate Protection",
};

/** Singular and plural nouns per kind; a kind a later phase adds reads as "<kind> finished". */
const NOUNS: Readonly<Record<string, readonly [string, string]>> = {
  upgrade: ["upgrade", "upgrades"],
  build: ["build", "builds"],
  fortify: ["fortification", "fortifications"],
  // An Inferno yard's fortify (beta 12; the catch-up's `detail.rune`).
  rune: ["Brimstone rune", "Brimstone runes"],
  unlock: ["unlock", "unlocks"],
  train: ["training", "trainings"],
  research: ["research", "researches"],
  repair: ["repair", "repairs"],
  siege: ["Chaos weapon", "Chaos weapons"],
};

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const headingOf = (kind: string, count: number): string => {
  if (kind === "storeItem") return count === 1 ? "Ran out" : `${count} boosts ran out`;
  if (kind === RADIO_REMOVED) {
    return count === 1 ? "The Radio Tower is gone" : `${count} Radio Towers are gone`;
  }
  if (kind === STARVED) return count === 1 ? "Your champion starved" : `Your champion starved ${count} times`;
  const [one, many] = NOUNS[kind] ?? [kind, kind];
  return count === 1 ? `${capitalise(one)} finished` : `${count} ${many} finished`;
};

/**
 * The catch-up takes every Radio Tower down once and refunds its build cost
 * (`server/src/services/yard/mapRoom.ts`, design §5.7, D15); the next load
 * says so in its away notification.
 */
const RADIO_REMOVED = "radioRemoved";

/**
 * A Map Room 2 yard that had no Map Room is given one by the catch-up
 * (`server/src/services/yard/mapRoom.ts`, owner decision 2026-09-28); the
 * next load says "A Map Room was added to your yard" in its away notification.
 */
const MAP_ROOM_ADDED = "mapRoomAdded";

/**
 * An empty main yard is given the original's starter set once by the
 * catch-up (`server/src/services/yard/starterBase.ts`, issue #154); the next
 * load says "Your yard is ready: a Town Hall and three starter buildings were
 * placed. You also got 1,600 Twigs and 1,600 Pebbles".
 */
const STARTER_BASE = "starterBase";

/**
 * A champion left hungry 24 hours past its feeding time loses a feed, or a
 * food bonus at the top level (`server/src/services/yard/catchUpChampions.ts`,
 * design §7.2, D11).
 */
const STARVED = "starve";

/**
 * An older save's champion egg hatched (eggs were removed on 2026-10-28; the
 * server's catch-up hatches any left, `server/src/services/yard/catchUpChampions.ts`):
 * "Your Drull has hatched!",
 * a sentence of its own, ahead of what finished.
 */
const CHAMPION_HATCH = "championHatch";

/** The hatch sentence. */
const championHatchGroup = (job: CompletedJob): JobNoticeGroup => ({
  kind: CHAMPION_HATCH,
  heading: "Your ",
  items: [{ label: championEntry(String(job.id))?.name ?? "champion", buildingId: null }],
  tail: " has hatched!",
  standalone: true,
});

/**
 * Monsters the catch-up moved from a hatchery into housing, one entry per
 * type with its `count` (`server/src/services/yard/catchUpMonsters.ts`). A
 * busy yard hatches one every few seconds, so a live answer's hatches raise
 * no notification (the housing, the Monsters screen and the dock show them, #142);
 * the away notification says them once: "12 monsters hatched: 10 Pokey, 2 Octo-ooze".
 */
const HATCH = "hatch";

/**
 * Monsters the catch-up removed because housing shrank, one entry per type
 * with its `count` (`catchUpMonsters.ts`, `HOUSING.Cull()`): "Not enough
 * housing: 3 monsters left your yard (2 Pokey, 1 Fang)", every type with its
 * count, even 1 (#347).
 */
const CULL = "cull";

/** How many monsters a hatch entry moved into housing; 1 when it does not say. */
const countOf = (job: CompletedJob): number => {
  const count = Number((job.detail as { count?: unknown }).count);
  return Number.isFinite(count) && count > 0 ? count : 1;
};

/**
 * One of the player's outposts was attacked or taken while they were away
 * (outposts WP8, #187), or their Map Room 1 yard was attacked (bot neighbours
 * §4.8, #242). The server writes the whole sentence
 * (`server/src/services/maproom/v2/outpostNotices.ts`): "Bramble attacked your
 * outpost at (243, 206). It was left 63% damaged, and 1,234 Twigs were
 * looted." Told as a sentence of its own, ahead of what finished; the value
 * is what it says if the server sent no text. An attack notice written since
 * 28 Oct also sends its subject and numbers, shown as icons (less-text job 3).
 */
const SERVER_NOTICES: Readonly<Record<string, string>> = {
  outpostAttacked: "One of your outposts was attacked",
  outpostTaken: "One of your outposts was taken",
  yardAttacked: "Your yard was attacked",
  infernoAttacked: "Your Inferno yard was attacked",
  dominionAttacked: "Your Monster Dominion yard was attacked",
  dominionOutpostLost: "You lost a Monster Dominion outpost",
  dominionStarted: "Monster Dominion has started",
  dominionEnded: "Monster Dominion is over",
};

/** Whether a job is a server-written notice (an attack on a yard or an outpost), told as its own sentence. */
export const isServerNotice = (job: CompletedJob): boolean => Object.hasOwn(SERVER_NOTICES, job.kind);

/** A server-written notice as its own sentence, with no buttons. */
const serverNoticeGroup = (job: CompletedJob): JobNoticeGroup => {
  const { text, subject, stats } = job.detail as { text?: unknown; subject?: unknown; stats?: unknown };
  const numbers = attackNoticeStatsOf(stats);
  return {
    kind: job.kind,
    heading: typeof text === "string" && text !== "" ? text.replace(/\.$/, "") : (SERVER_NOTICES[job.kind] ?? ""),
    items: [],
    tail: "",
    standalone: true,
    ...(numbers &&
      typeof subject === "string" &&
      subject !== "" && { attack: { subject, stats: numbers, realm: attackNoticeRealm(job.kind) } }),
  };
};

const COUNT_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

/** "1,600 Twigs and 1,600 Pebbles", or "" when nothing landed. */
const amountsLabel = (amounts: Record<string, unknown>): string => {
  const parts = RESOURCE_KEYS.flatMap((key) => {
    const amount = Number(amounts[key]);
    return amount > 0 ? [`${formatAmount(amount)} ${RESOURCE_NAMES[key]}`] : [];
  });
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
};

/** The starter base's sentence around its Town Hall button. */
const starterGroup = (job: CompletedJob): JobNoticeGroup => {
  const detail = job.detail as { buildings?: unknown; resources?: unknown };
  const placedCount = Array.isArray(detail.buildings) ? detail.buildings.length : 1;
  const others = Math.max(0, placedCount - 1);
  const count = COUNT_WORDS[others] ?? String(others);
  const placed =
    others === 0
      ? " was placed"
      : ` and ${count} starter building${others === 1 ? "" : "s"} were placed`;
  const amounts = amountsLabel((detail.resources ?? {}) as Record<string, unknown>);
  return {
    kind: STARTER_BASE,
    heading: "Your yard is ready: a ",
    items: [{ label: "Town Hall", buildingId: typeof job.id === "number" ? job.id : null }],
    tail: amounts === "" ? placed : `${placed}. You also got ${amounts}`,
    standalone: true,
  };
};

/** "2,000 Twigs, 2,000 Pebbles, 2,000 Putty refunded", or "nothing refunded" (the storage was full). */
const refundLabel = (detail: Record<string, unknown>): string => {
  const refund = (detail["refund"] ?? {}) as Record<string, unknown>;
  const parts = RESOURCE_KEYS.flatMap((key) => {
    const amount = Number(refund[key]);
    return amount > 0 ? [`${formatAmount(amount)} ${RESOURCE_NAMES[key]}`] : [];
  });
  return parts.length > 0 ? `${parts.join(", ")} refunded` : "nothing refunded (your storage is full)";
};

/** The outpost a job was on, when the main yard's notice tells of one (`server/src/services/yard/finishedOnOutposts.ts`). */
const outpostOf = (job: CompletedJob): string | null => {
  const cell = (job.detail as { outpost?: unknown }).outpost;
  return Array.isArray(cell) ? `(${cell[0]}, ${cell[1]})` : null;
};

/** An item, with its outpost ("Silo 7 at (243, 206)", "4 x Block 5 at …"): nothing to select here then. */
const labelOf = (job: CompletedJob, yard: YardKind = "main"): JobNoticeItem => {
  const outpost = outpostOf(job);
  const item = itemOf(job, yard);
  if (!outpost) return item;
  const times = job.t !== null && job.kind !== HATCH && countOf(job) > 1 ? `${formatAmount(countOf(job))} x ` : "";
  return { label: `${times}${item.label} at ${outpost}`, buildingId: null };
};

/** Most outposts one kind of job names; the rest are a number. */
const OUTPOSTS_NAMED = 6;

const itemOf = (job: CompletedJob, yard: YardKind): JobNoticeItem => {
  if (job.kind === RADIO_REMOVED) return { label: refundLabel(job.detail), buildingId: null };
  if (job.kind === MAP_ROOM_ADDED) {
    return { label: "Map Room", buildingId: typeof job.id === "number" ? job.id : null };
  }
  if (job.kind === STARVED) {
    const entry = championEntry(String(job.id));
    const detail = job.detail as { level?: unknown };
    const top = entry !== undefined && typeof detail.level === "number" && detail.level >= entry.levels;
    return { label: `${entry?.name ?? String(job.id)} lost ${top ? "a food bonus" : "a feed"}`, buildingId: null };
  }
  if (job.kind === "storeItem") {
    const code = String(job.id);
    return { label: STORE_ITEM_NAMES[code] ?? code, buildingId: null };
  }
  if (job.kind === "unlock") {
    const id = String(job.id);
    return { label: monsterEntry(id)?.name ?? id, buildingId: null };
  }
  if (job.kind === HATCH || job.kind === CULL) {
    const id = String(job.id);
    const count = countOf(job);
    const name = monsterEntry(id)?.name ?? id;
    return { label: count === 1 && job.kind === HATCH ? name : `${formatAmount(count)} ${name}`, buildingId: null };
  }
  if (job.kind === "train") {
    // "Fang 4", pointing at the academy that trained it (`catchUpTraining.ts`).
    const id = String(job.id);
    const detail = job.detail as { level?: unknown; academy?: unknown };
    const name = monsterEntry(id)?.name ?? id;
    return {
      label: typeof detail.level === "number" ? `${name} ${detail.level}` : name,
      buildingId: typeof detail.academy === "number" ? detail.academy : null,
    };
  }
  if (job.kind === "research") {
    // "Bolt: Teleportation 1", pointing at the Lab (`catchUpResearch`, `catchUpTraining.ts`).
    const id = String(job.id);
    const detail = job.detail as { rank?: unknown; lab?: unknown };
    const what = `${monsterEntry(id)?.name ?? id}: ${labAbility(id)?.name ?? "ability"}`;
    return {
      label: typeof detail.rank === "number" ? `${what} ${detail.rank}` : what,
      buildingId: typeof detail.lab === "number" ? detail.lab : null,
    };
  }
  if (job.kind === "siege") {
    // "Marilyn Monstroe level 2" from the Chaos Lab, "Marilyn Monstroe ready" from the Factory (WP 6.3).
    const id = String(job.id);
    const detail = job.detail as { level?: unknown; building?: unknown };
    const name = siegeData(id)?.name ?? id;
    return {
      label: job.t === SIEGE_LAB_TYPE && typeof detail.level === "number" ? `${name} level ${detail.level}` : `${name} ready`,
      buildingId: typeof detail.building === "number" ? detail.building : null,
    };
  }
  const buildingId = typeof job.id === "number" ? job.id : null;
  const name = job.t === null ? String(job.id) : typeName(job.t, yard);
  const detail = job.detail as { level?: unknown; fort?: unknown; rune?: unknown };
  const level = typeof detail.level === "number" ? detail.level : null;
  const fort = typeof detail.fort === "number" ? detail.fort : null;
  if (job.kind === "fortify" && typeof detail.rune === "number") {
    return { label: `${name} (rune ${detail.rune})`, buildingId };
  }
  if (job.kind === "fortify" && fort !== null) {
    return { label: `${name} (fortification ${fort})`, buildingId };
  }
  // A new building is level 1, which goes without saying; a prefab says its level.
  if (job.kind === "build" && (level === null || level <= 1)) return { label: name, buildingId };
  return { label: level === null ? name : `${name} ${level}`, buildingId };
};

/**
 * One answer's `completed` list as groups: grouped by kind in the order each
 * kind first appears, the jobs in each in the order they finished.
 */
export const groupCompletedJobs = (completed: readonly CompletedJob[], yard: YardKind = "main"): JobNoticeGroup[] => {
  const starters = completed.filter((job) => job.kind === STARTER_BASE).map(starterGroup);
  const notices = completed.filter(isServerNotice).map(serverNoticeGroup);
  const hatches = completed.filter((job) => job.kind === CHAMPION_HATCH).map(championHatchGroup);
  const byKind = new Map<string, JobNoticeItem[]>();
  /** Jobs of a kind, where an entry can stand for several, and the outposts they were on. */
  const jobsOf = new Map<string, number>();
  const outpostsOf = new Map<string, Set<string>>();
  for (const job of completed) {
    if (job.kind === STARTER_BASE || job.kind === CHAMPION_HATCH || isServerNotice(job)) continue;
    // An Inferno yard's fortify is a Brimstone rune (beta 12): its own group.
    const kind =
      job.kind === "fortify" && typeof (job.detail as { rune?: unknown }).rune === "number" ? "rune" : job.kind;
    const items = byKind.get(kind) ?? [];
    byKind.set(kind, items);
    const outpost = outpostOf(job);
    jobsOf.set(kind, (jobsOf.get(kind) ?? 0) + (outpost ? countOf(job) : 1));
    if (outpost) {
      const named = outpostsOf.get(kind) ?? new Set();
      outpostsOf.set(kind, named.add(outpost));
      if (named.size > OUTPOSTS_NAMED) continue;
    }
    items.push(labelOf(job, yard));
  }
  // A number that is the whole of its line is in the heading already: only the place is left to say.
  for (const job of completed) {
    const outpost = outpostOf(job);
    if (outpost && job.id === `${countOf(job)} buildings` && countOf(job) === jobsOf.get(job.kind))
      byKind.set(job.kind, [{ label: `outpost ${outpost}`, buildingId: null }]);
  }
  for (const [kind, named] of outpostsOf) {
    const more = named.size - OUTPOSTS_NAMED;
    if (more > 0) byKind.get(kind)!.push({ label: `${more} more ${more === 1 ? "outpost" : "outposts"}`, buildingId: null });
  }
  const sumOf = (kind: string): number =>
    completed.reduce((sum, job) => (job.kind === kind ? sum + countOf(job) : sum), 0);
  const hatched = sumOf(HATCH);
  const lost = sumOf(CULL);
  return [
    ...starters,
    ...notices,
    ...hatches,
    ...[...byKind].map(([kind, items]) =>
      kind === MAP_ROOM_ADDED
        ? { kind, heading: "A ", items, tail: " was added to your yard" }
        : kind === CULL
          ? {
              kind,
              heading: `Not enough housing: ${formatAmount(lost)} monster${lost === 1 ? "" : "s"} left your yard (`,
              items,
              tail: ")",
            }
        : kind === HATCH
          ? { kind, heading: hatched === 1 ? "A monster hatched" : `${formatAmount(hatched)} monsters hatched`, items }
          : { kind, heading: headingOf(kind, jobsOf.get(kind) ?? items.length), items },
    ),
  ];
};

/** A group's plain text, as a screen reader and the tests read it. */
export const noticeText = (group: JobNoticeGroup): string => {
  const items = group.items.map((item) => item.label).join(", ");
  return group.tail === undefined ? `${group.heading}: ${items}` : `${group.heading}${items}${group.tail}`;
};

/** What goes after a sentence before the next: ". ", or a space after one that ends itself ("…hatched!"). */
const after = (text: string): string => (/[.!?]$/.test(text) ? " " : ". ");

/**
 * The full stop a line of several sentences ends with ("Bramble attacked your
 * Inferno yard. It was left 30% damaged, and 1,200 Bone were looted."), or ""
 * for a line of one, which reads as a list row ("Upgrade finished: Silo 7").
 */
const finalStop = (text: string): string => (/[.!?] /.test(text) && !/[.!?]$/.test(text) ? "." : "");

/** Sentences joined by {@link after}, a line of several closed by {@link finalStop}. */
const sentences = (texts: readonly string[]): string => {
  const line = texts.reduce((joined, text, index) => (index === 0 ? text : joined + after(joined) + text), "");
  return line + finalStop(line);
};

/** A heading after the away lead-in, where it no longer starts the sentence. */
const awayHeading = (group: JobNoticeGroup): JobNoticeGroup => ({
  ...group,
  heading: group.heading.charAt(0).toLowerCase() + group.heading.slice(1),
});

/**
 * The away line's plain text: "While you were away: 2 upgrades finished:
 * Cannon Tower 5, Silo 7; ran out: Sharper Tools", after any standalone
 * sentence ("Your yard is ready: …. While you were away: …"). Empty for no
 * groups.
 */
export const awayNoticeText = (groups: readonly JobNoticeGroup[]): string => {
  const standalone = groups.filter((group) => group.standalone).map(noticeText);
  const away = groups.filter((group) => !group.standalone);
  const rest = away.map((group) => noticeText(awayHeading(group))).join("; ");
  return sentences([...standalone, ...(away.length === 0 ? [] : [AWAY_PREFIX + rest])]);
};

/** Whether a line is one answer's kind of job (`jobs`) or a whole load's (`away`). */
export type JobLineKind = "jobs" | "away";

/**
 * A notification's plain text: an `away` one as {@link awayNoticeText}, a
 * `jobs` one as its group (its sentences joined, should it hold several).
 */
export const jobLineText = (kind: JobLineKind, completed: readonly CompletedJob[], yard: YardKind = "main"): string => {
  const groups = groupCompletedJobs(completed, yard);
  return kind === "away" ? awayNoticeText(groups) : sentences(groups.map(noticeText));
};

/**
 * A notification as a line of text with every building in it a button that
 * calls `select` with its id, or plain text when `select` is null (a building
 * in another yard than the one open); its buildings named as `yard`'s (an
 * Inferno yard's have their own names). Worded as {@link jobLineText}, except
 * that an attack notice with its numbers comes first, on lines of its own:
 * "Bramble attacked your yard", then the damage and loot as icons.
 */
export const jobLine = (
  kind: JobLineKind,
  completed: readonly CompletedJob[],
  select: ((buildingId: number) => void) | null,
  yard: YardKind = "main",
): HTMLElement => {
  const all = groupCompletedJobs(completed, yard);
  const attacks = all.filter((group) => group.attack !== undefined);
  const groups = all.filter((group) => group.attack === undefined);
  const line = document.createElement("span");
  line.className = kind === "away" ? "job-notice job-notice--away" : "job-notice";
  const standalone = kind === "away" ? groups.filter((group) => group.standalone) : groups;
  const away = kind === "away" ? groups.filter((group) => !group.standalone) : [];
  standalone.forEach((group, index) => {
    if (index > 0) line.append(after(line.textContent ?? ""));
    appendGroup(line, group, select);
  });
  if (away.length > 0) {
    line.append(standalone.length > 0 ? `${after(line.textContent ?? "")}${AWAY_PREFIX}` : AWAY_PREFIX);
    away.forEach((group, index) => {
      if (index > 0) line.append("; ");
      appendGroup(line, awayHeading(group), select);
    });
  }
  line.append(finalStop(line.textContent ?? ""));
  if (attacks.length === 0) return line;
  const rest = document.createElement("span");
  rest.className = "attack-notice__rest";
  rest.append(...line.childNodes);
  line.replaceChildren(...attacks.map(attackBlock), ...(rest.textContent === "" ? [] : [rest]));
  return line;
};

/** "Bramble attacked your yard" over its numbers as icons. */
const attackBlock = (group: JobNoticeGroup): HTMLElement => {
  const block = document.createElement("span");
  block.className = "attack-notice";
  if (group.attack === undefined) return block;
  const subject = document.createElement("span");
  subject.className = "attack-notice__subject";
  subject.textContent = group.attack.subject;
  block.append(subject, attackStatsRow(group.attack.stats, group.attack.realm));
  return block;
};

/** "Heading: " then each item, a building as a button that selects it (or the group's sentence). */
const appendGroup = (
  line: HTMLElement,
  group: JobNoticeGroup,
  select: ((buildingId: number) => void) | null,
): void => {
  line.append(group.tail === undefined ? `${group.heading}: ` : group.heading);
  group.items.forEach((item, index) => {
    if (index > 0) line.append(", ");
    if (item.buildingId === null || select === null) {
      line.append(item.label);
      return;
    }
    const buildingId = item.buildingId;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "job-notice__building";
    button.textContent = item.label;
    button.title = `Show ${item.label}`;
    button.addEventListener("click", () => select(buildingId));
    line.append(button);
  });
  if (group.tail !== undefined) line.append(group.tail);
};
