import "./events.css";
import { h, replace, type Child } from "./dom";
import { icon, type IconName } from "./icons";
import * as api from "./eventsApi";
import type {
  BoostId,
  CatalogueEvent,
  Change,
  CheckResult,
  EventKind,
  NumberField,
  NumberValue,
  Overlap,
  Refusal,
  RunDetail,
  RunView,
  SaveResult,
  ScheduleView,
  Scope,
  WeekendRules,
} from "./eventsApi";
import {
  DAY,
  HOUR,
  REPEAT_WORDS,
  bigNumber,
  countsInHours,
  defaultNewStart,
  draftChanged,
  draftFromRun,
  draftNew,
  draftToChange,
  effectiveScope,
  fmt,
  groupUpcoming,
  isoDay,
  labelSaysUnit,
  lengthWords,
  peakAtOnce,
  players,
  setNumber,
  shown,
  timeOptions,
  valueText,
  withDay,
  withTime,
  type Draft,
} from "./eventsModel";

/**
 * The Events page (owner, 30 Nov 2026: mock-up A, "The Agenda"). One page
 * for every event the game has, in time order: what is running now (locked),
 * one "Coming up" list grouped by week, the events not scheduled, and the
 * weekend boosts' weekly rules.
 *
 * The owner's rules (30 Nov 2026):
 * - A running event is FULLY locked: no edit, no Stop, no Extend anywhere.
 *   Its sheet says "Running, ends <date>. Locked while running." A change
 *   then needs code.
 * - Before a run starts, it can be changed or cancelled through an edit sheet
 *   and ALWAYS a confirm sheet (the only safeguard), which shows the event,
 *   start, end, length, numbers ("was ..." for changes), what runs at the
 *   same time, and "From <start> it is locked: no changes, no stop."
 * - Every rule is the server's (1 hour's notice, 14-day holidays, one wave
 *   event at a time...): the page asks `/check` while the owner edits and
 *   shows its plain-words reason. Every greyed-out button says why in words.
 * - Times in Singapore time; numbers fit at 40,000 daily players ("18.4k").
 * - Monster Madness's goal is each player's OWN goal: never "shared".
 */

/** Coming up shows this many days at first; later runs fold away. */
const FOLD_DAYS = 84;

export interface EventsCalls {
  fetchSchedule: () => Promise<ScheduleView>;
  fetchRun: (ref: string) => Promise<RunDetail>;
  checkChange: (change: Change) => Promise<CheckResult>;
  saveChange: (change: Change, version: number) => Promise<SaveResult>;
}

export const serverCalls: EventsCalls = {
  fetchSchedule: api.fetchSchedule,
  fetchRun: api.fetchRun,
  checkChange: api.checkChange,
  saveChange: api.saveChange,
};

export interface EventsViewOptions {
  readonly say: (message: string) => void;
  /** The running runs, after every read of the schedule: the menu badge and Home. */
  readonly onLive?: (running: readonly RunView[], now: number) => void;
  readonly calls?: EventsCalls;
  /** How long to wait after a change before asking the server (ms). */
  readonly checkDelay?: number;
}

export const KIND_ICON: Record<EventKind, IconName> = {
  wave: "waves",
  madness: "trophy",
  weekend: "bolt",
  calendar: "gift",
  krallen: "target",
  frost: "snow",
};

const kindTile = (kind: EventKind, size = 20): HTMLElement =>
  h("span", { class: `ev-kind-ic ev-tone-${kind}` }, icon(KIND_ICON[kind] ?? "calendar", size));

const kindChip = (kind: EventKind, label: string): HTMLElement =>
  h("span", { class: `ev-kind-chip ev-tone-${kind}` }, icon(KIND_ICON[kind] ?? "calendar", 14), label);

const tag = (iconName: IconName | null, text: string, tone = ""): HTMLElement =>
  h("span", { class: `ev-tag${tone ? ` ev-tag-${tone}` : ""}` }, iconName ? icon(iconName, 13) : null, text);

const why = (text: string, iconName: IconName = "bad", extra = ""): HTMLElement =>
  h("p", { class: `ev-why${extra ? ` ${extra}` : ""}` }, icon(iconName, 14), text);

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The sheet open over the page, if any. */
type Sheet =
  | { kind: "edit"; draft: Draft; event: CatalogueEvent; run: RunView | null; detail: RunDetail | null; cancelScope: Scope }
  | { kind: "loading"; title: string }
  | { kind: "locked"; run: RunView }
  | { kind: "weekend"; run: RunView; choice: "keep" | "swap" | "skip"; boost: BoostId }
  | { kind: "rules"; draft: RulesDraft }
  | { kind: "restore"; run: RunView }
  | { kind: "pick" }
  | { kind: "confirm"; change: Change; result: CheckResult; back: Sheet; saving: boolean };

interface RulesDraft {
  rotation: BoostId[];
  percent: Record<BoostId, number>;
  hours: number;
  announceHours: number;
  checkinGlimmers: number;
  startsAt: number;
  orig: WeekendRules & { startsAt: number };
}

interface CheckState {
  key: string;
  result: CheckResult | null;
  error: string | null;
}

/**
 * Frostmaw's length rule (neon r1): 5 steps need 4 gaps and a day; extra days
 * give catch-up time and more Frostmaw raids. Amber when the run is too short
 * for its gap.
 */
const frostRule = (hours: number, gap: unknown): HTMLElement => {
  const gapHours = typeof gap === "number" && gap > 0 ? gap : 23;
  const needed = 4 * gapHours + 24;
  const days = Math.ceil(needed / 24);
  return hours < needed
    ? h("p", { class: "ev-rule ev-rule-warn" }, icon("snow", 14), `At ${gapHours} hours between steps, players need at least ${days} days to do all 5 steps.`)
    : h("p", { class: "ev-rule" }, icon("snow", 14), "5 steps, about one a day. Extra days give catch-up time and more days of Frostmaw raids.");
};

export class EventsView {
  /** The page body (below the page title). */
  readonly element = h("div", { class: "ev-page" });
  /** "+ Schedule event", beside the page title. */
  readonly headButton: HTMLButtonElement;
  private schedule: ScheduleView | null = null;
  private loadError: string | null = null;
  private sheet: Sheet | null = null;
  /** Whether Coming up shows the runs after the next 12 weeks. */
  private showLater = false;
  private sheetRoot: HTMLElement | null = null;
  private check: CheckState | null = null;
  private checkTimer = 0;
  /** A sheet the address asked for before the schedule was read. */
  private pending: Readonly<Record<string, string>> | null = null;
  private readonly calls: EventsCalls;

  constructor(private readonly options: EventsViewOptions) {
    this.calls = options.calls ?? serverCalls;
    this.headButton = h(
      "button",
      { class: "button primary", attrs: { type: "button" }, onClick: () => this.openPicker() },
      icon("plus", 18),
      h("span", {}, "Schedule event"),
    );
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.sheet) this.closeSheet();
    });
    this.render();
  }

  /** Reads the whole schedule again; an open sheet stays open. */
  async refresh(): Promise<void> {
    try {
      this.adopt(await this.calls.fetchSchedule());
      this.loadError = null;
    } catch (err) {
      const refusal = api.refusalOf(err);
      this.loadError = refusal ? refusal.error : errorText(err);
    }
    this.render();
    if (this.pending && this.schedule) {
      const params = this.pending;
      this.pending = null;
      this.openFromAddress(params);
    }
  }

  /** Whether a sheet is open over the page. */
  get hasSheet(): boolean {
    return this.sheet !== null;
  }

  /** The running runs, from the last read. */
  get running(): readonly RunView[] {
    return this.schedule?.running ?? [];
  }

  /**
   * Opens what the address names: `#events?run=krallen.1`, `#events?new=wmi2`,
   * `#events?sheet=rules` or `#events?sheet=pick`.
   */
  openFromAddress(params: Readonly<Record<string, string>>): void {
    if (!params["run"] && !params["new"] && !params["sheet"]) return;
    if (!this.schedule) {
      this.pending = params;
      return;
    }
    if (params["run"]) {
      const run = this.allRuns().find((r) => r.ref === params["run"]);
      if (run) this.openRun(run);
      else this.options.say("That run is no longer in the schedule.");
    } else if (params["new"]) {
      const event = this.catalogue(params["new"]);
      if (event) this.openNew(event);
    } else if (params["sheet"] === "rules") this.openRules();
    else if (params["sheet"] === "pick") this.openPicker();
  }

  private adopt(schedule: ScheduleView): void {
    this.schedule = schedule;
    this.options.onLive?.(schedule.running, schedule.now);
  }

  private get now(): number {
    return this.schedule?.now ?? Math.floor(Date.now() / 1000);
  }

  private get readOnly(): boolean {
    return this.schedule?.source === "fallback";
  }

  private catalogue(event: string): CatalogueEvent | undefined {
    return this.schedule?.catalogue.find((e) => e.event === event);
  }

  private allRuns(): RunView[] {
    return this.schedule ? [...this.schedule.running, ...this.schedule.upcoming] : [];
  }

  private kindLabel(kind: EventKind, fallback: string): string {
    return this.schedule?.catalogue.find((e) => e.kind === kind)?.kindLabel ?? fallback;
  }

  private boostName(id: BoostId | null | undefined): string {
    return this.schedule?.weekend.boosts.find((b) => b.id === id)?.name ?? String(id ?? "");
  }

  private boostLine(id: BoostId, percent?: number): string {
    const p = percent ?? this.schedule?.weekend.rules.percent[id] ?? 0;
    const line = this.schedule?.weekend.boosts.find((b) => b.id === id)?.line ?? "";
    return line.replace("{p}", String(p));
  }

  /* ---------- The page ---------- */

  private render(): void {
    const s = this.schedule;
    if (!s) {
      replace(
        this.element,
        this.loadError
          ? h(
              "div",
              { class: "ev-banner", attrs: { role: "alert" } },
              icon("bad", 18),
              h(
                "div",
                {},
                h("strong", {}, "The schedule could not be read. "),
                this.loadError,
                h("div", {}, h("button", { class: "button", attrs: { type: "button" }, onClick: () => void this.refresh() }, "Try again")),
              ),
            )
          : h("p", { class: "ev-loading" }, "Reading the schedule…"),
      );
      return;
    }
    this.headButton.disabled = this.readOnly;
    // The next 12 weeks first (as far as weekend boosts are listed); later runs fold away (neon r3).
    const fold = s.now + FOLD_DAYS * DAY;
    const near = s.upcoming.filter((r) => r.startsAt < fold);
    const later = s.upcoming.filter((r) => r.startsAt >= fold);
    const groups = groupUpcoming(this.showLater ? s.upcoming : near, s.now);
    const all = this.allRuns();
    replace(
      this.element,
      this.readOnly
        ? h(
            "div",
            { class: "ev-banner", attrs: { role: "alert" } },
            icon("bad", 18),
            h("div", {}, "The schedule could not be read from the database, so the game is using the built-in dates. Nothing can be changed until it is back; press Refresh in a minute."),
          )
        : null,
      h("h2", { class: "section-title" }, "Running now", h("span", { class: "ev-n" }, String(s.running.length))),
      s.running.length
        ? h("div", { class: "ev-live-grid" }, ...s.running.map((run) => this.liveCard(run)))
        : h("div", { class: "panel ev-empty", attrs: { style: "margin-bottom:32px" } }, "Nothing is running now."),
      h(
        "div",
        { class: "ev-cols" },
        h(
          "div",
          {},
          h("h2", { class: "section-title" }, "Coming up"),
          h(
            "div",
            { class: "panel ev-schedule" },
            ...(groups.length
              ? groups.flatMap(([label, runs]) => [h("h3", { class: "ev-group-h" }, label), ...runs.map((run) => this.row(run, all))])
              : [h("p", { class: "ev-empty" }, "Nothing is scheduled. Press Schedule event to add one.")]),
            later.length
              ? h(
                  "button",
                  {
                    class: "button quiet ev-more",
                    attrs: { type: "button", "aria-expanded": String(this.showLater) },
                    onClick: () => {
                      this.showLater = !this.showLater;
                      this.render();
                    },
                  },
                  icon(this.showLater ? "up" : "down", 16),
                  this.showLater ? "Show only the next 12 weeks" : `Show ${later.length} later ${later.length === 1 ? "run" : "runs"}, to ${fmt.dayY(later[later.length - 1]!.startsAt).replace(/^\S+ \d+ /, "")}`,
                )
              : null,
          ),
          h("p", { class: "ev-muted ev-hint" }, `Weekend boosts are listed for the next ${s.limits.weekendRows} weekends; they keep taking turns after that.`),
        ),
        h("aside", {}, ...this.notScheduledCard(), ...this.weekendCard()),
      ),
    );
  }

  private liveNumbers(run: RunView, big = false): Child[] {
    const live = run.live;
    const out: Child[] = [];
    if (live?.playersToday === null || !live) {
      out.push(h("span", { class: "ev-live-num" }, "Runs by itself for every player (no live count)"));
    } else {
      out.push(h("span", { class: "ev-live-num" }, h("strong", {}, players(live.playersToday)), ` ${live.playersToday === 1 ? "player" : "players"} taking part today`));
    }
    if (live?.madness && big) {
      // The sheet: one fact a line, so nothing wraps into a stray "·".
      const m = live.madness;
      out.push(
        h("span", { class: "ev-live-num" }, h("strong", {}, players(m.reached)), ` ${m.reached === 1 ? "player" : "players"} reached ${bigNumber(m.goal)}`),
        h("span", { class: "ev-live-num" }, "Best player: ", h("strong", {}, bigNumber(m.best)), " points"),
        h("span", { class: "ev-live-num" }, `${players(m.players)} players have points · ${bigNumber(m.total)} points in all`),
      );
    } else if (live?.madness) {
      // A card: two items that wrap as a whole, never a stray "·".
      const m = live.madness;
      out.push(
        h("span", { class: "ev-live-num" }, h("strong", {}, players(m.reached)), ` ${m.reached === 1 ? "player" : "players"} reached ${bigNumber(m.goal)}`),
        h("span", { class: "ev-live-num" }, "Best ", h("strong", {}, bigNumber(m.best))),
      );
    }
    return out;
  }

  private liveCard(run: RunView): HTMLElement {
    return h(
      "button",
      {
        class: `ev-live-card ev-tone-${run.kind}`,
        attrs: { type: "button", "data-run": run.ref },
        onClick: () => this.openRun(run),
      },
      h(
        "span",
        { class: "ev-lc-head" },
        kindTile(run.kind, 18),
        h("span", { class: "ev-lc-title" }, h("span", { class: "ev-lc-name" }, run.name), h("span", { class: "ev-lc-kind" }, run.kindLabel)),
        h("span", { class: "chip chip-quiet ev-chip-lock" }, icon("lock", 13), "Locked while running"),
      ),
      h(
        "span",
        { class: "ev-lc-lock" },
        icon("lock", 14),
        h("span", {}, "Running, ends ", h("strong", {}, fmt.when(run.endsAt, this.now)), ".", h("span", { class: "ev-lc-tail" }, " Locked while running.")),
      ),
      h("span", { class: "ev-lc-nums" }, ...this.liveNumbers(run)),
      h("span", { class: "ev-lc-chev" }, icon("chevron", 18)),
    );
  }

  private row(run: RunView, all: readonly RunView[]): HTMLElement {
    const wk = run.weekend;
    const skipped = run.kind === "weekend" && (wk?.how === "skipped" || run.cancelled);
    const off = run.cancelled;
    const sameDay = Math.floor((run.startsAt + 8 * HOUR) / DAY) === Math.floor((run.endsAt - 1 + 8 * HOUR) / DAY);
    const tags: Child[] = [run.cancelled ? tag(KIND_ICON[run.kind] ?? "calendar", run.kindLabel) : kindChip(run.kind, run.kindLabel)];
    if (wk) {
      if (wk.how === "rotation") tags.push(tag("repeat", "Weekly turn"));
      if (wk.how === "swapped") tags.push(tag("swap", `Swapped (was ${this.boostName(wk.rotationBoost)})`, "blue"));
      if (wk.how === "skipped") tags.push(tag("skip", `Skipped (was ${this.boostName(wk.rotationBoost)})`));
      if (wk.how === "byHand") tags.push(tag(null, "Set by hand"));
    } else {
      if (run.repeat !== "once") tags.push(tag("repeat", REPEAT_WORDS[run.repeat]));
      if (run.cancelled) tags.push(tag("x", "Cancelled", "bad"));
      if (run.changedAlone) tags.push(tag("edit", "Changed for this run only", "blue"));
    }
    if (run.edit === "cancelOnly") tags.push(tag("clock", "Starts within the hour", "warn"));
    const peak = off ? 0 : peakAtOnce(run, all);
    if (peak >= 3) tags.push(tag("warn", `Busy: up to ${peak} events at once`, "warn"));
    return h(
      "button",
      {
        class: `ev-row${off ? " is-off" : ""}`,
        attrs: { type: "button", "data-run": run.ref },
        onClick: () => this.openRun(run),
      },
      h("span", { class: `ev-row-bar ev-tone-${run.kind}` }),
      h(
        "span",
        { class: "ev-row-date" },
        // The group heading names the month and year ("January 2027"), so the row leaves the year out.
        h("strong", {}, `${fmt.dayShort(run.startsAt)}, ${fmt.time(run.startsAt)}`),
        h("span", {}, `to ${sameDay ? fmt.time(run.endsAt) : `${fmt.dayShort(run.endsAt)}, ${fmt.time(run.endsAt)}`}`),
      ),
      h(
        "span",
        { class: "ev-row-main" },
        h("span", { class: "ev-row-name" }, skipped ? "No weekend boost" : off ? `${run.name} (cancelled)` : run.name),
        h("span", { class: "ev-row-tags" }, ...tags),
      ),
      h("span", { class: "ev-row-chev" }, icon("chevron", 18)),
    );
  }

  private notScheduledCard(): HTMLElement[] {
    const list = this.schedule?.notScheduled ?? [];
    if (!list.length) return [];
    return [
      h("h2", { class: "section-title" }, "Not scheduled", h("span", { class: "ev-n" }, String(list.length))),
      h(
        "div",
        { class: "panel ev-side" },
        ...list.map((ns) =>
          h(
            "div",
            { class: "ev-ns-row" },
            kindTile(ns.kind, 18),
            h("span", {}, h("strong", {}, ns.name), h("span", { class: "ev-muted" }, `${ns.kindLabel} · usually ${lengthWords(ns.usualHours)}`)),
            h(
              "button",
              {
                class: "button",
                attrs: { type: "button", "data-new": ns.event, ...(this.readOnly ? { disabled: "" } : {}) },
                onClick: () => {
                  const event = this.catalogue(ns.event);
                  if (event) this.openNew(event);
                },
              },
              icon("plus", 16),
              "Schedule",
            ),
          ),
        ),
      ),
    ];
  }

  private weekendCard(): HTMLElement[] {
    const w = this.schedule?.weekend;
    if (!w) return [];
    const r = w.rules;
    const percents = new Set(r.rotation.map((b) => r.percent[b]));
    const pct = percents.size === 1 ? `Each ${[...percents][0]}%` : r.rotation.map((b) => `${this.boostName(b)} ${r.percent[b]}%`).join(", ");
    const body: Child[] = w.on
      ? [
          h("p", { class: "ev-muted" }, `Every ${r.startDay} from ${r.startTime} one boost runs for ${lengthWords(r.hours, true)}. They take turns in this order:`),
          h("ol", { class: "ev-turns" }, ...r.rotation.map((b) => h("li", {}, this.boostName(b)))),
          h("p", { class: "ev-muted" }, `${pct} · pop-up ${r.announceHours} h before · check-in ${r.checkinGlimmers} Glimmers a day`),
          h(
            "button",
            { class: "button ev-wide", attrs: { type: "button", style: "width:100%", ...(this.readOnly ? { disabled: "" } : {}) }, onClick: () => this.openRules() },
            icon("edit", 16),
            "Edit weekly rules",
          ),
          h("p", { class: "ev-muted ev-hint" }, "To swap or skip one weekend, open that weekend in Coming up."),
        ]
      : [
          h("p", { class: "ev-muted" }, "Weekend boosts are off: no boost runs on any weekend."),
          h(
            "button",
            {
              class: "button",
              attrs: { type: "button", style: "width:100%", ...(this.readOnly ? { disabled: "" } : {}) },
              onClick: () => {
                const event = this.catalogue("weekend");
                if (event) this.openNew(event);
              },
            },
            icon("plus", 16),
            "Switch weekend boosts on",
          ),
        ];
    return [h("h2", { class: "section-title" }, "Weekend boosts"), h("div", { class: "panel ev-side" }, ...body)];
  }

  /* ---------- Sheets: open and close ---------- */

  /** Opens the right sheet for a run: locked if running, the weekend sheet, restore, or edit. */
  openRun(run: RunView): void {
    if (run.status === "running" || run.edit === "locked") return this.show({ kind: "locked", run });
    if (run.kind === "weekend") {
      const how = run.weekend?.how;
      const choice = run.cancelled || how === "skipped" ? "skip" : how === "swapped" ? "swap" : "keep";
      return this.show({ kind: "weekend", run, choice, boost: run.weekend?.boost ?? "builders" });
    }
    if (run.cancelled) return this.show({ kind: "restore", run });
    const event = this.catalogue(run.event);
    if (!event) return this.options.say("This event is not in the game's list.");
    this.show({ kind: "edit", draft: draftFromRun(run, event), event, run, detail: null, cancelScope: "this" });
    void this.calls
      .fetchRun(run.ref)
      .then((detail) => {
        if (this.sheet?.kind === "edit" && this.sheet.run?.ref === run.ref) {
          this.sheet.detail = detail;
          this.renderSheet();
        }
      })
      .catch((err: unknown) => {
        const refusal = api.refusalOf(err);
        if (refusal?.reason === "notFound" && this.sheet?.kind === "edit" && this.sheet.run?.ref === run.ref) {
          this.closeSheet();
          this.options.say(refusal.error);
          void this.refresh();
        }
      });
  }

  private openNew(event: CatalogueEvent): void {
    if (this.readOnly) return;
    const s = this.schedule;
    const start = defaultNewStart(this.now, s?.limits.minLeadSeconds ?? HOUR);
    const draft = draftNew(event, start);
    this.show({ kind: "edit", draft, event, run: null, detail: null, cancelScope: "this" });
    this.queueCheck(true);
  }

  private openPicker(): void {
    if (this.readOnly) return;
    this.show({ kind: "pick" });
  }

  private openRules(): void {
    const w = this.schedule?.weekend;
    if (!w || this.readOnly) return;
    const r = w.rules;
    this.show({
      kind: "rules",
      draft: {
        rotation: [...r.rotation],
        percent: { ...r.percent },
        hours: r.hours,
        announceHours: r.announceHours,
        checkinGlimmers: r.checkinGlimmers,
        startsAt: w.appliesFrom,
        orig: { ...r, rotation: [...r.rotation], percent: { ...r.percent }, startsAt: w.appliesFrom },
      },
    });
  }

  private show(sheet: Sheet): void {
    if (sheet.kind !== "confirm") this.check = null;
    window.clearTimeout(this.checkTimer);
    this.sheet = sheet;
    this.renderSheet(true);
  }

  closeSheet(): void {
    this.sheet = null;
    this.check = null;
    window.clearTimeout(this.checkTimer);
    this.sheetRoot?.remove();
    this.sheetRoot = null;
    document.body.classList.remove("ev-has-sheet");
    if (/[?&](run|new|sheet)=/.test(location.hash)) history.replaceState(null, "", `${location.pathname}${location.search}#events`);
  }

  /** Builds the open sheet again, keeping its scroll position and the focused control. */
  private renderSheet(fresh = false): void {
    const sheet = this.sheet;
    if (!sheet) return;
    const oldBody = this.sheetRoot?.querySelector<HTMLElement>(".ev-sheet-body");
    const scroll = fresh ? 0 : (oldBody?.scrollTop ?? 0);
    const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.["focus"] ?? null;
    if (!this.sheetRoot) {
      this.sheetRoot = h("div", { class: "ev-sheet-root" });
      document.body.append(this.sheetRoot);
    }
    document.body.classList.add("ev-has-sheet");
    const [head, body, foot, cls] = this.sheetParts(sheet);
    const panel = h(
      "div",
      { class: `ev-sheet ${cls}`, attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": "ev-sheet-title", tabindex: "-1" } },
      head,
      h("div", { class: "ev-sheet-body" }, ...body),
      foot,
    );
    replace(
      this.sheetRoot,
      h("div", { class: "ev-backdrop", onClick: () => (sheet.kind === "confirm" ? this.back(sheet) : this.closeSheet()) }),
      panel,
    );
    const newBody = panel.querySelector<HTMLElement>(".ev-sheet-body");
    if (newBody) newBody.scrollTop = scroll;
    const focus = focusKey ? panel.querySelector<HTMLElement>(`[data-focus="${focusKey}"]`) : null;
    if (focus && !(focus as HTMLButtonElement).disabled) focus.focus();
    else if (fresh) panel.focus({ preventScroll: true });
  }

  private head(kind: EventKind | "bad" | "plus", title: string, sub: Child, closable = true): HTMLElement {
    const tile =
      kind === "bad"
        ? h("span", { class: "ev-kind-ic ev-tone-bad" }, icon("x", 20))
        : kind === "plus"
          ? h("span", { class: "ev-kind-ic ev-tone-wave" }, icon("plus", 20))
          : kindTile(kind);
    return h(
      "header",
      { class: "ev-sheet-head" },
      h("div", { class: "ev-sheet-title" }, tile, h("div", {}, h("h2", { attrs: { id: "ev-sheet-title" } }, title), h("p", {}, sub))),
      closable
        ? h(
            "button",
            { class: "button quiet ev-icon-btn", attrs: { type: "button", "aria-label": "Close", "data-autofocus": "" }, onClick: () => this.closeSheet() },
            icon("x", 20),
          )
        : null,
    );
  }

  private foot(reason: string | null, ...buttons: Child[]): HTMLElement {
    return h(
      "footer",
      { class: "ev-sheet-foot" },
      reason ? why(reason, "bad", "ev-why-foot") : null,
      h("div", { class: "ev-foot-right" }, ...buttons),
    );
  }

  private closeButton(label = "Close"): HTMLElement {
    return h("button", { class: "button quiet", attrs: { type: "button" }, onClick: () => this.closeSheet() }, label);
  }

  private sheetParts(sheet: Sheet): [HTMLElement, Child[], HTMLElement, string] {
    switch (sheet.kind) {
      case "loading":
        return [this.head("plus", sheet.title, ""), [h("p", { class: "ev-loading" }, "Checking with the server…")], this.foot(null, this.closeButton()), "ev-edit"];
      case "locked":
        return this.lockedParts(sheet.run);
      case "edit":
        return this.editParts(sheet);
      case "weekend":
        return this.weekendParts(sheet);
      case "rules":
        return this.rulesParts(sheet);
      case "restore":
        return this.restoreParts(sheet.run);
      case "pick":
        return this.pickParts();
      case "confirm":
        return this.confirmParts(sheet);
    }
  }

  /* ---------- Checking with the server while the owner edits ---------- */

  private currentChange(): Change | null {
    const s = this.sheet;
    if (!s) return null;
    if (s.kind === "edit") return draftChanged(s.draft) ? draftToChange(s.draft) : null;
    if (s.kind === "weekend") return this.weekendChange(s);
    if (s.kind === "rules") return this.rulesChange(s.draft);
    return null;
  }

  /** Asks `/check` about the current change after a short pause; a newer change wins. */
  private queueCheck(now = false): void {
    window.clearTimeout(this.checkTimer);
    const change = this.currentChange();
    if (!change || this.readOnly) {
      this.check = null;
      return;
    }
    const key = JSON.stringify(change);
    if (this.check?.key === key && (this.check.result || this.check.error)) return;
    this.check = { key, result: null, error: null };
    const run = async () => {
      try {
        const result = await this.calls.checkChange(change);
        if (this.check?.key !== key) return;
        this.check = { key, result, error: null };
      } catch (err) {
        if (this.check?.key !== key) return;
        const refusal = api.refusalOf(err);
        this.check = refusal
          ? { key, result: { ok: false, refusal, overlaps: [], preview: null }, error: null }
          : { key, result: null, error: errorText(err) };
      }
      if (this.sheet && this.sheet.kind !== "confirm") this.renderSheet();
    };
    if (now) void run();
    else this.checkTimer = window.setTimeout(() => void run(), this.options.checkDelay ?? 350);
  }

  /** The check for the current change, when it has come back. */
  private currentCheck(): CheckState | null {
    const change = this.currentChange();
    if (!change || !this.check || this.check.key !== JSON.stringify(change)) return null;
    return this.check;
  }

  /** Checks once more, then opens the confirm sheet, or shows the refusal. */
  private async review(change: Change): Promise<void> {
    const back = this.sheet;
    if (!back || this.readOnly) return;
    const key = JSON.stringify(change);
    let result: CheckResult;
    try {
      result = await this.calls.checkChange(change);
    } catch (err) {
      const refusal = api.refusalOf(err);
      if (!refusal) {
        this.options.say(`Could not check with the server: ${errorText(err)}`);
        return;
      }
      result = { ok: false, refusal, overlaps: [], preview: null };
    }
    if (this.sheet !== back) return;
    if (!result.ok || !result.preview) {
      this.check = { key, result, error: null };
      this.renderSheet();
      if (result.refusal) this.options.say(result.refusal.error);
      return;
    }
    this.check = { key, result, error: null };
    this.sheet = { kind: "confirm", change, result, back, saving: false };
    this.renderSheet(true);
  }

  private back(confirm: Extract<Sheet, { kind: "confirm" }>): void {
    if (confirm.saving) return;
    this.sheet = confirm.back;
    this.renderSheet(true);
  }

  private async save(confirm: Extract<Sheet, { kind: "confirm" }>): Promise<void> {
    if (confirm.saving || !this.schedule) return;
    confirm.saving = true;
    this.renderSheet();
    try {
      const answer = await this.calls.saveChange(confirm.change, this.schedule.version);
      this.adopt(answer.schedule);
      this.closeSheet();
      this.render();
      this.options.say(answer.saved.summary || "Saved.");
    } catch (err) {
      confirm.saving = false;
      const refusal = api.refusalOf(err);
      if (refusal?.reason === "changedElsewhere" && refusal.schedule) {
        this.adopt(refusal.schedule);
        this.closeSheet();
        this.render();
        this.options.say(refusal.error);
        return;
      }
      if (refusal) {
        this.check = { key: JSON.stringify(confirm.change), result: { ok: false, refusal, overlaps: [], preview: null }, error: null };
        this.sheet = confirm.back;
        this.renderSheet(true);
        this.options.say(refusal.error);
        if (refusal.reason === "notFound" || refusal.reason === "locked" || refusal.reason === "ended") void this.refresh();
        return;
      }
      this.renderSheet();
      this.options.say(`Not saved: ${errorText(err)}`);
    }
  }

  /** The red box (a refusal, with a fix button when one start fixes it) or the amber box (overlaps). */
  private checkBoxes(state: CheckState | null, fallbackOverlaps: readonly Overlap[], onEarliest?: (t: number) => void): Child[] {
    const refusal = state?.result?.refusal ?? null;
    if (refusal) return [this.refusalBox(refusal, onEarliest)];
    if (state?.error) return [h("div", { class: "ev-box ev-box-warn" }, icon("warn", 18), h("div", {}, `Could not check with the server: ${state.error}`))];
    const overlaps = state?.result ? state.result.overlaps : fallbackOverlaps;
    return overlaps.length ? [this.overlapBox(overlaps)] : [];
  }

  private refusalBox(refusal: Refusal, onEarliest?: (t: number) => void): HTMLElement {
    const fix =
      refusal.earliestStart && onEarliest
        ? h(
            "button",
            { class: "button", attrs: { type: "button", "data-focus": "earliest" }, onClick: () => onEarliest(refusal.earliestStart!) },
            icon("clock", 16),
            `Start ${fmt.when(refusal.earliestStart, this.now)} instead`,
          )
        : null;
    return h("div", { class: "ev-box ev-box-bad", attrs: { role: "alert" } }, icon("bad", 18), h("div", {}, h("div", {}, refusal.error), fix));
  }

  private overlapBox(overlaps: readonly Overlap[]): HTMLElement {
    const list = [...overlaps].sort((a, b) => a.startsAt - b.startsAt);
    return h(
      "div",
      { class: "ev-box ev-box-warn" },
      icon("warn", 18),
      h(
        "div",
        {},
        h("strong", {}, `Runs at the same time as ${list.length} other event${list.length > 1 ? "s" : ""}.`),
        " This is allowed. Check players are not swamped.",
        h(
          "ul",
          { class: "ev-clash-list" },
          ...list.map((o) =>
            h(
              "li",
              {},
              h("span", { class: `ev-dot ev-tone-${o.kind}` }),
              h("strong", {}, `${o.name}${o.kind === "weekend" ? " (weekend boost)" : ""}`),
              h("span", { class: "ev-muted" }, `${fmt.day(o.startsAt, this.now)} to ${fmt.day(o.endsAt, this.now)}`),
            ),
          ),
        ),
      ),
    );
  }

  /** Other runs on at the same time, from the page's own list (shown until the server's check is back). */
  private overlapsOf(ref: string | null, startsAt: number, endsAt: number): Overlap[] {
    return this.allRuns()
      .filter((r) => r.ref !== ref && !r.cancelled && r.startsAt < endsAt && startsAt < r.endsAt)
      .map((r) => ({ ref: r.ref, event: r.event, name: r.name, kind: r.kind, startsAt: r.startsAt, endsAt: r.endsAt, blocks: false }));
  }

  /* ---------- The locked sheet (a running run) ---------- */

  private numberLines(event: CatalogueEvent | undefined, numbers: Record<string, NumberValue>): HTMLElement {
    const fields = event?.numbers ?? [];
    return h(
      "ul",
      { class: "ev-num-list" },
      ...fields.map((f) => h("li", {}, `${f.label}: ${valueText(f, numbers[f.key])}${Array.isArray(numbers[f.key]) && !labelSaysUnit(f) ? ` ${f.unit}` : ""}`)),
      ...(event?.facts ?? []).map((fact) => h("li", { class: "ev-muted" }, `${fact.label}: ${fact.text}`)),
    );
  }

  private lockedParts(run: RunView): [HTMLElement, Child[], HTMLElement, string] {
    const now = this.now;
    const event = this.catalogue(run.event);
    // By event, not series: a "this and all later runs" change splits the series.
    const next = this.schedule?.upcoming.find((r) => r.event === run.event && !r.cancelled && r.ref !== run.ref) ?? null;
    const rows: [string, Child][] = [
      ["Started", fmt.when(run.startsAt, now)],
      ["Ends", fmt.when(run.endsAt, now)],
      ["Length", lengthWords(run.hours, run.kind === "weekend")],
      ["Repeats", REPEAT_WORDS[run.repeat]],
    ];
    if (run.weekend) rows.push(["Boost", this.boostLine(run.weekend.boost, run.weekend.percent)]);
    if (event?.numbers.length || event?.facts.length) rows.push(["Numbers", this.numberLines(event, run.numbers ?? {})]);
    if (run.claimUntil && run.claimUntil > run.endsAt) rows.push(["Prizes can be claimed until", fmt.when(run.claimUntil, now)]);
    const body: Child[] = [
      h(
        "div",
        { class: "ev-box ev-box-lock" },
        icon("lock", 20),
        h(
          "div",
          {},
          h("strong", {}, `Running, ends ${fmt.when(run.endsAt, now)}. Locked while running.`),
          h("p", {}, `Ends in ${fmt.left(run.endsAt, now)}. It can't be changed or stopped here. A change now has to be made in code.`),
        ),
      ),
      next && run.kind !== "weekend"
        ? h(
            "div",
            { class: "ev-next" },
            h(
              "div",
              {},
              h("strong", {}, `Next run: ${fmt.day(next.startsAt, now)} to ${fmt.day(next.endsAt, now)}`),
              h("p", {}, next.edit === "open" ? "Not started yet, so that one can still be changed." : (next.editNote ?? "")),
            ),
            h(
              "button",
              { class: "button", attrs: { type: "button", ...(this.readOnly ? { disabled: "" } : {}) }, onClick: () => this.openRun(next) },
              icon("edit", 16),
              "Edit next run",
            ),
          )
        : null,
      h("h3", { class: "ev-sub-h" }, "Live numbers"),
      h("div", { class: "ev-live-stats" }, ...this.liveNumbers(run, true)),
      h("h3", { class: "ev-sub-h" }, "This run"),
      this.dl(rows),
    ];
    return [
      this.head(run.kind, run.name, `${run.kindLabel} · running now`),
      body,
      this.foot(null, why("No edit or stop while it runs.", "lock"), this.closeButton()),
      "ev-locked",
    ];
  }

  private dl(rows: readonly [string, Child][]): HTMLElement {
    return h("dl", { class: "ev-dl" }, ...rows.map(([k, v]) => h("div", { class: "ev-crow" }, h("dt", {}, k), h("dd", {}, v))));
  }

  /* ---------- The edit sheet (schedule or change a run before it starts) ---------- */

  private editParts(sheet: Extract<Sheet, { kind: "edit" }>): [HTMLElement, Child[], HTMLElement, string] {
    const { draft: d, event: e, run } = sheet;
    const now = this.now;
    if (run && run.edit === "cancelOnly") return this.cancelOnlyParts(sheet, run);
    const changed = draftChanged(d);
    const state = this.currentCheck();
    const inHours = countsInHours(e);
    const endsAt = d.startsAt + d.hours * HOUR;
    const step = inHours ? 1 : 24;
    const title = d.mode === "create" ? `Schedule ${e.name}` : `Edit ${e.name}`;
    const sub: Child =
      d.mode === "create"
        ? `${e.kindLabel} · ${this.allRuns().some((r) => r.event === e.event && !r.cancelled) ? "a new run, beside the ones already scheduled" : "not scheduled yet"}`
        : changed && d.orig
          ? h("span", {}, `${e.kindLabel} · saved start: ${fmt.whenY(d.orig.startsAt)}. `, h("strong", { class: "ev-unsaved" }, "Your changes are not saved yet."))
          : `${e.kindLabel} · starts ${fmt.whenY(d.startsAt)} (${fmt.inDays(d.startsAt, now)}). It can be changed until then.`;
    const rerender = () => {
      this.renderSheet();
      this.queueCheck();
    };
    const setStart = (t: number | null) => {
      if (t === null) return;
      d.startsAt = t;
      rerender();
    };
    const fallbackOverlaps = sheet.detail && !changed ? sheet.detail.overlaps : this.overlapsOf(d.ref, d.startsAt, endsAt);

    const dateInput = h("input", { class: "ev-date-input", attrs: { type: "date", value: isoDay(d.startsAt), "aria-label": "Start date", "data-focus": "date" } });
    dateInput.addEventListener("change", () => setStart(withDay(d.startsAt, dateInput.value)));
    const timeSelect = h(
      "select",
      { class: "ev-time-input", attrs: { "aria-label": "Start time", "data-focus": "time" } },
      ...timeOptions(d.startsAt).map((t) => h("option", { attrs: t === fmt.time(d.startsAt) ? { selected: "" } : {} }, t)),
    );
    timeSelect.addEventListener("change", () => setStart(withTime(d.startsAt, timeSelect.value)));

    const atMin = d.hours - step < e.minHours;
    const atMax = d.hours + step > e.maxHours;
    const lengthWhy = atMin
      ? `Can't be shorter: ${lengthWords(e.minHours, inHours)} is the least.`
      : atMax
        ? `Can't be longer: ${lengthWords(e.maxHours, inHours)} is the most.`
        : null;

    const rule =
      e.onlyOneAtATime
        ? h("p", { class: "ev-rule" }, icon("waves", 14), "Only one wave event can run at a time.")
        : e.kind === "calendar"
          ? h("p", { class: "ev-rule" }, icon("calendar", 14), `At least ${lengthWords(e.minHours)}: the login calendar has 14 daily gifts. Longer runs get catch-up days.`)
          : e.kind === "frost"
            ? frostRule(d.hours, d.numbers.gapHours)
            : null;

    const repeatChanged = !!d.orig && d.repeat !== d.orig.repeat;
    const scope =
      d.mode === "edit" && d.orig && d.orig.repeat !== "once"
        ? h(
            "section",
            { class: "ev-sec" },
            h("h3", {}, "Change which runs?"),
            h(
              "div",
              { class: "ev-radios" },
              this.radio("scope", "this", effectiveScope(d) === "this", repeatChanged, h("span", {}, h("strong", {}, "Only this run"), ` (${fmt.day(d.orig.startsAt, now)} to ${fmt.day(d.orig.startsAt + d.orig.hours * HOUR, now)})`), () => {
                d.scope = "this";
                rerender();
              }),
              this.radio("scope", "later", effectiveScope(d) === "later", false, h("strong", {}, "This run and all later runs"), () => {
                d.scope = "later";
                rerender();
              }),
            ),
            repeatChanged
              ? why("Changing how often it repeats always changes this run and all later runs.", "repeat")
              : h("p", { class: "ev-why" }, "A run that is already going stays locked either way."),
          )
        : null;

    const cancelSec =
      d.mode === "edit" && run
        ? this.cancelSection(sheet, run)
        : null;

    const refusal = state?.result?.refusal ?? null;
    const reason = this.readOnly
      ? "The schedule could not be read, so nothing can be saved now."
      : !changed
        ? "No change yet. Change a date or a number first."
        : refusal
          ? "Can't continue yet: fix what the red box says."
          : state?.error
            ? null
            : null;

    const body: Child[] = [
      // Frostmaw's sheet says first what the event is (neon r1): its numbers speak of "steps".
      e.kind === "frost" ? h("p", { class: "ev-muted ev-hint ev-blurb" }, e.blurb) : null,
      ...this.checkBoxes(state, fallbackOverlaps, (t) => setStart(t)),
      h(
        "section",
        { class: "ev-sec" },
        h("h3", {}, "When it runs"),
        h(
          "div",
          { class: "ev-when-grid" },
          h(
            "div",
            { class: "ev-field" },
            h("span", { class: "ev-label" }, "Starts"),
            h(
              "span",
              { class: "ev-stepper" },
              this.stepButton("back", "Day before", "day-", false, () => setStart(d.startsAt - DAY)),
              h(
                "label",
                {
                  class: "ev-date-pick",
                  onClick: () => {
                    try {
                      dateInput.showPicker?.();
                    } catch {
                      // The browser opens its own picker on the input instead.
                    }
                  },
                },
                icon("calendar", 16),
                h("span", {}, fmt.dayY(d.startsAt)),
                dateInput,
              ),
              this.stepButton("chevron", "Day after", "day+", false, () => setStart(d.startsAt + DAY)),
            ),
          ),
          h(
            "div",
            { class: "ev-field" },
            h("span", { class: "ev-label" }, "At"),
            h("label", { class: "ev-time-pick" }, h("span", {}, fmt.time(d.startsAt)), icon("down", 14), timeSelect),
          ),
          h(
            "div",
            { class: "ev-field" },
            h("span", { class: "ev-label" }, "How long"),
            h(
              "span",
              { class: "ev-stepper" },
              this.stepButton("minus", "Shorter", "len-", atMin, () => {
                d.hours = Math.max(e.minHours, d.hours - step);
                rerender();
              }),
              h("span", { class: "ev-step-val" }, lengthWords(d.hours, inHours)),
              this.stepButton("plus", "Longer", "len+", atMax, () => {
                d.hours = Math.min(e.maxHours, d.hours + step);
                rerender();
              }),
            ),
            lengthWhy ? h("span", { class: "ev-why" }, lengthWhy) : null,
          ),
        ),
        h("p", { class: "ev-ends" }, icon("clock", 16), "Ends ", h("strong", {}, fmt.whenY(endsAt))),
        e.allowedRepeats.length > 1
          ? h(
              "div",
              { class: "ev-field" },
              h("span", { class: "ev-label" }, "Repeats"),
              h(
                "div",
                { class: "ev-seg-row", attrs: { role: "group", "aria-label": "Repeats" } },
                ...e.allowedRepeats.map((r) =>
                  h(
                    "button",
                    {
                      class: "ev-seg",
                      attrs: { type: "button", "aria-pressed": String(d.repeat === r), "data-focus": `repeat-${r}` },
                      onClick: () => {
                        d.repeat = r;
                        rerender();
                      },
                    },
                    REPEAT_WORDS[r],
                  ),
                ),
              ),
            )
          : h("p", { class: "ev-rule" }, icon("repeat", 14), `Repeats: ${REPEAT_WORDS[d.repeat].toLowerCase()}.`),
        rule,
      ),
      e.numbers.length || e.facts.length
        ? h(
            "section",
            { class: "ev-sec" },
            h("h3", {}, "Numbers"),
            e.numbers.some((f) => f.notFinal)
              ? h("p", { class: "ev-why", attrs: { style: "margin:-4px 0 10px" } }, "“Not approved yet” marks a number you have not approved: the game uses it until you change it here.")
              : null,
            ...e.numbers.map((f) => this.numberField(d, f, rerender)),
            this.factsList(e),
          )
        : null,
      scope,
      cancelSec,
    ];
    const discard =
      d.mode === "edit" && changed && run
        ? h(
            "button",
            {
              class: "button quiet",
              attrs: { type: "button" },
              onClick: () => {
                sheet.draft = draftFromRun(run, e);
                this.check = null;
                this.renderSheet();
              },
            },
            "Discard",
            h("span", { class: "ev-wide-only" }, " changes"),
          )
        : this.closeButton();
    const primary = h(
      "button",
      {
        class: "button primary",
        attrs: { type: "button", "data-focus": "review", ...(reason ? { disabled: "" } : {}) },
        onClick: () => void this.review(draftToChange(d)),
      },
      d.mode === "create" ? "Check and schedule" : "Check and save",
    );
    return [this.head(e.kind, title, sub), body, this.foot(reason, discard, primary), "ev-edit"];
  }

  private cancelSection(sheet: Extract<Sheet, { kind: "edit" }>, run: RunView): HTMLElement {
    const repeating = run.repeat !== "once";
    return h(
      "section",
      { class: "ev-sec" },
      h("h3", {}, "Don't want it?"),
      repeating
        ? h(
            "div",
            { class: "ev-radios", attrs: { style: "margin-bottom:10px" } },
            this.radio("cancel-scope", "this", sheet.cancelScope === "this", false, h("strong", {}, "Only this run"), () => {
              sheet.cancelScope = "this";
              this.renderSheet();
            }),
            this.radio("cancel-scope", "later", sheet.cancelScope === "later", run.edit === "cancelOnly", h("span", {}, h("strong", {}, "This run and all later runs"), " (the series stops)"), () => {
              sheet.cancelScope = "later";
              this.renderSheet();
            }),
          )
        : null,
      repeating && run.edit === "cancelOnly" ? why("Inside the last hour only this run can be cancelled, not the later ones.", "clock") : null,
      h(
        "button",
        {
          class: "button ev-danger-quiet",
          attrs: { type: "button", "data-focus": "cancel", ...(this.readOnly ? { disabled: "" } : {}) },
          onClick: () => void this.review({ action: "cancel", ref: run.ref, scope: run.edit === "cancelOnly" ? "this" : sheet.cancelScope }),
        },
        icon("x", 16),
        sheet.cancelScope === "later" && repeating ? "Cancel this and later runs" : "Cancel this run",
      ),
      h("p", { class: "ev-why", attrs: { style: "margin-top:6px" } }, "You see what gets cancelled and confirm first."),
    );
  }

  /** A run starting within the hour: only Cancel works, and the sheet says why. */
  private cancelOnlyParts(sheet: Extract<Sheet, { kind: "edit" }>, run: RunView): [HTMLElement, Child[], HTMLElement, string] {
    const now = this.now;
    const e = sheet.event;
    const note = run.editNote ?? `${run.name} starts in less than 1 hour (${fmt.when(run.startsAt, now)}). Inside the last hour only Cancel works.`;
    const body: Child[] = [
      h("div", { class: "ev-box ev-box-warn" }, icon("clock", 18), h("div", {}, note)),
      h("h3", { class: "ev-sub-h" }, "This run"),
      this.dl([
        ["Starts", fmt.whenY(run.startsAt)],
        ["Ends", fmt.whenY(run.endsAt)],
        ["Length and repeat", `${lengthWords(run.hours, run.kind === "weekend")} · ${REPEAT_WORDS[run.repeat]}`],
        ...(e.numbers.length ? ([["Numbers", this.numberLines(e, run.numbers ?? {})]] as [string, Child][]) : []),
      ]),
      this.cancelSection({ ...sheet, cancelScope: "this" }, run),
    ];
    return [
      this.head(e.kind, run.name, `${run.kindLabel} · starts ${fmt.when(run.startsAt, now)}`),
      body,
      this.foot("Inside the last hour before it starts only Cancel works.", this.closeButton()),
      "ev-edit",
    ];
  }

  private stepButton(iconName: IconName, label: string, focus: string, disabled: boolean, onClick: () => void): HTMLButtonElement {
    return h(
      "button",
      { class: "ev-step", attrs: { type: "button", "aria-label": label, "data-focus": focus, ...(disabled ? { disabled: "" } : {}) }, onClick },
      icon(iconName, 16),
    );
  }

  private radio(name: string, value: string, checked: boolean, disabled: boolean, label: Child, onPick: () => void): HTMLElement {
    const input = h("input", {
      attrs: { type: "radio", name: `ev-${name}`, value, "data-focus": `${name}-${value}`, ...(checked ? { checked: "" } : {}), ...(disabled ? { disabled: "" } : {}) },
    });
    input.addEventListener("change", onPick);
    return h("label", { class: `ev-radio${disabled ? " is-off" : ""}` }, input, label);
  }

  private factsList(e: CatalogueEvent): HTMLElement | null {
    if (!e.facts.length) return null;
    return h(
      "div",
      { class: "ev-nfield" },
      h("span", { class: "ev-label" }, "Fixed rules (not editable here)"),
      h("ul", { class: "ev-facts" }, ...e.facts.map((f) => h("li", {}, h("strong", {}, `${f.label}: `), f.text))),
    );
  }

  private numberField(d: Draft, f: NumberField, rerender: () => void): HTMLElement {
    const value = d.numbers[f.key];
    const notFinal = f.notFinal ? h("span", { class: "chip chip-quiet ev-nf" }, "not approved yet") : null;
    const range = `${shown(f.min, f)} to ${shown(f.max, f)}`;
    const input = (v: number, part: number | null, cls: string, label: string) => {
      const el = h("input", {
        class: cls,
        attrs: { inputmode: "decimal", value: String(shown(v, f)), "aria-label": label, "data-focus": `num-${f.key}-${part ?? "x"}` },
      });
      el.addEventListener("change", () => {
        const n = Number(el.value.replace(/,/g, ""));
        if (Number.isFinite(n)) setNumber(d, f, n, part);
        rerender();
      });
      return el;
    };
    if (Array.isArray(value) || f.parts) {
      const list = Array.isArray(value) ? value : [];
      return h(
        "div",
        { class: "ev-nfield" },
        h("span", { class: "ev-label" }, f.label, notFinal),
        h(
          "span",
          { class: "ev-nparts" },
          ...(f.parts ?? list.map((_, i) => `Part ${i + 1}`)).map((part, i) =>
            h("label", { class: "ev-npart" }, h("span", { class: "ev-npart-label" }, part), input(list[i] ?? 0, i, "ev-part-input", `${f.label}: ${part}`)),
          ),
        ),
        h("span", { class: "ev-why" }, `${labelSaysUnit(f) ? "" : `In ${f.unit}. `}Each from ${range}.`),
      );
    }
    const v = typeof value === "number" ? value : 0;
    const shownV = shown(v, f);
    return h(
      "div",
      { class: "ev-nfield" },
      h("span", { class: "ev-label" }, f.label, notFinal),
      h(
        "span",
        { class: "ev-nrow" },
        h(
          "span",
          { class: "ev-stepper" },
          this.stepButton("minus", `Less: ${f.label}`, `num-${f.key}-`, v <= f.min, () => {
            setNumber(d, f, shownV - 1, null);
            rerender();
          }),
          input(v, null, "ev-step-input", f.label),
          this.stepButton("plus", `More: ${f.label}`, `num-${f.key}+`, v >= f.max, () => {
            setNumber(d, f, shownV + 1, null);
            rerender();
          }),
        ),
        f.unit ? h("span", { class: "ev-unit" }, f.unit) : null,
      ),
      v <= f.min || v >= f.max ? h("span", { class: "ev-why" }, `From ${range}${f.unit === "%" ? "%" : ""}: ${v <= f.min ? "this is the least" : "this is the most"}.`) : null,
      f.hint ? h("span", { class: "ev-muted ev-hint" }, f.hint) : null,
    );
  }

  /* ---------- One weekend: keep its turn, swap it or skip it ---------- */

  private weekendChange(s: Extract<Sheet, { kind: "weekend" }>): Change | null {
    const run = s.run;
    const how = run.weekend?.how;
    const was = run.cancelled || how === "skipped" ? "skip" : how === "swapped" ? "swap" : "keep";
    if (s.choice === was && (s.choice !== "swap" || s.boost === run.weekend?.boost)) return null;
    if (run.edit === "cancelOnly") return s.choice === "skip" ? { action: "cancel", ref: run.ref, scope: "this" } : null;
    if (s.choice === "keep") return { action: "weekend", ref: run.ref, boost: "rotation" };
    if (s.choice === "skip") return { action: "weekend", ref: run.ref, boost: "skip" };
    return { action: "weekend", ref: run.ref, boost: s.boost };
  }

  private weekendParts(s: Extract<Sheet, { kind: "weekend" }>): [HTMLElement, Child[], HTMLElement, string] {
    const run = s.run;
    const now = this.now;
    const w = this.schedule!.weekend;
    const rot = run.weekend?.rotationBoost ?? run.weekend?.boost ?? "builders";
    const others = w.boosts.filter((b) => b.id !== rot);
    if (s.choice === "swap" && s.boost === rot) s.boost = others[0]?.id ?? rot;
    const cancelOnly = run.edit === "cancelOnly";
    const change = this.weekendChange(s);
    const state = this.currentCheck();
    const rerender = () => {
      this.renderSheet();
      this.queueCheck();
    };
    const pick = (choice: "keep" | "swap" | "skip") => () => {
      s.choice = choice;
      rerender();
    };
    const how = run.weekend?.how;
    const was = run.cancelled || how === "skipped" ? "skip" : how === "swapped" ? "swap" : "keep";
    const reason = this.readOnly
      ? "The schedule could not be read, so nothing can be saved now."
      : !change
        ? cancelOnly
          ? "Inside the last hour only Skip works."
          : `No change yet. Pick ${was === "keep" ? "Swap or Skip" : was === "swap" ? "Keep or Skip" : "Keep or Swap"} to change this weekend.`
        : state?.result?.refusal
          ? "Can't continue yet: fix what the red box says."
          : null;
    const r = w.rules;
    const body: Child[] = [
      cancelOnly
        ? h("div", { class: "ev-box ev-box-warn" }, icon("clock", 18), h("div", {}, run.editNote ?? `It starts in less than 1 hour (${fmt.when(run.startsAt, now)}). Inside the last hour only Skip works.`))
        : null,
      ...(s.choice !== "skip" ? this.checkBoxes(state, this.overlapsOf(run.ref, run.startsAt, run.endsAt)) : this.checkBoxes(state?.result?.refusal ? state : null, [])),
      h(
        "section",
        { class: "ev-sec" },
        h("h3", {}, "This weekend"),
        h(
          "div",
          { class: "ev-radios" },
          this.radio("wk", "keep", s.choice === "keep", cancelOnly, h("span", {}, h("strong", {}, `Keep its turn: ${this.boostName(rot)}`), h("span", { class: "ev-muted" }, this.boostLine(rot))), pick("keep")),
          this.radio("wk", "swap", s.choice === "swap", cancelOnly, h("span", {}, h("strong", {}, "Swap for another boost"), h("span", { class: "ev-muted" }, "Only this weekend")), pick("swap")),
          s.choice === "swap"
            ? h(
                "div",
                { class: "ev-seg-row ev-swap-pick", attrs: { role: "group", "aria-label": "Swap for" } },
                ...others.map((b) =>
                  h(
                    "button",
                    {
                      class: "ev-seg",
                      attrs: { type: "button", "aria-pressed": String(b.id === s.boost), "data-focus": `boost-${b.id}` },
                      onClick: () => {
                        s.boost = b.id;
                        rerender();
                      },
                    },
                    b.name,
                  ),
                ),
              )
            : null,
          s.choice === "swap" ? h("p", { class: "ev-why ev-swap-pick" }, `${this.boostName(s.boost)}: ${this.boostLine(s.boost)}.`) : null,
          this.radio("wk", "skip", s.choice === "skip", false, h("span", {}, h("strong", {}, "Skip this weekend"), h("span", { class: "ev-muted" }, "No boost that weekend")), pick("skip")),
        ),
        cancelOnly ? why("Inside the last hour Keep and Swap can't be picked; only Skip works.", "clock") : null,
        h("p", { class: "ev-why", attrs: { style: "margin-top:8px" } }, "A swap or skip changes only this weekend. The next weekend keeps its normal turn."),
      ),
      h(
        "section",
        { class: "ev-sec" },
        h("h3", {}, "Every weekend"),
        h("p", { attrs: { style: "font-weight:650;margin-bottom:4px" } }, r.rotation.map((b) => this.boostName(b)).join(" → ")),
        h("p", { class: "ev-muted", attrs: { style: "font-size:0.8125rem" } }, `${lengthWords(r.hours, true)} from ${r.startDay} ${r.startTime} · pop-up ${r.announceHours} hours before · check-in ${r.checkinGlimmers} Glimmers a day`),
        h(
          "button",
          { class: "button", attrs: { type: "button", style: "margin-top:10px", ...(this.readOnly ? { disabled: "" } : {}) }, onClick: () => this.openRules() },
          icon("edit", 16),
          "Edit weekly rules",
        ),
      ),
    ];
    const primary = h(
      "button",
      {
        class: "button primary",
        attrs: { type: "button", "data-focus": "review", ...(reason ? { disabled: "" } : {}) },
        onClick: () => change && void this.review(change),
      },
      "Check and save",
    );
    return [
      this.head(
        "weekend",
        `Weekend of ${fmt.day(run.startsAt, now)}`,
        h(
          "span",
          {},
          `${fmt.when(run.startsAt, now)} to ${fmt.when(run.endsAt, now)} · ${lengthWords(run.hours, true)}`,
          change ? h("strong", { class: "ev-unsaved", attrs: { style: "display:block" } }, "Your change is not saved yet.") : null,
        ),
      ),
      body,
      this.foot(
        reason,
        change
          ? h(
              "button",
              {
                class: "button quiet",
                attrs: { type: "button" },
                onClick: () => {
                  s.choice = was;
                  s.boost = run.weekend?.boost ?? rot;
                  this.check = null;
                  this.renderSheet();
                },
              },
              "Discard",
              h("span", { class: "ev-wide-only" }, " change"),
            )
          : this.closeButton(),
        primary,
      ),
      "ev-edit",
    ];
  }

  /* ---------- The weekly rules ---------- */

  private rulesChange(d: RulesDraft): Change | null {
    const o = d.orig;
    const change: Extract<Change, { action: "weekendRules" }> = { action: "weekendRules" };
    if (JSON.stringify(d.rotation) !== JSON.stringify(o.rotation)) change.rotation = d.rotation;
    if (JSON.stringify(d.percent) !== JSON.stringify(o.percent)) change.percent = d.percent;
    if (d.hours !== o.hours) change.hours = d.hours;
    if (d.announceHours !== o.announceHours) change.announceHours = d.announceHours;
    if (d.checkinGlimmers !== o.checkinGlimmers) change.checkinGlimmers = d.checkinGlimmers;
    if (d.startsAt !== o.startsAt) change.startsAt = d.startsAt;
    return Object.keys(change).length > 1 ? change : null;
  }

  private rulesParts(s: Extract<Sheet, { kind: "rules" }>): [HTMLElement, Child[], HTMLElement, string] {
    const d = s.draft;
    const w = this.schedule!.weekend;
    const lim = w.limits;
    const now = this.now;
    const state = this.currentCheck();
    const change = this.rulesChange(d);
    const rerender = () => {
      this.renderSheet();
      this.queueCheck();
    };
    const stepper = (label: string, key: "hours" | "announceHours" | "checkinGlimmers", unit: string, min: number, max: number, stepBy: number) => {
      const v = d[key];
      const el = h("input", { class: "ev-step-input", attrs: { inputmode: "numeric", value: String(v), "aria-label": label, "data-focus": `rule-${key}` } });
      el.addEventListener("change", () => {
        const n = Math.round(Number(el.value));
        if (Number.isFinite(n)) d[key] = Math.min(max, Math.max(min, n));
        rerender();
      });
      return h(
        "div",
        { class: "ev-nfield" },
        h("span", { class: "ev-label" }, label),
        h(
          "span",
          { class: "ev-nrow" },
          h(
            "span",
            { class: "ev-stepper" },
            this.stepButton("minus", `Less: ${label}`, `rule-${key}-`, v <= min, () => {
              d[key] = Math.max(min, v - stepBy);
              rerender();
            }),
            el,
            this.stepButton("plus", `More: ${label}`, `rule-${key}+`, v >= max, () => {
              d[key] = Math.min(max, v + stepBy);
              rerender();
            }),
          ),
          h("span", { class: "ev-unit" }, unit),
        ),
        v <= min || v >= max ? h("span", { class: "ev-why" }, `From ${min} to ${max}: ${v <= min ? "this is the least" : "this is the most"}.`) : null,
      );
    };
    const dateInput = h("input", { class: "ev-date-input", attrs: { type: "date", value: isoDay(d.startsAt), "aria-label": "First weekend's date", "data-focus": "rule-date" } });
    dateInput.addEventListener("change", () => {
      const t = withDay(d.startsAt, dateInput.value);
      if (t !== null) d.startsAt = t;
      rerender();
    });
    const timeSelect = h(
      "select",
      { class: "ev-time-input", attrs: { "aria-label": "First weekend's start time", "data-focus": "rule-time" } },
      ...timeOptions(d.startsAt).map((t) => h("option", { attrs: t === fmt.time(d.startsAt) ? { selected: "" } : {} }, t)),
    );
    timeSelect.addEventListener("change", () => {
      const t = withTime(d.startsAt, timeSelect.value);
      if (t !== null) d.startsAt = t;
      rerender();
    });
    const reason = !change ? "No change yet. Change a number, the order or the start first." : state?.result?.refusal ? "Can't continue yet: fix what the red box says." : null;
    const body: Child[] = [
      ...(state?.result?.refusal ? [this.refusalBox(state.result.refusal, (t) => ((d.startsAt = t), rerender()))] : []),
      h(
        "section",
        { class: "ev-sec" },
        h("h3", {}, "Turn order"),
        h(
          "ol",
          { class: "ev-order" },
          ...d.rotation.map((b, i) =>
            h(
              "li",
              {},
              h("span", {}, `${i + 1}. ${this.boostName(b)}`),
              h(
                "span",
                { class: "ev-order-btns" },
                this.stepButton("up", `Move ${this.boostName(b)} up`, `up-${i}`, i === 0, () => {
                  [d.rotation[i - 1], d.rotation[i]] = [d.rotation[i]!, d.rotation[i - 1]!];
                  rerender();
                }),
                this.stepButton("down", `Move ${this.boostName(b)} down`, `down-${i}`, i === d.rotation.length - 1, () => {
                  [d.rotation[i + 1], d.rotation[i]] = [d.rotation[i]!, d.rotation[i + 1]!];
                  rerender();
                }),
              ),
            ),
          ),
        ),
        h("p", { class: "ev-why", attrs: { style: "margin-top:6px" } }, "The top boost can't move up and the bottom one can't move down."),
      ),
      h(
        "section",
        { class: "ev-sec" },
        h("h3", {}, "Numbers"),
        h(
          "div",
          { class: "ev-nfield" },
          h("span", { class: "ev-label" }, "Boost for each (%)"),
          h(
            "span",
            { class: "ev-nparts ev-pct" },
            ...w.boosts.map((b) => {
              const el = h("input", {
                class: "ev-part-input",
                attrs: { inputmode: "numeric", value: String(d.percent[b.id]), "aria-label": `${b.name} (%)`, "data-focus": `pct-${b.id}` },
              });
              el.addEventListener("change", () => {
                const n = Math.round(Number(el.value));
                if (Number.isFinite(n)) d.percent[b.id] = Math.min(lim.maxPercent, Math.max(lim.minPercent, n));
                rerender();
              });
              return h("label", { class: "ev-npart" }, h("span", { class: "ev-npart-label" }, b.name), el);
            }),
          ),
          h("span", { class: "ev-why" }, `Each from ${lim.minPercent}% to ${lim.maxPercent}%.`),
        ),
        stepper("How long each weekend runs", "hours", "hours", lim.minHours, lim.maxHours, 1),
        stepper("Pop-up before it starts", "announceHours", "hours", 0, lim.maxAnnounceHours, 1),
        stepper("Check-in gift each day", "checkinGlimmers", "Glimmers", 0, lim.maxCheckinGlimmers, 5),
      ),
      h(
        "section",
        { class: "ev-sec" },
        h("h3", {}, "First weekend with the new rules"),
        h(
          "div",
          { class: "ev-when-grid" },
          h(
            "div",
            { class: "ev-field" },
            h("span", { class: "ev-label" }, "Starts"),
            h(
              "span",
              { class: "ev-stepper" },
              this.stepButton("back", "Day before", "rday-", false, () => ((d.startsAt -= DAY), rerender())),
              h("label", { class: "ev-date-pick", onClick: () => { try { dateInput.showPicker?.(); } catch { /* the input opens its own picker */ } } }, icon("calendar", 16), h("span", {}, fmt.dayY(d.startsAt)), dateInput),
              this.stepButton("chevron", "Day after", "rday+", false, () => ((d.startsAt += DAY), rerender())),
            ),
          ),
          h("div", { class: "ev-field" }, h("span", { class: "ev-label" }, "At"), h("label", { class: "ev-time-pick" }, h("span", {}, fmt.time(d.startsAt)), icon("down", 14), timeSelect)),
        ),
        h("p", { class: "ev-why" }, `Its weekday and time become every later weekend's. Swaps and skips already set stay. Now: ${fmt.when(w.appliesFrom, now)}.`),
      ),
    ];
    const primary = h(
      "button",
      { class: "button primary", attrs: { type: "button", "data-focus": "review", ...(reason ? { disabled: "" } : {}) }, onClick: () => change && void this.review(change) },
      "Check and save",
    );
    return [
      this.head("weekend", "Weekly rules for weekend boosts", `They apply from the weekend of ${fmt.day(w.appliesFrom, now)}. A weekend boost already running keeps its rules.`),
      body,
      this.foot(reason, this.closeButton(), primary),
      "ev-edit",
    ];
  }

  /* ---------- A cancelled run: bring it back ---------- */

  private restoreParts(run: RunView): [HTMLElement, Child[], HTMLElement, string] {
    const now = this.now;
    const body: Child[] = [
      h("div", { class: "ev-box ev-box-lock" }, icon("x", 18), h("div", {}, h("strong", {}, "This run is cancelled."), h("p", {}, "It will not run and players never see it. The rest of the series is not changed."))),
      this.dl([
        ["Would start", fmt.whenY(run.startsAt)],
        ["Would end", fmt.whenY(run.endsAt)],
        ["Length and repeat", `${lengthWords(run.hours)} · ${REPEAT_WORDS[run.repeat]}`],
      ]),
    ];
    const reason = this.readOnly ? "The schedule could not be read, so nothing can be saved now." : run.edit === "cancelOnly" ? "It would start in less than 1 hour, so it can't come back now." : null;
    return [
      this.head(run.kind, `${run.name} (cancelled)`, `${run.kindLabel} · ${fmt.when(run.startsAt, now)}`),
      body,
      this.foot(
        reason,
        this.closeButton(),
        h(
          "button",
          { class: "button primary", attrs: { type: "button", "data-focus": "review", ...(reason ? { disabled: "" } : {}) }, onClick: () => void this.review({ action: "restore", ref: run.ref }) },
          "Check and bring back",
        ),
      ),
      "ev-edit",
    ];
  }

  /* ---------- Schedule event: pick which ---------- */

  private pickParts(): [HTMLElement, Child[], HTMLElement, string] {
    const s = this.schedule!;
    const now = this.now;
    const groups: [string, (e: CatalogueEvent) => boolean][] = [
      ["Wave events (one at a time)", (e) => e.kind === "wave"],
      ["Other events", (e) => e.kind !== "wave" && e.kind !== "calendar" && (e.kind !== "weekend" || !s.weekend.on)],
      [`Holiday calendars (${lengthWords(s.catalogue.find((e) => e.kind === "calendar")?.minHours ?? 336)} at least)`, (e) => e.kind === "calendar"],
    ];
    const stateKind = (e: CatalogueEvent): string =>
      s.running.some((r) => r.event === e.event) ? "on" : s.upcoming.some((r) => r.event === e.event && !r.cancelled) ? "next" : "off";
    const state = (e: CatalogueEvent): string => {
      const live = s.running.find((r) => r.event === e.event);
      if (live) return `Running now, ends ${fmt.day(live.endsAt, now)}`;
      const next = s.upcoming.find((r) => r.event === e.event && !r.cancelled);
      return next ? `Next: ${fmt.day(next.startsAt, now)}` : "Not scheduled";
    };
    const body: Child[] = groups.map(([label, test]) => {
      const list = s.catalogue.filter(test);
      if (!list.length) return null;
      return h(
        "section",
        { class: "ev-sec" },
        h("h3", {}, label),
        ...list.map((e) =>
          h(
            "button",
            { class: "ev-pick", attrs: { type: "button", "data-pick": e.event }, onClick: () => this.openNew(e) },
            kindTile(e.kind),
            h("span", {}, h("strong", {}, e.name), h("span", { class: "ev-muted" }, e.blurb), h("span", { class: `ev-pick-state ev-pick-${stateKind(e)}` }, state(e))),
            icon("chevron", 18),
          ),
        ),
      );
    });
    return [this.head("plus", "Schedule an event", "Pick the event. You set the dates and numbers next."), body, this.foot(null, this.closeButton()), "ev-edit"];
  }

  /* ---------- The confirm sheet: the only safeguard ---------- */

  private confirmParts(sheet: Extract<Sheet, { kind: "confirm" }>): [HTMLElement, Child[], HTMLElement, string] {
    const p = sheet.result.preview!;
    const now = this.now;
    const event = p.event ? this.catalogue(p.event) : undefined;
    const kind: EventKind = event?.kind ?? "weekend";
    const name = p.name ?? event?.name ?? "";
    const kindWords = (event?.kindLabel ?? this.kindLabel(kind, "")).toLowerCase();
    /** " (was ...)" after a value that changed, or nothing. */
    const was = <T>(now_: T | undefined, before: T | undefined, show: (v: T) => string): Child[] =>
      p.was && before !== undefined && now_ !== undefined && JSON.stringify(now_) !== JSON.stringify(before)
        ? [" ", h("span", { class: "ev-was" }, `(was ${show(before)})`)]
        : [];
    const lockLine = p.lockFrom ? `Check it now. From ${fmt.when(p.lockFrom, now)} it is locked: no changes, no stop.` : "Check it now.";
    const overlapsRow = (): [string, Child] => {
      const list = [...sheet.result.overlaps].sort((a, b) => a.startsAt - b.startsAt);
      return [
        "Same time as (allowed)",
        list.length
          ? h(
              "span",
              { class: "ev-warn-text" },
              icon("warn", 16),
              h(
                "span",
                {},
                ...list.flatMap((o, i) => [
                  i ? h("br") : null,
                  `${o.name}${o.kind === "weekend" ? " (weekend boost)" : ""} `,
                  h("span", { class: "ev-muted" }, `(${fmt.short(o.startsAt)} to ${fmt.short(o.endsAt)})`),
                ]),
              ),
            )
          : "Nothing else",
      ];
    };
    let title: string;
    let lead: string;
    let yes: string;
    let danger = false;
    let rows: [string, Child][] = [];
    const eventRow: [string, Child] = ["Event", h("span", {}, name, h("span", { class: "ev-muted" }, ` (${kindWords})`))];

    if (p.action === "cancel") {
      danger = true;
      title = `Cancel ${name}?`;
      lead = "It will not run. Players never see it. You can schedule it again later.";
      yes = p.scope === "later" ? "Yes, cancel these runs" : "Yes, cancel this run";
      const c = p.cancels;
      rows = [
        eventRow,
        ["Was going to start", p.startsAt ? fmt.whenY(p.startsAt) : "–"],
        ["Was going to end", p.endsAt ? fmt.whenY(p.endsAt) : "–"],
        ["Length", p.hours ? lengthWords(p.hours, kind === "weekend") : "–"],
        [
          "Cancels",
          h(
            "span",
            {},
            p.affects ?? (p.scope === "later" ? "This run and all later runs" : "Only this run"),
            c && c.runs.length > 1
              ? h("ul", { class: "ev-num-list", attrs: { style: "margin-top:4px" } }, ...c.runs.map((r) => h("li", {}, `${fmt.day(r.startsAt, now)} to ${fmt.day(r.endsAt, now)}`)))
              : null,
            c?.endless ? h("span", { class: "ev-muted", attrs: { style: "display:block" } }, "and every run after that: the series stops.") : c && c.count !== null && c.count > c.runs.length ? h("span", { class: "ev-muted", attrs: { style: "display:block" } }, `${c.count} runs in all.`) : null,
          ),
        ],
      ];
      if (p.repeat && p.repeat !== "once" && p.scope !== "later") rows.push(["Later runs", "Stay scheduled."]);
    } else if (p.action === "weekend") {
      const before = p.weekend?.before;
      const after = p.weekend?.after;
      const side = (x: typeof after) => (!x || x.how === "skipped" || !x.boost ? "No boost (skipped)" : x.name);
      title = `Change the weekend of ${p.startsAt ? fmt.day(p.startsAt, now) : ""}?`;
      lead = lockLine;
      yes = "Yes, save changes";
      rows = [
        ["Weekend", p.startsAt && p.endsAt ? `${fmt.when(p.startsAt, now)} to ${fmt.when(p.endsAt, now)}` : "–"],
        ["Boost", h("span", {}, side(after), after?.line && after.how !== "skipped" ? h("span", { class: "ev-muted", attrs: { style: "display:block;font-weight:500" } }, after.line) : null, h("span", { class: "ev-was" }, `(was ${side(before)})`))],
        ["Length", p.hours ? lengthWords(p.hours, true) : "–"],
        ["Other weekends", "Keep their normal turn"],
        after?.how === "skipped" ? ["Same time as", "Nothing: no boost that weekend"] : overlapsRow(),
      ];
    } else if (p.action === "weekendRules") {
      title = "Save the weekly rules?";
      lead = `They apply to every weekend from ${fmt.day(p.appliesFrom ?? p.startsAt ?? now, now)}. A weekend boost already running keeps its rules.`;
      yes = "Yes, save the rules";
      rows = (p.changes ?? []).map((c) => [c.label, h("span", {}, this.ruleValue(c.field, c.to), h("span", { class: "ev-was" }, `(was ${this.ruleValue(c.field, c.from)})`))]);
      if (p.weekends?.length)
        rows.push([
          `Next ${p.weekends.length} weekends`,
          h("span", {}, ...p.weekends.flatMap((x, i) => [i ? h("br") : null, `${fmt.day(x.startsAt, now)}: ${x.boost ? `${x.name} (${x.percent}%)` : "no boost"}`])),
        ]);
    } else {
      const create = p.action === "create";
      const restore = p.action === "restore";
      title = create ? `Schedule ${name}?` : restore ? `Bring back ${name}?` : `Save changes to ${name}?`;
      lead = lockLine;
      yes = create ? "Yes, schedule it" : restore ? "Yes, bring it back" : "Yes, save changes";
      const w = p.was ?? null;
      rows = [
        eventRow,
        ["Starts", h("span", {}, p.startsAt ? fmt.whenY(p.startsAt) : "–", ...was(p.startsAt, w?.startsAt, (v) => fmt.when(v, now)))],
        ["Ends", h("span", {}, p.endsAt ? fmt.whenY(p.endsAt) : "–", ...was(p.endsAt, w?.endsAt, (v) => fmt.when(v, now)))],
        [
          "Length and repeat",
          h(
            "span",
            {},
            p.hours ? lengthWords(p.hours, kind === "weekend") : "–",
            ...was(p.hours, w?.hours, (v) => lengthWords(v, kind === "weekend")),
            ` · ${p.repeat ? REPEAT_WORDS[p.repeat] : ""}`,
            ...was(p.repeat, w?.repeat, (v) => REPEAT_WORDS[v]),
            p.affects && p.repeat !== "once"
              ? h("span", { class: p.scope === "later" ? "ev-affects ev-affects-later" : "ev-affects ev-muted" }, p.affects)
              : null,
          ),
        ],
      ];
      if (event?.numbers.length) rows.push(["Numbers", this.confirmNumbers(event, (p.numbers ?? {}) as Record<string, NumberValue>, (w?.numbers ?? null) as Record<string, NumberValue> | null)]);
      if (p.nextRuns?.length)
        rows.push([
          "Later runs",
          h("span", {}, ...p.nextRuns.flatMap((r, i) => [i ? h("br") : null, `${fmt.day(r.startsAt, now)} to ${fmt.day(r.endsAt, now)}`])),
        ]);
      rows.push(overlapsRow());
    }
    const yesButton = h(
      "button",
      {
        class: `button ${danger ? "danger" : "primary"}`,
        attrs: { type: "button", "data-focus": "yes", ...(sheet.saving ? { disabled: "" } : {}) },
        onClick: () => void this.save(sheet),
      },
      sheet.saving ? "Saving…" : yes,
    );
    const backButton = h(
      "button",
      { class: "button quiet", attrs: { type: "button", "data-autofocus": "", ...(sheet.saving ? { disabled: "" } : {}) }, onClick: () => this.back(sheet) },
      danger ? "Keep it" : "Go back",
    );
    const tile = h("span", { class: `ev-kind-ic ev-tone-${danger ? "bad" : kind}` }, icon(danger ? "x" : (KIND_ICON[kind] ?? "calendar"), 20));
    return [
      h("header", { class: "ev-sheet-head" }, h("div", { class: "ev-sheet-title" }, tile, h("div", {}, h("h2", { attrs: { id: "ev-sheet-title" } }, title), h("p", {}, lead)))),
      [this.dl(rows), h("p", { class: "ev-tz" }, icon("clock", 14), "Singapore time.")],
      this.foot(null, backButton, yesButton),
      "ev-confirm",
    ];
  }

  /** The numbers on the confirm sheet, each changed one with "(was ...)". */
  private confirmNumbers(event: CatalogueEvent, numbers: Record<string, NumberValue>, before: Record<string, NumberValue> | null): HTMLElement {
    return h(
      "ul",
      { class: "ev-num-list" },
      ...event.numbers.map((f) => {
        const v = numbers[f.key];
        const o = before?.[f.key];
        const nf = f.notFinal ? h("span", { class: "ev-muted" }, " (not approved yet)") : null;
        if (Array.isArray(v)) {
          const ov = Array.isArray(o) ? o : null;
          return h(
            "li",
            {},
            h("span", { class: "ev-num-label" }, f.label, labelSaysUnit(f) ? "" : ` (${f.unit})`, nf),
            h(
              "span",
              { class: "ev-parts" },
              ...v.map((x, i) => {
                const diff = ov && ov[i] !== x;
                return h(
                  "span",
                  { class: `ev-part${diff ? " is-changed" : ""}` },
                  `${f.parts?.[i] ?? `Part ${i + 1}`}: `,
                  h("strong", {}, String(shown(x, f))),
                  diff ? h("span", { class: "ev-was" }, `(was ${shown(ov[i]!, f)})`) : null,
                );
              }),
            ),
          );
        }
        const diff = o !== undefined && v !== undefined && o !== v;
        return h("li", {}, `${f.label}: ${valueText(f, v)}`, nf, diff ? h("span", { class: "ev-was" }, `(was ${valueText(f, o)})`) : null);
      }),
    );
  }

  /** A weekly rule's value in words, for the confirm sheet. */
  private ruleValue(field: string, value: unknown): string {
    if (field === "rotation" && Array.isArray(value)) return value.map((b) => this.boostName(b as BoostId)).join(" → ");
    if (field === "percent" && value && typeof value === "object")
      return Object.entries(value as Record<string, number>)
        .map(([b, p]) => `${this.boostName(b as BoostId)} ${p}%`)
        .join(" · ");
    if ((field === "hours" || field === "announceHours") && typeof value === "number") return `${value} hours`;
    if (field === "checkinGlimmers" && typeof value === "number") return `${value} Glimmers a day`;
    if (field === "startsAt" && typeof value === "number") return fmt.when(value, this.now);
    if (typeof value === "number" && value > 1_000_000_000) return fmt.when(value, this.now);
    return String(value ?? "–");
  }
}

/** Home's "Live events" line: "Krallen Hunt (ends tomorrow, 08:00), Thanksgiving, Monster Madness." */
export const liveLine = (running: readonly { name: string; endsAt: number }[], now: number): string => {
  if (!running.length) return "Nothing is running now. Open Events to see what is coming up.";
  const sorted = [...running].sort((a, b) => a.endsAt - b.endsAt);
  const [first, ...rest] = sorted;
  const head = `${first!.name} (ends ${fmt.inDays(first!.endsAt, now)}, ${fmt.time(first!.endsAt)})`;
  return `${[head, ...rest.map((r) => r.name)].join(", ")}.`;
};
