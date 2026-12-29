import { ApiError } from "@/api/http";
import { adminGet, adminPost, type Envelope } from "./api";
import { h, replace } from "./dom";
import { dateTime, plural } from "./format";
import { errorWords } from "./shiny";

/**
 * Monster Dominion's season, at the foot of the Events page: its start date,
 * registration, on and off, and who changed what
 * (server: `controllers/admin/dominion.ts`).
 */

export interface DominionPanel {
  now: number;
  enabled: boolean;
  startsAt: number | null;
  endsAt: number | null;
  resultsUntil: number | null;
  opensAt: number | null;
  registration: "auto" | "open" | "closed";
  registrationOpen: boolean;
  phase: "before" | "registration" | "expansion" | "battle" | "finale" | "results" | "over" | null;
  /** A test server's own setting: the controls only show it. */
  pinned: boolean;
  drawn: boolean;
  registered: number;
  worlds: number;
  bots: number;
  problems: { world: number; since: number; message: string }[];
  updatedAt: string | null;
  log: { at: string; by: number | null; summary: string }[];
}

type Change =
  | { action: "schedule"; startsAt: number; newSeason?: true }
  | { action: "registration"; mode: DominionPanel["registration"] }
  | { action: "switch"; on: boolean };

const PATH = "/api/:apiVersion/admin/dominion";
export const fetchDominion = (): Promise<Envelope<DominionPanel>> => adminGet(PATH);
export const changeDominion = (change: Change): Promise<Envelope<DominionPanel>> => adminPost(PATH, { ...change });

const iso = (at: number): string => new Date(at * 1000).toISOString();

/** The date and time boxes are UTC, as the season's clock is. Null for an empty or broken one. */
export const utcSeconds = (date: string, time: string): number | null => {
  const ms = Date.parse(`${date}T${time.slice(0, 5)}:00Z`);
  return Number.isFinite(ms) ? ms / 1000 : null;
};

export const seasonWords = (panel: DominionPanel): string => {
  if (panel.startsAt === null) return "No season planned.";
  const start = dateTime(iso(panel.startsAt));
  if (!panel.enabled) return `Off. Players see nothing. Start date: ${start}.`;
  switch (panel.phase) {
    case "before":
    case "registration":
      return `Starts ${start}. Registration is ${panel.registrationOpen ? "open" : "closed"}.`;
    case "results": return `Finished ${dateTime(iso(panel.endsAt!))}. Players can see the results until ${dateTime(iso(panel.resultsUntil!))}.`;
    case "over":
    case null: return `Finished ${dateTime(iso(panel.endsAt!))}. Players no longer see it.`;
    default: return `Running until ${dateTime(iso(panel.endsAt!))}. Registration is closed.`;
  }
};

const REGISTRATION: readonly [DominionPanel["registration"], string][] = [
  ["auto", "Automatic"], ["open", "Open"], ["closed", "Closed"],
];

export class DominionSeasonView {
  readonly element = h("section", { class: "panel botcheck-switches dominion-season", attrs: { "aria-labelledby": "dominion-season-title" } });
  private panel: DominionPanel | null = null;
  private failed: string | null = null;
  private refusal: string | null = null;
  /** A refused date that the owner may still confirm as a new season. */
  private confirming: number | null = null;
  private busy = false;
  private draft: { date: string; time: string } | null = null;

  constructor(private readonly options: { readonly say: (message: string) => void }) {
    this.render();
  }

  async refresh(): Promise<void> {
    if (this.busy) return;
    try {
      this.panel = await fetchDominion();
      this.failed = null;
    } catch (err) {
      this.failed = `Could not load Monster Dominion: ${errorWords(err)}`;
    }
    // Never redraw the date boxes under the owner's typing.
    if (!this.draft || !this.panel) this.render();
  }

  private async send(change: Change, done: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.refusal = null;
    this.confirming = null;
    this.render();
    try {
      this.panel = await changeDominion(change);
      if (change.action === "schedule") this.draft = null;
      this.options.say(done);
    } catch (err) {
      this.refusal = errorWords(err);
      const reason = err instanceof ApiError ? (err.body as { reason?: unknown } | undefined)?.reason : undefined;
      if (reason === "confirmNew" && change.action === "schedule") this.confirming = change.startsAt;
      this.options.say(`Not changed: ${this.refusal}`);
    }
    this.busy = false;
    this.render();
  }

  private choices<T>(label: string, now: T, options: readonly [T, string][], pick: (value: T) => void, locked: boolean): HTMLElement {
    return h("div", { class: "segmented", attrs: { role: "group", "aria-label": label } },
      ...options.map(([value, words]) => h("button", {
        class: "seg",
        attrs: {
          type: "button", "aria-pressed": String(value === now), "data-value": value === true ? "on" : String(value),
          ...(this.busy || locked ? { disabled: "" } : {}),
        },
        onClick: () => { if (value !== now) pick(value); },
      }, words)));
  }

  private row(title: string, what: string, control: HTMLElement): HTMLElement {
    return h("li", { class: "botcheck-switch" },
      h("div", { class: "botcheck-switch-text" }, h("strong", {}, title), h("p", { class: "hint" }, what)), control);
  }

  private dateRow(panel: DominionPanel): HTMLElement {
    const [day, clock] = panel.startsAt === null ? ["", "12:00"] : [iso(panel.startsAt).slice(0, 10), iso(panel.startsAt).slice(11, 16)];
    const locked = this.busy || panel.pinned ? { disabled: "" } : {};
    const date = h("input", { attrs: { type: "date", "aria-label": "Start date (UTC)", value: this.draft?.date ?? day!, ...locked } });
    const time = h("input", { attrs: { type: "time", "aria-label": "Start time (UTC)", value: this.draft?.time ?? clock!, ...locked } });
    const local = h("span", { class: "hint" });
    const save = h("button", { class: "button", attrs: { type: "submit", ...locked } }, "Save date");
    const show = (): void => {
      const at = utcSeconds(date.value, time.value);
      local.textContent = at === null ? "UTC" : `UTC (${dateTime(iso(at))} your time)`;
    };
    for (const input of [date, time]) {
      input.addEventListener("input", () => {
        this.draft = { date: date.value, time: time.value };
        show();
      });
    }
    show();
    const form = h("form", { class: "dominion-season-date" }, date, time, local, save);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const startsAt = utcSeconds(date.value, time.value);
      if (startsAt === null) return this.options.say("Pick a date and a time.");
      void this.send({ action: "schedule", startsAt }, "Season date saved.");
    });
    return form;
  }

  private render(): void {
    const title = h("h2", { class: "section-title", attrs: { id: "dominion-season-title" } }, "Monster Dominion");
    const panel = this.panel;
    if (!panel) {
      replace(this.element, title, this.failed ? h("p", { class: "form-error" }, this.failed) : h("div", { class: "skeleton" }));
      return;
    }
    const started = panel.startsAt !== null && panel.now >= panel.startsAt;
    const confirming = this.confirming;
    replace(
      this.element, title,
      h("p", { class: "dominion-season-now" }, seasonWords(panel)),
      panel.pinned ? h("p", { class: "hint" }, "This test server's season is set by DOMINION_START_UTC, so it can't be changed here.") : null,
      panel.startsAt === null ? null : h("p", { class: "hint" },
        plural(panel.registered, "registered player") +
        (panel.drawn ? `, ${plural(panel.worlds, "world")}, ${plural(panel.bots, "bot")} filling empty places.` : ". Bots fill the empty places at the start.")),
      ...panel.problems.map((problem) => h("p", { class: "form-error" },
        `World ${problem.world} has been failing since ${dateTime(iso(problem.since))}: ${problem.message}. The other worlds keep running.`)),
      h("ul", { class: "botcheck-switch-list" },
        this.row("Event", "Off hides it from players and stops its clock. Nothing is deleted.",
          this.choices("Event", panel.enabled, [[true, "On"], [false, "Off"]],
            (on) => void this.send({ action: "switch", on }, `Monster Dominion switched ${on ? "on" : "off"}.`), panel.pinned)),
        this.row("Start", "A new date keeps every registered player and their yard plan. A season that has begun keeps its date.", this.dateRow(panel)),
        this.row("Registration", started ? "Closed for good once a season has begun."
          : `Automatic opens it 7 days before the start${panel.opensAt === null ? "" : `, on ${dateTime(iso(panel.opensAt))}`}.`,
          this.choices("Registration", panel.registration, REGISTRATION,
            (mode) => void this.send({ action: "registration", mode }, "Registration saved."), panel.pinned || started || panel.startsAt === null)),
      ),
      this.refusal ? h("p", { class: "form-error", attrs: { role: "alert" } }, this.refusal) : null,
      confirming === null ? null : h("button", {
        class: "button",
        attrs: { type: "button", ...(this.busy ? { disabled: "" } : {}) },
        onClick: () => void this.send({ action: "schedule", startsAt: confirming, newSeason: true }, "New season planned."),
      }, "Start a new season without them"),
      panel.log.length === 0 ? null : h("details", { class: "dominion-season-log" },
        h("summary", {}, "Changes"),
        h("ul", {}, ...panel.log.map((line) => h("li", {}, `${dateTime(line.at)} · ${line.summary}${line.by === null ? "" : ` (user ${line.by})`}`)))),
    );
  }
}
