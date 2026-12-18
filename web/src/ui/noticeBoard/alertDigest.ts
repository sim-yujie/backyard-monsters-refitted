import type { CompletedJob } from "@/api/types";
import type { GameNotification } from "@/api/notifications";
import { monsterEntry } from "@/game/monsters/monsterCatalogue";
import { buildPicture, buttonFile, modernButtonFile } from "@/game/yard/buildButtonArt";
import type { YardKind } from "@/game/yard/buildingCostData";
import { typeName } from "@/game/yard/planner/summary";
import { monsterPortrait, type Portrait } from "@/game/portraits";
import { el } from "@/ui/dom";
import { formatAmount } from "@/ui/format";
import { groupCompletedJobs, isServerNotice, jobLine, noticeText, type JobNoticeGroup } from "@/ui/yard/JobNotices";
import { posterPicture } from "./poster";
import "./alertDigest.css";

/**
 * The Alerts card's rows as a digest (owner, desk 18 Dec 2026: pick C, "My
 * notification in notice board is cluttered"):
 *
 * - each kind of job in an alert is a short headline ("26 repairs finished",
 *   "5 D.A.V.E. hatched") over a row of building or monster pictures, the same
 *   ones once with a "×4" badge, at most six and then a "+N" chip that opens
 *   the rest; a picture shows its building, as the old words' links did;
 * - an attack keeps its own line (who attacked, then damage and loot as icons);
 * - alerts of the same kind on the same yard within an hour are one row
 *   ({@link digestAlerts}). The server joins new ones already
 *   (`server/src/services/notifications/notifications.ts`); this keeps the
 *   older rows, written apart, together too.
 *
 * An achievement or a friend's row keeps its one line of words.
 */

/** At most this many pictures in a row before the "+N" chip. */
export const STRIP_MAX = 6;

/** Whether an alert tells of an attack (its row leads with the swords). */
export const isAttackAlert = (alert: GameNotification): boolean =>
  (alert.kind === "jobs" || alert.kind === "away") && alert.jobs.some(isServerNotice);

/* ── Grouping: one picture per building type or monster ─────────────────── */

/**
 * The square of a building picture a 44 px tile shows, in the picture's
 * pixels, with the picture's `width`: without it the building is a third of
 * the tile.
 *
 * - A Modern picture is 240 × 300, the building in the middle on a
 *   transparent ground. Monster Housing's has its long fence out to the
 *   edges, so its square is round the house only.
 * - Classic draws Flash's build button, a 120 × 160 JPEG with the building in
 *   its lower middle on a light grey studio ground (the Build menu shows it
 *   whole, at 4:5). A plain square crop of it left the building small and low
 *   under the "×4" badge, the tile mostly grey: the Classic row looked pale
 *   (owner, desk alerts-digest1 "classic=fix", 18 Dec 2026). Its square is
 *   round the building too; Monster Housing's round the house, the Block's
 *   round the middle crate, a trap's round the trap.
 */
export interface PicCrop {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly width: number;
}

const MODERN_CROP: PicCrop = { x: 22, y: 48, size: 200, width: 240 };
const MODERN_CROPS: Readonly<Record<number, PicCrop>> = { 15: { x: 58, y: 38, size: 180, width: 240 } };

/** The crop of a type's Modern picture. */
export const modernCrop = (type: number): PicCrop => MODERN_CROPS[type] ?? MODERN_CROP;

const FLASH_CROP: PicCrop = { x: 12, y: 40, size: 96, width: 120 };
/** By button file, as the main yard and the Inferno draw different buttons for a type. */
const FLASH_CROPS: Readonly<Record<string, PicCrop>> = {
  "15.jpg": { x: 36, y: 36, size: 84, width: 120 },
  "17.1.jpg": { x: 26, y: 52, size: 70, width: 120 },
  // The traps are a small thing in the middle of the button.
  "24.jpg": { x: 34, y: 72, size: 52, width: 120 },
  "117.jpg": { x: 38, y: 56, size: 52, width: 120 },
};

/** The crop of a type's Flash build button on a yard of `kind` ({@link buttonFile}). */
export const flashCrop = (type: number, kind: YardKind = "main"): PicCrop => FLASH_CROPS[buttonFile(type, kind)] ?? FLASH_CROP;

/** One picture in a row: every job of one building type (or one monster) in a group. */
export interface AlertPic {
  readonly key: string;
  readonly name: string;
  readonly picture: Portrait | string | null;
  /** How many (buildings, or monsters hatched). */
  readonly count: number;
  /** The buildings it stands for, the first shown on a tap. */
  readonly buildingIds: readonly number[];
  /** A Flash build button (a square picture on its own ground), which fills its tile. */
  readonly flash: boolean;
  /** A building picture's square ({@link modernCrop}, {@link flashCrop}); null for a monster or a Frostmaw still. */
  readonly crop: PicCrop | null;
}

/** One kind of job in an alert: its short headline and its pictures. */
export interface AlertPart {
  readonly kind: string;
  readonly headline: string;
  readonly pics: readonly AlertPic[];
  /** The group's own words, for a kind with no pictures (a boost ran out, a Radio Tower refund). */
  readonly words: string | null;
}

const MONSTER_KINDS: ReadonlySet<string> = new Set(["hatch", "cull", "unlock", "train", "research"]);

const countOf = (job: CompletedJob): number => {
  const count = Number((job.detail as { count?: unknown } | undefined)?.count);
  return Number.isFinite(count) && count > 0 ? count : 1;
};

/** The group a job falls in, as `groupCompletedJobs` sorts them (an Inferno fortify is a rune). */
const groupKindOf = (job: CompletedJob): string =>
  job.kind === "fortify" && typeof (job.detail as { rune?: unknown }).rune === "number" ? "rune" : job.kind;

const numberOr = (value: unknown): number | null => (typeof value === "number" ? value : null);

type OnePic = Omit<AlertPic, "count" | "buildingIds"> & { buildingId: number | null; count: number };

/** A job's picture, or null for one with none (a store boost, a refund). */
const picOf = (job: CompletedJob, yard: YardKind): OnePic | null => {
  const detail = (job.detail ?? {}) as Record<string, unknown>;
  if (MONSTER_KINDS.has(job.kind)) {
    const id = String(job.id);
    return {
      key: `m:${id}`,
      name: monsterEntry(id)?.name ?? id,
      picture: monsterPortrait(id, "icon"),
      flash: false,
      crop: null,
      count: job.kind === "hatch" || job.kind === "cull" ? countOf(job) : 1,
      buildingId: job.kind === "train" ? numberOr(detail["academy"]) : job.kind === "research" ? numberOr(detail["lab"]) : null,
    };
  }
  if (typeof job.t !== "number") return null;
  const art = buildPicture(job.t, yard);
  return {
    key: `b:${job.t}`,
    name: typeName(job.t, yard),
    picture: art.url,
    flash: !art.modern,
    crop: !art.modern ? flashCrop(job.t, yard) : modernButtonFile(job.t, yard) !== null ? modernCrop(job.t) : null,
    count: 1,
    buildingId: job.kind === "siege" ? numberOr(detail["building"]) : typeof job.id === "number" ? job.id : null,
  };
};

/** A group's pictures: the same building type or monster once, with its count, in the order first seen. */
export const groupPics = (jobs: readonly CompletedJob[], yard: YardKind): AlertPic[] => {
  const byKey = new Map<string, { pic: AlertPic; ids: number[]; count: number }>();
  for (const job of jobs) {
    const one = picOf(job, yard);
    if (!one) continue;
    const { buildingId, count, ...pic } = one;
    const entry = byKey.get(pic.key) ?? { pic: { ...pic, count: 0, buildingIds: [] }, ids: [], count: 0 };
    entry.count += count;
    if (buildingId !== null) entry.ids.push(buildingId);
    byKey.set(pic.key, entry);
  }
  return [...byKey.values()].map(({ pic, ids, count }) => ({ ...pic, count, buildingIds: ids }));
};

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A part's headline: "5 D.A.V.E. hatched" for one kind of monster; one job
 * says what it was ("Upgrade finished: Town Hall 4"); several, the group's
 * heading ("26 repairs finished").
 */
const headlineOf = (group: JobNoticeGroup, pics: readonly AlertPic[]): string => {
  if (group.kind === "hatch" && pics.length === 1 && pics[0]) {
    const { count, name } = pics[0];
    return count === 1 ? `${name} hatched` : `${formatAmount(count)} ${name} hatched`;
  }
  if (group.kind === "cull") return capitalise(group.heading.replace(/^Not enough housing: /, "").replace(/ \($/, "")) + " (no housing)";
  return group.tail === undefined && group.items.length > 1 ? group.heading : noticeText(group);
};

/** An alert's kinds of job as parts (attack notices left out: their own line draws them). */
export const alertParts = (alert: GameNotification, yard: YardKind): AlertPart[] =>
  groupCompletedJobs(alert.jobs, yard)
    .filter((group) => !alert.jobs.some((job) => job.kind === group.kind && isServerNotice(job)))
    .map((group) => {
      const jobs = alert.jobs.filter((job) => groupKindOf(job) === group.kind);
      const pics = groupPics(jobs, yard);
      const pictured = pics.length > 0 && group.tail === undefined;
      return {
        kind: group.kind,
        headline: headlineOf(group, pics),
        pics: pictured ? pics : [],
        words: pictured || group.tail !== undefined ? null : group.items.map((item) => item.label).join(", "),
      };
    });

/* ── Drawing ─────────────────────────────────────────────────────────── */

/** Rows the player opened past six ("+N"), by alert id, so a redraw keeps them open. */
const openStrips = new Set<number>();

/** Forgets the rows opened past six (tests). */
export const resetOpenStrips = (): void => openStrips.clear();

type Select = ((buildingId: number) => void) | null;

const picLabel = (pic: AlertPic): string => (pic.count > 1 ? `${pic.name} ×${formatAmount(pic.count)}` : pic.name);

/** One picture: a button that shows its building when it has one in the yard on screen. */
const picTile = (pic: AlertPic, select: Select): HTMLElement => {
  const id = pic.buildingIds[0];
  const tappable = select !== null && id !== undefined;
  const tile = tappable ? el("button", "nb-pic") : el("span", "nb-pic");
  if (tile instanceof HTMLButtonElement) tile.type = "button";
  if (pic.flash) tile.classList.add("nb-pic--flash");
  if (pic.crop) {
    // The image's width and offsets in % of the square tile (as the champion crops, `portraits.ts`).
    const { x, y, size, width } = pic.crop;
    tile.classList.add("nb-pic--crop");
    tile.style.setProperty("--crop-size", `${((width / size) * 100).toFixed(1)}%`);
    tile.style.setProperty("--crop-x", `${((-x / size) * 100).toFixed(1)}%`);
    tile.style.setProperty("--crop-y", `${((-y / size) * 100).toFixed(1)}%`);
  }
  if (pic.picture !== null) {
    const image = posterPicture(pic.picture, "nb-pic__img");
    const clip = el("span", "nb-pic__clip");
    clip.append(image);
    tile.append(clip);
  }
  if (pic.count > 1) tile.append(el("span", "nb-pic__n", `×${formatAmount(pic.count)}`));
  const label = picLabel(pic);
  tile.title = tappable ? `Show ${pic.name}` : label;
  tile.setAttribute("aria-label", tappable ? `Show ${label}` : label);
  if (tappable) tile.addEventListener("click", () => select(id));
  return tile;
};

/** A part's pictures, at most six, else five and "+N" (the buildings or monsters left), which opens the rest. */
const strip = (alertId: number, pics: readonly AlertPic[], select: Select, redraw: () => void): HTMLElement => {
  const row = el("span", "nb-strip");
  const open = openStrips.has(alertId);
  const shown = open || pics.length <= STRIP_MAX ? pics : pics.slice(0, STRIP_MAX - 1);
  row.append(...shown.map((pic) => picTile(pic, select)));
  if (shown.length < pics.length) {
    const rest = pics.slice(shown.length);
    const more = el("button", "nb-strip__more", `+${formatAmount(rest.reduce((sum, pic) => sum + pic.count, 0))}`);
    more.type = "button";
    more.title = rest.map(picLabel).join(", ");
    more.setAttribute("aria-label", `Show all: ${more.title}`);
    more.addEventListener("click", (event) => {
      // Opening the rest is not reading the alert.
      event.stopPropagation();
      openStrips.add(alertId);
      redraw();
    });
    row.append(more);
  }
  return row;
};

/** The attack notices of an alert as the old line drew them (the attacker, then damage and loot as icons). */
const attackLine = (alert: GameNotification, yard: YardKind): HTMLElement | null => {
  const attacks = alert.jobs.filter(isServerNotice);
  return attacks.length === 0 ? null : jobLine("jobs", attacks, null, yard);
};

/**
 * An alert's line: its attack, then per kind of job a headline with its
 * pictures under it. Null for an achievement or a friend, which keep their
 * words.
 */
export const digestLine = (alert: GameNotification, yard: YardKind, select: Select, redraw: () => void): HTMLElement | null => {
  if (alert.kind === "achievement" || alert.kind === "friend") return null;
  const line = el("span", "nb-digest");
  const attack = attackLine(alert, yard);
  if (attack) line.append(attack);
  for (const part of alertParts(alert, yard)) {
    const block = el("span", "nb-digest__part");
    block.append(el("span", "nb-digest__head", part.headline));
    if (part.pics.length > 0) block.append(strip(alert.id, part.pics, select, redraw));
    else if (part.words) block.append(el("span", "nb-digest__words", part.words));
    line.append(block);
  }
  return line;
};

/* ── Merging rows ────────────────────────────────────────────────────── */

/** An alert that may stand for several the server wrote: `ids` are all of them, newest first. */
export type DigestAlert = GameNotification & { readonly ids: readonly number[] };

/** Alerts this close to the newest of a run merge: an hour (as the server's join). */
export const DIGEST_WINDOW_S = 60 * 60;

/** What makes two alerts "the same kind": the yard, and the kinds of job in them. Null: never merged. */
const digestKey = (alert: GameNotification): string | null => {
  if (alert.kind === "achievement" || alert.kind === "friend" || isAttackAlert(alert)) return null;
  const kinds = [...new Set(alert.jobs.map(groupKindOf))].sort();
  return kinds.length === 0 ? null : `${alert.baseid ?? "main"}|${alert.inferno === true}|${kinds.join(",")}`;
};

/**
 * The list with each run of the same kind of alert on the same yard, the
 * oldest at most an hour before the newest, merged into one: its jobs
 * together, unread if any is, timed by the newest. The list is newest first,
 * and so is the result.
 */
export const digestAlerts = (list: readonly GameNotification[]): DigestAlert[] => {
  const out: DigestAlert[] = [];
  let runKey: string | null = null;
  for (const alert of list) {
    const key = digestKey(alert);
    const last = out[out.length - 1];
    if (last && key !== null && key === runKey && last.at - alert.at <= DIGEST_WINDOW_S) {
      out[out.length - 1] = {
        ...last,
        jobs: [...last.jobs, ...alert.jobs],
        read: last.read && alert.read,
        ids: [...last.ids, alert.id],
      };
      continue;
    }
    out.push({ ...alert, ids: [alert.id] });
    runKey = key;
  }
  return out;
};

/** The ids a row stands for (several for a merged one). */
export const alertIds = (alert: GameNotification): readonly number[] => (alert as Partial<DigestAlert>).ids ?? [alert.id];
