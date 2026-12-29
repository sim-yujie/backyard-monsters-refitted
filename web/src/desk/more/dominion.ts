import { ApiError } from "@/api/http";
import { h, type Child } from "../../admin/dom";
import { changeDominion, fetchDominion, utcSeconds, type DominionPanel } from "../../admin/dominion";
import { count, plural } from "../../admin/format";
import { draftField, type Desk } from "../frame";
import { errorBox, ic, link, quiet, Region, when } from "../parts";
import { playerHash } from "../route";
import { Ask, Asks, card, field, fold, Page, pairs } from "./page";

/** Monster Dominion's season: how it is now, on and off, its start, registration, and who changed what. */

/** The time offered with a new date, UTC. */
const NOON = "12:00";
type Mode = DominionPanel["registration"];
const iso = (at: number): string => new Date(at * 1000).toISOString();
const words = (at: number, zone?: string): string =>
  new Date(at * 1000).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", ...(zone ? { timeZone: zone } : {}) });
export const utcWords = (at: number): string => `${words(at, "UTC")} UTC`;
export const localWords = (at: number): string => `${words(at)} your time`;
const both = (at: number): Child => h("span", {}, utcWords(at), h("small", {}, localWords(at)));

const begun = (panel: DominionPanel): boolean => panel.startsAt !== null && panel.now >= panel.startsAt;
const running = (panel: DominionPanel): boolean => begun(panel) && panel.endsAt !== null && panel.now < panel.endsAt;

/** The season in one short sentence, and the word on the Events page. */
export const seasonNow = (panel: DominionPanel): { word: string; text: string } => {
  if (panel.startsAt === null) return { word: "Off", text: "No season is planned." };
  if (!panel.enabled) return { word: "Off", text: "Off. Players see nothing of it." };
  switch (panel.phase) {
    case "before":
    case "registration":
      return { word: panel.registrationOpen ? "Registration is open" : "Planned", text: `The season is planned. Registration is ${panel.registrationOpen ? "open" : "closed"}.` };
    case "results":
      return { word: "Results", text: "The season is over. Players can still see the results." };
    case "over":
    case null:
      return { word: "Over", text: "The season is over. Players do not see it any more." };
    default:
      return { word: "Running", text: "The season is running. Registration is closed." };
  }
};

const MODES: Readonly<Record<Mode, { name: string; press: string; question: string; line: (panel: DominionPanel) => string }>> = {
  auto: { name: "Automatic", press: "Automatic", question: "Let registration open by itself?", line: ({ opensAt }) => `It opens 7 days before the start${opensAt === null ? "" : `: ${utcWords(opensAt)}. That is ${localWords(opensAt)}`}.` },
  open: { name: "Open", press: "Open it now", question: "Open registration now?", line: () => "Players can register from now on, until the season starts." },
  closed: { name: "Closed", press: "Close it", question: "Close registration?", line: () => "Nobody can register until you change it." },
};

export class DominionPage extends Page<DominionPanel> {
  private readonly now = new Region(h("div", {}));
  private readonly troubles = new Region(h("div", {}));
  private readonly startNow = new Region(h("div", {}));
  private readonly registration = new Region(h("div", {}));
  private readonly log = new Region(h("div", {}));
  private readonly asks = new Asks();
  private readonly date: HTMLInputElement;
  private readonly time: HTMLInputElement;
  private readonly local = h("p", { class: "quiet", attrs: { role: "status" } });
  private readonly save = new Ask("dominion-date", { label: "Save the start", question: "", yes: "", run: () => Promise.resolve() });
  private readonly fresh = new Region(h("div", {}));
  private readonly form: HTMLElement;
  /** A date the server refused because players are in the season before it, and its words. */
  private confirming: { startsAt: number; why: string } | null = null;
  private timer = 0;

  constructor(desk: Desk) {
    super(desk, { id: "dominion", topics: ["settings"], onReturn: true, lede: "One season at a time: 14 days, then 7 days of results." });
    const typed = (): void => {
      this.confirming = null;
      this.save.back();
      this.asks.back("dominion-new");
      if (this.value) this.drawStart(this.value);
    };
    this.date = draftField(desk, "dominion:date", h("input", { attrs: { type: "date" } }), "", typed);
    this.time = draftField(desk, "dominion:time", h("input", { attrs: { type: "time" } }), NOON, typed);
    this.form = h("div", { class: "form" }, h("div", { class: "amounts" }, field("New start date, UTC", this.date), field("Time, UTC", this.time)), this.local, this.save.element, this.fresh.element);
  }

  protected fetch(): Promise<DominionPanel> {
    return fetchDominion();
  }

  override leave(): void {
    super.leave();
    window.clearTimeout(this.timer);
  }

  protected parts(): Child[] {
    return [this.troubles.element, h("section", { class: "step card" }, this.now.element), card("Start", this.startNow.element, this.form), card("Registration", this.registration.element), this.log.element];
  }

  protected draw(panel: DominionPanel): void {
    const { startsAt, problems } = panel;
    const today = new Date().toDateString();
    this.troubles.show([problems, today], () =>
      problems.length
        ? [
            h(
              "ul",
              { class: "problems" },
              ...problems.map((one) =>
                h(
                  "li",
                  { class: "is-bad" },
                  h("h3", {}, ic("warn"), h("span", {}, `World ${one.world} has a problem`)),
                  h("p", {}, `Since ${when(iso(one.since))}. The other worlds keep running.`),
                  h("details", { attrs: { "data-key": `world-${one.world}` } }, h("summary", {}, "Exact text"), h("pre", { class: "raw stack" }, one.message)),
                ),
              ),
            ),
          ]
        : [],
    );
    this.now.show([{ ...panel, now: begun(panel), log: null }, today], () => [
      h("p", { class: "big" }, seasonNow(panel).text),
      panel.pinned ? quiet("This is a test server and its season is set on the server itself (DOMINION_START_UTC). It cannot be changed here.") : null,
      startsAt === null
        ? null
        : pairs(
            ["Registered", plural(panel.registered, "player")],
            ["Worlds", panel.drawn ? count(panel.worlds) : "Made at the start"],
            ["Bots", panel.drawn ? `${count(panel.bots)}, in the empty places` : "They fill the empty places at the start"],
          ),
      this.switch(panel),
    ]);
    this.startNow.show([startsAt, panel.endsAt, panel.resultsUntil], () => [
      startsAt === null ? quiet("No date yet.") : pairs(["Starts", both(startsAt)], ["Ends", both(panel.endsAt!)], ["Results until", both(panel.resultsUntil!)]),
    ]);
    this.drawStart(panel);
    this.registration.show([panel.registration, panel.registrationOpen, panel.enabled, panel.opensAt, begun(panel), panel.pinned], () => this.modes(panel));
    this.log.show([panel.log, today], () =>
      panel.log.length
        ? [
            fold(
              "What was changed",
              "log",
              h("ul", { class: "log" }, ...panel.log.map((line) => h("li", {}, h("small", {}, when(line.at), line.by === null ? null : ", ", line.by === null ? null : link(playerHash(line.by), `number ${line.by}`)), h("p", {}, line.summary)))),
            ),
          ]
        : [],
    );
    // The clock moves the season on without writing anything: read again then.
    window.clearTimeout(this.timer);
    const next = Math.min(...[panel.opensAt, startsAt, panel.endsAt, panel.resultsUntil].map((at) => (at !== null && at > panel.now ? at - panel.now : Infinity)));
    if (Number.isFinite(next)) this.timer = window.setTimeout(() => void this.again(), Math.min(next * 1_000 + 2_000, 86_400_000));
  }

  private switch(panel: DominionPanel): Child {
    const { enabled: on, startsAt } = panel;
    if (panel.pinned) return null;
    if (startsAt === null) return quiet("Pick a start below first. Then it can be turned on.");
    return this.asks.of("dominion-switch", {
      label: on ? "Turn off" : "Turn on",
      look: on ? (running(panel) ? "danger" : "") : "primary",
      question: `Turn Monster Dominion ${on ? "off" : "on"} for everybody?`,
      lines: on
        ? ["Players do not see it any more.", ...(running(panel) ? ["Its clock stops, in the middle of the season."] : []), "Nothing is deleted."]
        : ["Players see it in the game.", `It ${begun(panel) ? "began" : "starts"} ${utcWords(startsAt)}.`, `That is ${localWords(startsAt)}.`],
      yes: on ? "Yes, turn off" : "Yes, turn on",
      run: async () => {
        await changeDominion({ action: "switch", on: !on });
        this.desk.say(`Monster Dominion is ${on ? "off" : "on"}.`);
        await this.again();
      },
    });
  }

  private modes(panel: DominionPanel): Child[] {
    if (panel.startsAt === null) return [quiet("Pick a start first.")];
    if (begun(panel)) return [h("p", {}, "Closed for good: the season has begun.")];
    const now = h("p", {}, h("strong", {}, MODES[panel.registration].name), panel.registration === "auto" ? `. ${panel.registrationOpen ? "Open now." : "Closed now."}` : ".");
    if (panel.pinned) return [now];
    return [
      now,
      panel.registration === "auto" ? quiet(MODES.auto.line(panel)) : null,
      h(
        "div",
        { class: "askrow" },
        ...(["auto", "open", "closed"] as const)
          .filter((mode) => mode !== panel.registration)
          .map((mode) =>
            this.asks.of(`dominion-${mode}`, {
              label: MODES[mode].press,
              look: "",
              question: MODES[mode].question,
              lines: [MODES[mode].line(panel), ...(panel.enabled ? [] : ["The event is off, so players see this only when it is turned on."])],
              yes: "Yes, change it",
              run: async () => {
                await changeDominion({ action: "registration", mode });
                this.desk.say(`Registration: ${MODES[mode].name.toLowerCase()}.`);
                await this.again();
              },
            }),
          ),
      ),
    ];
  }

  /** The fields stay as they are; what they say below them follows. */
  private drawStart(panel: DominionPanel): void {
    this.form.hidden = panel.pinned;
    const at = utcSeconds(this.date.value, this.time.value);
    this.local.textContent = at === null ? "Your own time shows here." : `That is ${localWords(at)}.`;
    this.save.with({
      label: panel.startsAt === null ? "Save the start" : "Change the start",
      look: "",
      question: at === null ? "" : `Start Monster Dominion ${utcWords(at)}?`,
      lines: [
        ...(at === null ? [] : [`That is ${localWords(at)}.`]),
        ...(panel.startsAt !== null && !panel.drawn && panel.registered > 0 ? [`${plural(panel.registered, "registered player")} and their yard plans move along.`] : []),
        ...(panel.registration === "auto" ? ["Registration opens by itself 7 days before."] : []),
        ...(panel.enabled ? [] : ["The event stays off until you turn it on."]),
      ],
      yes: "Yes, save it",
      check: () => (at === null ? "Pick a date and a time." : null),
      run: () => this.schedule(at!, false),
    });
    const { confirming } = this;
    this.fresh.show([confirming, panel.registered], () =>
      confirming
        ? [
            errorBox(confirming.why),
            this.asks.of("dominion-new", {
              label: "Start a new season without them",
              look: "danger",
              question: `Start a new season ${utcWords(confirming.startsAt)}, without the ${plural(panel.registered, "player")} of the last one?`,
              lines: [`That is ${localWords(confirming.startsAt)}.`, "They must register again.", "Registration goes back to automatic."],
              yes: "Yes, start a new season",
              run: () => this.schedule(confirming.startsAt, true),
            }),
          ]
        : [],
    );
  }

  private async schedule(startsAt: number, newSeason: boolean): Promise<void> {
    try {
      await changeDominion({ action: "schedule", startsAt, ...(newSeason ? { newSeason: true as const } : {}) });
    } catch (err) {
      const reason = err instanceof ApiError ? (err.body as { reason?: unknown } | undefined)?.reason : undefined;
      if (reason !== "confirmNew" || newSeason) throw err;
      this.confirming = { startsAt, why: (err as ApiError).message };
      this.drawStart(this.value!);
      return;
    }
    this.confirming = null;
    for (const [key, input, start] of [["dominion:date", this.date, ""], ["dominion:time", this.time, NOON]] as const) {
      this.desk.drafts.delete(key);
      input.value = start;
    }
    this.desk.say(newSeason ? "The new season is planned." : "The start is saved.");
    await this.again();
  }
}
