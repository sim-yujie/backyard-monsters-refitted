import { h, type Child } from "../../admin/dom";
import { plural } from "../../admin/format";
import { checkChange, refusalOf, saveChange, type CatalogueEvent, type Change, type CheckResult, type NumberValue, type Overlap, type Preview, type Refusal, type ScheduleView, type WeekendRules } from "../../admin/eventsApi";
import { fmt, labelSaysUnit, lengthWords, REPEAT_WORDS, shown, valueText } from "../../admin/eventsModel";
import { errorWords } from "../../admin/shiny";
import type { Desk } from "../frame";
import { btn, errorBox, Region } from "../parts";
import { Ask, type Question } from "./page";

/**
 * A change to the schedule: the server checks it while the owner edits, its
 * own preview is what the question says, and nothing is saved before "Yes".
 * Every rule is the server's (`services/events`).
 */

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const span = (run: { startsAt: number; endsAt: number }, now: number): string => `${fmt.day(run.startsAt, now)} to ${fmt.day(run.endsAt, now)}`;

const RULE_WORDS: Readonly<Record<string, (value: number) => string>> = {
  hours: (value) => `${value} hours`,
  announceHours: (value) => `${value} hours`,
  checkinGlimmers: (value) => `${value} Glimmers`,
};

/** What the owner reads before "Yes", one line each. */
export const previewLines = (preview: Preview, overlaps: readonly Overlap[], schedule: Pick<ScheduleView, "now" | "weekend">, event?: CatalogueEvent): string[] => {
  const { now, weekend } = schedule;
  const boost = (id: unknown): string => weekend.boosts.find((one) => one.id === id)?.name ?? String(id);
  const inHours = event?.kind === "weekend";
  const was = <T>(value: T | undefined, before: T | undefined, show: (value: T) => string): string => (preview.was && before !== undefined && value !== undefined && !same(value, before) ? ` (was ${show(before)})` : "");
  const beside = overlaps.length ? `Runs at the same time as ${[...overlaps].sort((a, b) => a.startsAt - b.startsAt).map((one) => `${one.name} (${span(one, now)})`).join(", ")}. That is allowed.` : "Nothing else runs at that time.";
  const lock = preview.lockFrom ? `From ${fmt.when(preview.lockFrom, now)} it is locked: it cannot be changed or stopped.` : null;
  const lines: (string | null)[] = [];
  if (preview.action === "cancel") {
    const cancels = preview.cancels;
    lines.push("It will not run. Players never see it.");
    for (const run of cancels?.runs ?? []) lines.push(`Cancelled: ${span(run, now)}`);
    if (cancels?.endless) lines.push("Every run after that is cancelled too: it stops repeating.");
    else if (cancels && cancels.count !== null && cancels.count > cancels.runs.length) lines.push(`And ${cancels.count - cancels.runs.length} more.`);
    if (preview.repeat && preview.repeat !== "once" && preview.scope !== "later") lines.push("Later runs stay as they are.");
  } else if (preview.action === "weekend") {
    const side = (one: { how: string; boost: unknown; name: string; line: string } | undefined): string => (!one || one.how === "skipped" || !one.boost ? "no boost" : `${one.name}${one.line ? `, ${one.line}` : ""}`);
    if (preview.startsAt && preview.endsAt) lines.push(`${fmt.when(preview.startsAt, now)} to ${fmt.when(preview.endsAt, now)}`);
    lines.push(`This weekend: ${side(preview.weekend?.after)}`, `It was: ${side(preview.weekend?.before)}`, "Other weekends keep their turn.", preview.weekend?.after.how === "skipped" ? null : beside, lock);
  } else if (preview.action === "weekendRules") {
    lines.push(`From the weekend of ${fmt.day(preview.appliesFrom ?? preview.startsAt ?? now, now)}. A boost that is running keeps its rules.`);
    const value = (field: string, raw: unknown): string => {
      if (Array.isArray(raw)) return raw.map(boost).join(", ");
      if (raw && typeof raw === "object") return Object.entries(raw).map(([id, percent]) => `${boost(id)} ${String(percent)}%`).join(", ");
      if (field === "startsAt" && typeof raw === "number") return fmt.when(raw, now);
      return typeof raw === "number" ? (RULE_WORDS[field]?.(raw) ?? String(raw)) : String(raw);
    };
    for (const change of preview.changes ?? []) lines.push(`${change.label}: ${value(change.field, change.to)} (was ${value(change.field, change.from)})`);
    for (const one of preview.weekends ?? []) lines.push(`${fmt.day(one.startsAt, now)}: ${one.boost ? `${one.name}, ${one.percent}%` : "no boost"}`);
  } else {
    const before = preview.was ?? undefined;
    if (preview.startsAt) lines.push(`Starts ${fmt.whenY(preview.startsAt)}${was(preview.startsAt, before?.startsAt, fmt.whenY)}`);
    if (preview.endsAt) lines.push(`Ends ${fmt.whenY(preview.endsAt)}${was(preview.endsAt, before?.endsAt, fmt.whenY)}`);
    if (preview.hours) lines.push(`Lasts ${lengthWords(preview.hours, inHours)}${was(preview.hours, before?.hours, (hours) => lengthWords(hours, inHours))}`);
    if (preview.repeat) lines.push(`Repeats: ${REPEAT_WORDS[preview.repeat].toLowerCase()}${was(preview.repeat, before?.repeat, (repeat) => REPEAT_WORDS[repeat].toLowerCase())}`);
    if (preview.affects && preview.repeat !== "once") lines.push(`Changes: ${preview.affects.charAt(0).toLowerCase()}${preview.affects.slice(1)}`);
    const old = (before?.numbers ?? null) as Exclude<typeof before, undefined>["numbers"] | null;
    for (const field of event?.numbers ?? []) {
      const value = preview.numbers?.[field.key];
      if (value === undefined) continue;
      const earlier = old ? ((old as unknown as Record<string, NumberValue>)[field.key] ?? undefined) : undefined;
      const unit = Array.isArray(value) && !labelSaysUnit(field) ? ` (${field.unit})` : "";
      if (Array.isArray(value) && Array.isArray(earlier) && !same(value, earlier)) {
        const changed = value.flatMap((one, i) => (one === earlier[i] ? [] : [`${field.parts?.[i] ?? `Part ${i + 1}`} ${shown(one, field)} (was ${shown(earlier[i] ?? 0, field)})`]));
        lines.push(`${field.label}${unit}: ${changed.join(", ")}`);
      } else lines.push(`${field.label}${unit}: ${valueText(field, value).replaceAll(" · ", ", ")}${was(value, earlier, (one) => valueText(field, one))}`);
    }
    for (const run of preview.nextRuns ?? []) lines.push(`Then again: ${span(run, now)}`);
    lines.push(beside, lock);
  }
  return [...lines.filter((line): line is string => line !== null), "All times are Singapore time."];
};

const titleOf = (preview: Preview, name: string, now: number): { question: string; yes: string } => {
  switch (preview.action) {
    case "cancel":
      return preview.scope === "later" ? { question: `Cancel ${name}, this run and all later ones?`, yes: "Yes, cancel them" } : { question: `Cancel this run of ${name}?`, yes: "Yes, cancel it" };
    case "weekend":
      return { question: `Change the weekend of ${preview.startsAt ? fmt.day(preview.startsAt, now) : "that day"}?`, yes: "Yes, change it" };
    case "weekendRules":
      return { question: "Change every weekend from then on?", yes: "Yes, save the rules" };
    case "create":
      return { question: `Plan ${name}?`, yes: "Yes, plan it" };
    case "restore":
      return { question: `Bring ${name} back?`, yes: "Yes, bring it back" };
    default:
      return { question: `Change ${name}?`, yes: "Yes, save it" };
  }
};

export interface ChangeOptions {
  readonly desk: Desk;
  readonly key: string;
  readonly schedule: () => ScheduleView;
  readonly event?: CatalogueEvent | undefined;
  readonly look?: Question["look"];
  /** Moves the start to the earliest the server takes. */
  readonly earliest?: (at: number) => void;
  readonly saved: (schedule: ScheduleView) => void;
  /** Somebody or something else changed the schedule: read it again. */
  readonly stale: () => void;
  readonly delayMs?: number;
}

/** Checks one change and asks before saving it. */
export class ChangeBox {
  readonly element: HTMLElement;
  private readonly notes = new Region(h("div", { attrs: { role: "status" } }));
  private readonly ask: Ask;
  private key = "";
  private change: Change | null = null;
  private result: CheckResult | null = null;
  private error: string | null = null;
  private label = "Save";
  private idle = "";
  private timer = 0;

  constructor(private readonly options: ChangeOptions) {
    this.ask = new Ask(options.key, { label: "Save", question: "", yes: "", run: () => Promise.resolve(), off: true });
    this.element = h("div", { class: "changebox" }, this.notes.element, this.ask.element);
  }

  /** `idle`: why there is nothing to save yet. */
  set(change: Change | null, label: string, idle = ""): void {
    const key = JSON.stringify(change);
    this.label = label;
    this.idle = idle;
    if (key === this.key) return this.draw();
    this.key = key;
    this.change = change;
    this.result = null;
    this.error = null;
    this.ask.back();
    window.clearTimeout(this.timer);
    if (change) this.timer = window.setTimeout(() => void this.look(), this.options.delayMs ?? 350);
    this.draw();
  }

  stop(): void {
    window.clearTimeout(this.timer);
  }

  private async look(): Promise<void> {
    const { key, change } = this;
    if (!change) return;
    let result: CheckResult | null = null;
    let error: string | null = null;
    try {
      result = await checkChange(change);
    } catch (err) {
      const refusal = refusalOf(err);
      if (refusal) result = { ok: false, refusal, overlaps: [], preview: null };
      else error = errorWords(err);
    }
    if (key !== this.key) return;
    this.result = result;
    this.error = error;
    this.draw();
  }

  private async save(): Promise<void> {
    const { desk, schedule, saved, stale } = this.options;
    try {
      const answer = await saveChange(this.change!, schedule().version);
      desk.say(answer.saved.summary || "Saved.");
      saved(answer.schedule);
    } catch (err) {
      const refusal = refusalOf(err);
      if (!refusal) throw err;
      this.result = { ok: false, refusal, overlaps: [], preview: null };
      if (["changedElsewhere", "notFound", "locked", "ended"].includes(refusal.reason)) stale();
      desk.say(refusal.error);
    }
  }

  private refusal(refusal: Refusal): Child {
    const { earliest, schedule } = this.options;
    const at = refusal.earliestStart;
    return h("div", { class: "fail", attrs: { role: "alert" } }, h("p", {}, refusal.error), at && earliest ? btn(`Start ${fmt.when(at, schedule().now)} instead`, () => earliest(at), { look: "small", key: "earliest" }) : null);
  }

  private draw(): void {
    const { event, look = "primary", schedule } = this.options;
    const { change, result, error, label } = this;
    const view = schedule();
    const preview = result?.ok ? result.preview : null;
    const readOnly = view.source === "fallback";
    const refused = result?.refusal ?? null;
    this.notes.show([refused, error, change === null, this.idle, readOnly, preview === null, result?.overlaps.length], () => [
      readOnly ? h("p", { class: "need" }, "The schedule could not be read, so nothing can be changed now.") : null,
      refused ? this.refusal(refused) : null,
      error ? errorBox(`It could not be checked: ${error}`, () => void this.look()) : null,
      !readOnly && change === null && this.idle ? h("p", { class: "quiet" }, this.idle) : null,
      preview && change?.action !== "cancel" && result!.overlaps.length ? h("p", { class: "care-note" }, `${plural(result!.overlaps.length, "other event runs", "other events run")} at the same time. That is allowed.`) : null,
    ]);
    const words = preview ? titleOf(preview, preview.name ?? event?.name ?? "it", view.now) : { question: "", yes: "" };
    this.ask.with({ label: change && !result && !error ? "Checking" : label, ...words, lines: preview ? previewLines(preview, result!.overlaps, view, event) : [], look, off: !preview || readOnly, run: () => this.save() });
  }
}

/** The change to the weekend rules, only what differs. */
export const rulesChange = (now: WeekendRules & { startsAt: number }, next: WeekendRules & { startsAt: number }): Change | null => {
  const change: Extract<Change, { action: "weekendRules" }> = { action: "weekendRules" };
  if (!same(next.rotation, now.rotation)) change.rotation = next.rotation;
  if (!same(next.percent, now.percent)) change.percent = next.percent;
  if (next.hours !== now.hours) change.hours = next.hours;
  if (next.announceHours !== now.announceHours) change.announceHours = next.announceHours;
  if (next.checkinGlimmers !== now.checkinGlimmers) change.checkinGlimmers = next.checkinGlimmers;
  if (next.startsAt !== now.startsAt) change.startsAt = next.startsAt;
  return Object.keys(change).length > 1 ? change : null;
};
