import { h, type Child } from "../../admin/dom";
import { plural } from "../../admin/format";
import { fetchSchedule, type NotScheduled, type RunView, type ScheduleView } from "../../admin/eventsApi";
import { bigNumber, DAY, fmt, groupUpcoming, lengthWords, peakAtOnce, players, REPEAT_WORDS } from "../../admin/eventsModel";
import type { Desk } from "../frame";
import { errorBox, ic, link, quiet, Region } from "../parts";
import { moreHash } from "../route";
import { OwnRuns } from "./ownRuns";
import { card, fold, goToSetting, Page } from "./page";

/** Everything the game runs by date: what is on now, what comes, what is not planned, and the weekend boosts. */

/** The next weeks are open; the weekends after them are folded away sooner than the events the owner planned. */
const NEAR_DAYS = 84;
const NEAR_WEEKEND_DAYS = 14;
const isNear = (run: RunView, now: number): boolean => run.startsAt < now + (run.kind === "weekend" ? NEAR_WEEKEND_DAYS : NEAR_DAYS) * DAY;

export const boostName = (schedule: ScheduleView, id: string | null | undefined): string => schedule.weekend.boosts.find((one) => one.id === id)?.name ?? String(id ?? "");

/** Who takes part, one line each. */
export const liveLines = (run: RunView): string[] => {
  const { live } = run;
  if (!live || live.playersToday === null) return ["It runs by itself for every player, so nobody is counted."];
  const { madness: m } = live;
  return [
    `${players(live.playersToday)} ${live.playersToday === 1 ? "player" : "players"} took part today`,
    ...(m ? [`${players(m.reached)} ${m.reached === 1 ? "player" : "players"} reached their goal of ${bigNumber(m.goal)}`, `${players(m.players)} have points, the best ${bigNumber(m.best)}`] : []),
  ];
};

const notes = (run: RunView, schedule: ScheduleView, all: readonly RunView[]): string[] => {
  const { weekend } = run;
  const out: string[] = [];
  if (weekend) {
    if (weekend.how === "swapped") out.push(`Swapped, was ${boostName(schedule, weekend.rotationBoost)}`);
    if (weekend.how === "skipped") out.push(`Skipped, was ${boostName(schedule, weekend.rotationBoost)}`);
    if (weekend.how === "byHand") out.push("Set by hand");
  } else {
    if (run.cancelled) out.push("Cancelled");
    if (run.repeat !== "once") out.push(REPEAT_WORDS[run.repeat]);
    if (run.changedAlone) out.push("Changed for this run only");
  }
  if (run.edit === "cancelOnly") out.push("Starts within the hour");
  const peak = run.cancelled ? 0 : peakAtOnce(run, all);
  if (peak >= 3) out.push(`Up to ${peak} events at once`);
  return out;
};

export class EventsPage extends Page<ScheduleView> {
  private readonly region = new Region(h("div", {}));
  private readonly own = new OwnRuns();
  private timer = 0;

  constructor(
    desk: Desk,
    private at: string | null,
  ) {
    super(desk, { id: "events", topics: ["events", "settings"], onReturn: true, lede: "Open one to change it, before it starts. While it runs it is locked. All times are Singapore time." });
  }

  protected fetch(): Promise<ScheduleView> {
    return fetchSchedule();
  }

  override leave(): void {
    super.leave();
    window.clearTimeout(this.timer);
  }

  protected parts(): Child[] {
    return [this.region.element];
  }

  protected draw(schedule: ScheduleView): void {
    const { running, upcoming, ended, notScheduled, now, source } = schedule;
    const near = upcoming.filter((run) => isNear(run, now));
    const later = upcoming.filter((run) => !isNear(run, now));
    const all = [...running, ...upcoming];
    const row = (run: RunView): HTMLElement => this.row(run, schedule, all);
    this.region.show([running, upcoming, ended, notScheduled, schedule.weekend, source, fmt.dayY(now)], () => [
      source === "fallback" ? errorBox("The schedule could not be read from the database, so the game uses the dates built into it. Nothing can be changed until it is back.", () => void this.again()) : null,
      card(
        "Running now",
        running.length
          ? h(
              "ul",
              { class: "wait" },
              ...running.map((run) =>
                h("li", {}, link(moreHash("events", run.ref), h("span", {}, h("strong", {}, run.name), h("ul", { class: "bits" }, h("li", {}, `Ends ${fmt.when(run.endsAt, now)}, ${fmt.left(run.endsAt, now)} left`), ...liveLines(run).map((words) => h("li", {}, words)))), h("span", { class: "end" }, h("span", { class: "mark" }, ic("lock", 14), "Locked")), ic("chev"))),
              ),
            )
          : quiet("Nothing."),
      ),
      h(
        "section",
        { class: "step card" },
        h("h2", {}, "Coming up"),
        ...(near.length ? groupUpcoming(near, now).flatMap(([label, runs]) => [h("h3", {}, label), h("ul", { class: "wait" }, ...runs.map(row))]) : [quiet("Nothing is planned for the next weeks.")]),
        later.length ? h("details", { attrs: { "data-key": "later" } }, h("summary", {}, `${plural(later.length, "later run")}`), h("ul", { class: "wait" }, ...later.map(row))) : null,
      ),
      this.own.element,
      this.weekend(schedule),
      notScheduled.length ? card("Not planned", h("ul", { class: "rows" }, ...notScheduled.map((one) => this.free(one, source === "fallback")))) : null,
      fold(
        "Plan another run",
        "another",
        quiet("For an event that has one planned already."),
        h("ul", { class: "wait" }, ...schedule.catalogue.filter((one) => !notScheduled.some((free) => free.event === one.event) && (one.kind !== "weekend" || !schedule.weekend.on)).map((one) => h("li", {}, link(moreHash("events", `new:${one.event}`), h("span", {}, h("strong", {}, one.name), h("small", {}, one.blurb)), ic("chev"))))),
      ),
      ended.length ? fold("Over", "ended", h("ul", { class: "rows" }, ...ended.map((run) => h("li", {}, h("span", {}, h("strong", {}, run.name), h("small", {}, `${fmt.day(run.startsAt, now)} to ${fmt.day(run.endsAt, now)}`)))))) : null,
    ]);
    void this.own.read();
    goToSetting(this.body, this.at);
    this.at = null;
    // A start or an end by the clock writes nothing: read again then.
    window.clearTimeout(this.timer);
    const next = Math.min(...running.map((run) => run.endsAt), ...upcoming.map((run) => run.startsAt)) - now;
    if (Number.isFinite(next)) this.timer = window.setTimeout(() => void this.again(), Math.min(Math.max(next, 1) * 1_000 + 2_000, 86_400_000));
  }

  private row(run: RunView, schedule: ScheduleView, all: readonly RunView[]): HTMLElement {
    const skipped = run.kind === "weekend" && (run.cancelled || run.weekend?.how === "skipped");
    const sameDay = fmt.dayY(run.startsAt) === fmt.dayY(run.endsAt - 1);
    const extra = notes(run, schedule, all);
    return h(
      "li",
      { class: run.cancelled || skipped ? "is-off" : "" },
      link(
        moreHash("events", run.ref),
        h("span", {}, h("strong", {}, skipped ? "No weekend boost" : run.name), h("small", {}, [run.kindLabel, ...extra].join(". "))),
        h("span", { class: "end" }, h("span", {}, `${fmt.dayShort(run.startsAt)}, ${fmt.time(run.startsAt)}`), h("small", {}, `to ${sameDay ? "" : `${fmt.dayShort(run.endsAt)}, `}${fmt.time(run.endsAt)}`)),
        ic("chev"),
      ),
    );
  }

  private weekend(schedule: ScheduleView): HTMLElement {
    const { on, rules } = schedule.weekend;
    return h(
      "section",
      { class: "step card", attrs: { "data-at": "weekend" } },
      h("h2", {}, "Weekend boosts", on ? null : h("span", { class: "badge" }, "Off")),
      ...(on
        ? [
            h("p", {}, `Every ${rules.startDay} from ${rules.startTime}, one boost for ${lengthWords(rules.hours, true)}. They take turns:`),
            h("ol", { class: "bits numbered" }, ...rules.rotation.map((id) => h("li", {}, `${boostName(schedule, id)}, ${rules.percent[id]}%`))),
            quiet(`A pop-up shows ${rules.announceHours} hours before. Checking in gives ${rules.checkinGlimmers} Glimmers a day.`),
            h("p", { class: "row" }, h("a", { class: "btn", attrs: { href: moreHash("events", "rules") } }, "Change the rules")),
            quiet("To swap or skip one weekend, open it under Coming up."),
          ]
        : [quiet("No boost runs on any weekend."), h("p", { class: "row" }, h("a", { class: "btn", attrs: { href: moreHash("events", "new:weekend") } }, "Turn weekend boosts on"))]),
    );
  }

  private free(one: NotScheduled, off: boolean): HTMLElement {
    return h("li", {}, h("span", {}, h("strong", {}, one.name), h("small", {}, `${one.kindLabel}, mostly ${lengthWords(one.usualHours)}`)), off ? null : h("a", { class: "btn small", attrs: { href: moreHash("events", `new:${one.event}`), "aria-label": `Plan ${one.name}` } }, "Plan"));
  }
}
