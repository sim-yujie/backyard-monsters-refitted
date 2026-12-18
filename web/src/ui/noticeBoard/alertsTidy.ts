import type { CompletedJob } from "@/api/types";
import type { GameNotification } from "@/api/notifications";
import { monsterEntry } from "@/game/monsters/monsterCatalogue";
import { buildPicture } from "@/game/yard/buildButtonArt";
import type { YardKind } from "@/game/yard/buildingCostData";
import { typeName } from "@/game/yard/planner/summary";
import { monsterPortrait, type Portrait } from "@/game/portraits";
import { el } from "@/ui/dom";
import { formatAmount } from "@/ui/format";
import { groupCompletedJobs, jobLine, noticeText, type JobNoticeGroup } from "@/ui/yard/JobNotices";
import { posterPicture } from "./poster";
import "./alertsTidy.css";

/**
 * PROTOTYPE (proto/alerts-tidy, owner 18 Dec 2026: "My notification in notice
 * board is cluttered"). Three tidier looks for the Today tab's Alerts card,
 * switched with the dev flag `?alerts=a|b|c` (no flag: today's look):
 *
 * - **a** Picture strip: one short headline per alert, then a row of building
 *   or monster pictures, the same ones grouped with a "×4" badge, at most six
 *   and a "+N" chip that opens the rest. A picture still shows its building.
 * - **b** Collapsed: one line per alert (headline + time); a chevron opens the
 *   grouped list in place as compact chips ("Housing ×4"), still tappable.
 * - **c** Digest: alerts of the same kind on the same yard within an hour are
 *   one row ("22 repairs finished" for 7 + 2 + 8 + 5), drawn as a.
 *
 * All display-only: the server writes and keeps the alerts as before.
 */
export type AlertsLook = "today" | "a" | "b" | "c";

export const alertsLook = (): AlertsLook => {
  try {
    const flag = new URLSearchParams(window.location.search).get("alerts");
    return flag === "a" || flag === "b" || flag === "c" ? flag : "today";
  } catch {
    return "today";
  }
};

/** At most this many pictures in a strip before the "+N" chip. */
export const STRIP_MAX = 6;

/** The server-written notices with their own sentence (`JobNotices.ts` SERVER_NOTICES). */
const NOTICE_KINDS: ReadonlySet<string> = new Set(["outpostAttacked", "outpostTaken", "yardAttacked", "infernoAttacked"]);

/** Whether an alert tells of an attack (its row leads with the swords). */
export const isAttackAlert = (alert: GameNotification): boolean =>
  (alert.kind === "jobs" || alert.kind === "away") && alert.jobs.some((job) => NOTICE_KINDS.has(job.kind));

/* ── Grouping: one picture per building type or monster ─────────────────── */

/** One picture in a strip: every job of one building type (or one monster) in a group. */
export interface AlertPic {
  readonly key: string;
  readonly name: string;
  readonly picture: Portrait | string | null;
  /** How many (buildings, or monsters hatched). */
  readonly count: number;
  /** The buildings it stands for, the first shown on a tap. */
  readonly buildingIds: readonly number[];
  /** The building's Modern picture (a transparent ground) rather than a Flash button. */
  readonly modern: boolean;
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

/** A job's picture, or null for one with none (a store boost, a refund). */
const picOf = (job: CompletedJob, yard: YardKind): Omit<AlertPic, "count" | "buildingIds"> & { buildingId: number | null; count: number } | null => {
  const detail = (job.detail ?? {}) as Record<string, unknown>;
  if (MONSTER_KINDS.has(job.kind)) {
    const id = String(job.id);
    return {
      key: `m:${id}`,
      name: monsterEntry(id)?.name ?? id,
      picture: monsterPortrait(id, "icon"),
      modern: true,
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
    modern: art.modern,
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

/** "5 D.A.V.E. hatched" for one kind of monster; the group's own heading otherwise ("26 repairs finished"). */
const headlineOf = (group: JobNoticeGroup, pics: readonly AlertPic[]): string => {
  if (group.kind === "hatch" && pics.length === 1 && pics[0]) {
    const { count, name } = pics[0];
    return count === 1 ? `${name} hatched` : `${formatAmount(count)} ${name} hatched`;
  }
  if (group.kind === "cull") return capitalise(group.heading.replace(/^Not enough housing: /, "").replace(/ \($/, "")) + " (no housing)";
  return group.tail === undefined ? group.heading : noticeText(group);
};

/** An alert's kinds of job as parts (attack notices left out: their own block draws them). */
export const alertParts = (alert: GameNotification, yard: YardKind): AlertPart[] =>
  groupCompletedJobs(alert.jobs, yard)
    .filter((group) => group.attack === undefined && !NOTICE_KINDS.has(group.kind))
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

/* ── Look a: the picture strip ───────────────────────────────────────── */

/** Strips the player opened past six ("+N"), by alert id, so a redraw keeps them open. */
const openStrips = new Set<number>();
/** Rows opened in look b, by alert id. */
const openRows = new Set<number>();

type Select = ((buildingId: number) => void) | null;

/** One picture: a button that shows its building when it has one in the yard on screen. */
const picTile = (pic: AlertPic, select: Select, small = false): HTMLElement => {
  const id = pic.buildingIds[0];
  const tappable = select !== null && id !== undefined;
  const tile = tappable ? el("button", "nb-pic") : el("span", "nb-pic");
  if (tile instanceof HTMLButtonElement) tile.type = "button";
  if (small) tile.classList.add("nb-pic--small");
  if (!pic.modern) tile.classList.add("nb-pic--flash");
  if (pic.picture !== null) tile.append(posterPicture(pic.picture, "nb-pic__img"));
  if (pic.count > 1) tile.append(el("span", "nb-pic__n", `×${formatAmount(pic.count)}`));
  const label = pic.count > 1 ? `${pic.name} ×${formatAmount(pic.count)}` : pic.name;
  tile.title = tappable ? `Show ${pic.name}` : label;
  tile.setAttribute("aria-label", tappable ? `Show ${label}` : label);
  if (tappable) tile.addEventListener("click", () => select(id));
  return tile;
};

/** A part's pictures, at most six then "+N" (the number of buildings or monsters left), which opens the rest. */
const strip = (alertId: number, pics: readonly AlertPic[], select: Select, redraw: () => void): HTMLElement => {
  const row = el("span", "nb-strip");
  const open = openStrips.has(alertId);
  const shown = open || pics.length <= STRIP_MAX ? pics : pics.slice(0, STRIP_MAX - 1);
  row.append(...shown.map((pic) => picTile(pic, select)));
  if (shown.length < pics.length) {
    const rest = pics.slice(shown.length);
    const more = el("button", "nb-strip__more", `+${formatAmount(rest.reduce((sum, pic) => sum + pic.count, 0))}`);
    more.type = "button";
    more.title = rest.map((pic) => (pic.count > 1 ? `${pic.name} ×${pic.count}` : pic.name)).join(", ");
    more.setAttribute("aria-label", `Show all: ${more.title}`);
    more.addEventListener("click", (event) => {
      event.stopPropagation();
      openStrips.add(alertId);
      redraw();
    });
    row.append(more);
  }
  return row;
};

/** The attack notices of an alert, as today's look draws them (the attacker, then damage and loot as icons). */
const attackLine = (alert: GameNotification, yard: YardKind): HTMLElement | null => {
  const attacks = alert.jobs.filter((job) => NOTICE_KINDS.has(job.kind));
  return attacks.length === 0 ? null : jobLine("jobs", attacks, null, yard);
};

/**
 * Look a's words for an alert: per kind of job a headline, under it the
 * pictures. Returns null for an alert it does not draw (an achievement, a
 * friend), which keeps today's line.
 */
export const pictureLine = (alert: GameNotification, yard: YardKind, select: Select, redraw: () => void): HTMLElement | null => {
  if (alert.kind === "achievement" || alert.kind === "friend") return null;
  const line = el("span", "nb-tidy nb-tidy--a");
  const attack = attackLine(alert, yard);
  if (attack) line.append(attack);
  for (const part of alertParts(alert, yard)) {
    const block = el("span", "nb-tidy__part");
    block.append(el("span", "nb-tidy__head", part.headline));
    if (part.pics.length > 0) block.append(strip(alert.id, part.pics, select, redraw));
    else if (part.words) block.append(el("span", "nb-tidy__words", part.words));
    line.append(block);
  }
  return line;
};

/* ── Look b: collapsed rows ──────────────────────────────────────────── */

/** "Housing ×4" with a small picture, a button that shows the building. */
const chip = (pic: AlertPic, select: Select): HTMLElement => {
  const tile = picTile(pic, select, true);
  tile.classList.add("nb-chip");
  tile.querySelector(".nb-pic__n")?.remove();
  tile.append(el("span", "nb-chip__name", pic.name));
  if (pic.count > 1) tile.append(el("span", "nb-chip__n", `×${formatAmount(pic.count)}`));
  return tile;
};

/** Look b's headline: the attacker, or every part's headline in one line. */
const collapsedHeadline = (alert: GameNotification, parts: readonly AlertPart[]): string => {
  const subjects = alert.jobs
    .filter((job) => NOTICE_KINDS.has(job.kind))
    .map((job) => {
      const { subject, text } = (job.detail ?? {}) as { subject?: unknown; text?: unknown };
      return typeof subject === "string" && subject !== "" ? subject : typeof text === "string" ? text.split(". ")[0] ?? "" : "";
    });
  return [...subjects, ...parts.map((part) => part.headline)].filter((one) => one !== "").join(" · ");
};

/**
 * Look b's words for an alert: one headline line and a chevron; opened, the
 * grouped list as chips (and an attack's numbers). Null for an achievement or
 * a friend, which keep today's line (one short line already).
 */
export const collapsedLine = (alert: GameNotification, yard: YardKind, select: Select, redraw: () => void): HTMLElement | null => {
  if (alert.kind === "achievement" || alert.kind === "friend") return null;
  const parts = alertParts(alert, yard);
  const line = el("span", "nb-tidy nb-tidy--b");
  const top = el("span", "nb-tidy__top");
  top.append(el("span", "nb-tidy__head", collapsedHeadline(alert, parts)));
  const attack = attackLine(alert, yard);
  const hasMore = attack !== null || parts.some((part) => part.pics.length > 0 || part.words);
  const open = hasMore && openRows.has(alert.id);
  if (hasMore) {
    const chevron = el("button", `nb-tidy__chevron${open ? " nb-tidy__chevron--open" : ""}`);
    chevron.type = "button";
    chevron.setAttribute("aria-expanded", String(open));
    chevron.setAttribute("aria-label", open ? "Hide the list" : "Show the list");
    chevron.addEventListener("click", (event) => {
      event.stopPropagation();
      if (openRows.has(alert.id)) openRows.delete(alert.id);
      else openRows.add(alert.id);
      redraw();
    });
    top.append(chevron);
  }
  line.append(top);
  if (open) {
    const panel = el("span", "nb-tidy__panel");
    if (attack) {
      attack.querySelector(".attack-notice__subject")?.remove();
      panel.append(attack);
    }
    for (const part of parts) {
      const chips = el("span", "nb-chips");
      if (part.pics.length > 0) chips.append(...part.pics.map((pic) => chip(pic, select)));
      else if (part.words) chips.append(el("span", "nb-tidy__words", part.words));
      if (chips.childElementCount > 0) panel.append(chips);
    }
    line.append(panel);
  }
  return line;
};

/* ── Look c: the digest ──────────────────────────────────────────────── */

/** An alert that may stand for several the server wrote: `ids` are all of them, newest first. */
export type DigestAlert = GameNotification & { readonly ids: readonly number[] };

/** Alerts this close to the newest of a run merge (an hour). */
export const DIGEST_WINDOW_S = 60 * 60;

/** What makes two alerts "the same kind": the yard, and the kinds of job in them. Null: never merged. */
const digestKey = (alert: GameNotification): string | null => {
  if (alert.kind === "achievement" || alert.kind === "friend" || isAttackAlert(alert)) return null;
  const kinds = [...new Set(alert.jobs.map(groupKindOf))].sort();
  return kinds.length === 0 ? null : `${alert.baseid ?? "main"}|${alert.inferno === true}|${kinds.join(",")}`;
};

/**
 * The list with each run of the same kind of alert on the same yard, the
 * newest of it at most an hour after the oldest, merged into one: its jobs
 * together, read only if all are, timed by the newest. The list is newest
 * first, and so is the result.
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

/** The ids an alert row stands for (several in look c). */
export const alertIds = (alert: GameNotification): readonly number[] =>
  (alert as Partial<DigestAlert>).ids ?? [alert.id];
