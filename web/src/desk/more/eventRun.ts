import { h, type Child } from "../../admin/dom";
import { fetchRun, fetchSchedule, refusalOf, type BoostId, type CatalogueEvent, type Change, type NumberField, type RunView, type ScheduleView, type WeekendRules } from "../../admin/eventsApi";
import {
  countsInHours,
  defaultNewStart,
  draftChanged,
  draftFromRun,
  draftNew,
  draftToChange,
  fmt,
  HOUR,
  isoDay,
  labelSaysUnit,
  lengthWords,
  REPEAT_WORDS,
  setNumber,
  shown,
  timeOptions,
  valueText,
  withDay,
  withTime,
  type Draft,
} from "../../admin/eventsModel";
import type { Desk } from "../frame";
import { btn, ic, link, quiet, Region } from "../parts";
import { moreHash } from "../route";
import { ChangeBox, rulesChange } from "./eventChange";
import { boostName, liveLines } from "./events";
import { card, field, Page, pairs, segments } from "./page";

/** One run of an event, a new one, or the rules of the weekend boosts. */

interface Reading {
  readonly schedule: ScheduleView;
  /** Null: gone from the schedule, or a new one. */
  readonly run: RunView | null;
  readonly event: CatalogueEvent | null;
}

const boostLine = (schedule: ScheduleView, id: BoostId, percent = schedule.weekend.rules.percent[id]): string => (schedule.weekend.boosts.find((one) => one.id === id)?.line ?? "").replace("{p}", String(percent));
const back = moreHash("events");

/** Date and time of day, Singapore time. */
class StartField {
  readonly element: HTMLElement;
  private readonly day = h("input", { attrs: { type: "date" } });
  private readonly time = h("select", {});

  constructor(
    private at: number,
    private readonly changed: (at: number) => void,
    words = "Starts",
  ) {
    this.element = h("div", { class: "amounts" }, field(words, this.day), field("At, Singapore time", this.time));
    this.day.addEventListener("change", () => this.move(withDay(this.at, this.day.value)));
    this.time.addEventListener("change", () => this.move(withTime(this.at, this.time.value)));
    this.set(at);
  }

  set(at: number): void {
    this.at = at;
    this.day.value = isoDay(at);
    this.time.replaceChildren(...timeOptions(at).map((time) => h("option", { attrs: { value: time } }, time)));
    this.time.value = fmt.time(at);
  }

  private move(at: number | null): void {
    if (at === null) return this.set(this.at);
    this.set(at);
    this.changed(at);
  }
}

/** A number in a field: keeps what is typed, and says when it does not fit. */
export const numberInput = (start: number, min: number, max: number, whole: boolean, changed: (value: number | null) => void): HTMLInputElement => {
  const input = h("input", { attrs: { type: "text", inputmode: whole ? "numeric" : "decimal", autocomplete: "off" } });
  input.value = String(start);
  input.addEventListener("input", () => {
    const value = Number(input.value.trim().replace(",", "."));
    const fits = input.value.trim() !== "" && Number.isFinite(value) && value >= min && value <= max && (!whole || Number.isInteger(value));
    input.toggleAttribute("aria-invalid", !fits);
    changed(fits ? value : null);
  });
  return input;
};

export class EventRunPage extends Page<Reading> {
  private readonly shown = new Region(h("div", {}));
  private readonly formBox = h("div", {});
  private boxes: ChangeBox[] = [];
  /** What the form was made from: made again only when that is another, and nothing was typed. */
  private madeFor = "";
  private touched = false;

  constructor(
    desk: Desk,
    private readonly ref: string,
    title: string | null = null,
  ) {
    super(desk, { id: "events", title: title ?? (ref.startsWith("new:") ? "Plan an event" : "One run"), topics: ["events"], lede: null });
  }

  protected async fetch(): Promise<Reading> {
    if (this.ref.startsWith("new:")) {
      const schedule = await fetchSchedule();
      return { schedule, run: null, event: schedule.catalogue.find((one) => one.event === this.ref.slice(4)) ?? null };
    }
    const [schedule, detail] = await Promise.all([
      fetchSchedule(),
      fetchRun(this.ref).catch((err: unknown) => {
        if (refusalOf(err)?.reason === "notFound") return null;
        throw err;
      }),
    ]);
    return { schedule, run: detail?.run ?? null, event: detail?.event ?? null };
  }

  override leave(): void {
    super.leave();
    for (const box of this.boxes) box.stop();
    this.desk.drafts.delete(`event:${this.ref}`);
  }

  protected parts(): Child[] {
    return [this.shown.element, this.formBox];
  }

  protected draw({ schedule, run, event }: Reading): void {
    const { now } = schedule;
    const heading = this.element.querySelector("h1")!;
    if (event) heading.textContent = run ? (run.kind === "weekend" ? `Weekend of ${fmt.day(run.startsAt, now)}` : run.name) : `Plan ${event.name}`;
    this.shown.show([run, event, fmt.dayY(now)], () => {
      if (!event) return [h("div", { class: "state" }, h("p", {}, "This run is not in the schedule any more."), link(back, "See all events"))];
      return run ? this.facts(run, event, schedule) : [quiet(event.blurb)];
    });
    const from = JSON.stringify([run && [run.startsAt, run.hours, run.repeat, run.numbers, run.edit, run.status, run.cancelled, run.weekend], event?.event]);
    if (from === this.madeFor || (this.touched && this.madeFor)) return;
    this.madeFor = from;
    for (const box of this.boxes) box.stop();
    this.boxes = [];
    this.formBox.replaceChildren(...(event ? this.form(run, event, schedule).filter((part): part is HTMLElement => part instanceof HTMLElement) : []));
  }

  private facts(run: RunView, event: CatalogueEvent, schedule: ScheduleView): Child[] {
    const { now } = schedule;
    const running = run.status === "running" || run.edit === "locked";
    const next = running ? schedule.upcoming.find((one) => one.event === run.event && !one.cancelled && one.ref !== run.ref) : undefined;
    return [
      running
        ? h("div", { class: "gate shut" }, ic("lock", 20), h("div", {}, h("p", {}, h("strong", {}, `It runs now, until ${fmt.when(run.endsAt, now)}. `), `${fmt.left(run.endsAt, now)} left. It cannot be changed or stopped here.`), next && run.kind !== "weekend" ? h("p", {}, link(moreHash("events", next.ref), `Open the next run, ${fmt.day(next.startsAt, now)}`)) : null))
        : run.edit === "cancelOnly"
          ? h("div", { class: "gate unsure" }, ic("warn", 20), h("div", {}, h("p", {}, run.editNote ?? "It starts within the hour. Now it can only be cancelled.")))
          : null,
      running && run.kind !== "weekend" ? card("Who takes part", h("ul", { class: "bits" }, ...liveLines(run).map((words) => h("li", {}, words)))) : null,
      card(
        run.cancelled ? "This run is cancelled" : "As it is now",
        pairs(
          ["Starts", fmt.whenY(run.startsAt)],
          ["Ends", fmt.whenY(run.endsAt)],
          ["Lasts", lengthWords(run.hours, run.kind === "weekend")],
          run.kind === "weekend" ? null : ["Repeats", REPEAT_WORDS[run.repeat]],
          run.weekend ? ["Boost", run.cancelled || run.weekend.how === "skipped" ? "None" : `${boostName(schedule, run.weekend.boost)}: ${run.weekend.line ?? boostLine(schedule, run.weekend.boost, run.weekend.percent)}`] : null,
          run.claimUntil && run.claimUntil > run.endsAt ? ["Prizes can be claimed until", fmt.whenY(run.claimUntil)] : null,
          ...(running ? event.numbers.map((one): [string, string] => [one.label, valueText(one, run.numbers[one.key]).replaceAll(" · ", ", ")]) : []),
        ),
      ),
    ];
  }

  private box(event: CatalogueEvent, key: string, look: "primary" | "danger", earliest?: (at: number) => void): ChangeBox {
    const box = new ChangeBox({
      desk: this.desk,
      key,
      event,
      look,
      schedule: () => this.value!.schedule,
      ...(earliest ? { earliest } : {}),
      saved: () => {
        this.touched = false;
        this.desk.drafts.delete(`event:${this.ref}`);
        this.desk.go(back);
      },
      stale: () => void this.again(),
    });
    this.boxes.push(box);
    return box;
  }

  private touch(changed: boolean): void {
    this.touched = changed;
    if (changed) this.desk.drafts.set(`event:${this.ref}`, "changed");
    else this.desk.drafts.delete(`event:${this.ref}`);
  }

  private form(run: RunView | null, event: CatalogueEvent, schedule: ScheduleView): Child[] {
    if (run && (run.status !== "upcoming" || run.edit === "locked" || run.edit === "ended")) return [];
    if (run?.kind === "weekend") return [this.weekend(run, event, schedule)];
    if (run?.cancelled) {
      const box = this.box(event, "restore", "primary");
      box.set(run.edit === "cancelOnly" ? null : { action: "restore", ref: run.ref }, "Bring it back", "It would start within the hour, so it cannot come back.");
      return [card("Bring it back", quiet("Players never saw it. The other runs are as they were."), box.element)];
    }
    return [run?.edit === "cancelOnly" ? null : this.edit(run, event, schedule), run ? this.cancel(run, event) : null];
  }

  private cancel(run: RunView, event: CatalogueEvent): HTMLElement {
    const box = this.box(event, "cancel", "danger");
    const repeats = run.repeat !== "once" && run.edit !== "cancelOnly";
    const set = (scope: "this" | "later"): void => box.set({ action: "cancel", ref: run.ref, scope }, scope === "later" ? "Cancel this and all later runs" : "Cancel this run");
    set("this");
    const choose = new Region(h("div", {}));
    const draw = (scope: "this" | "later"): void => {
      set(scope);
      choose.show(scope, () => (repeats ? [segments("Which runs", "cancel-scope", [["this", "Only this run"], ["later", "This and all later"]], scope, draw)] : []));
    };
    draw("this");
    return card("Cancel it", choose.element, box.element);
  }

  private edit(run: RunView | null, event: CatalogueEvent, schedule: ScheduleView): HTMLElement {
    const draft: Draft = run ? draftFromRun(run, event) : draftNew(event, defaultNewStart(schedule.now, schedule.limits.minLeadSeconds));
    const wrong = new Map<string, string>();
    const box = this.box(event, "change", "primary", (at) => {
      draft.startsAt = at;
      start.set(at);
      update();
    });
    const ends = new Region(h("p", { class: "quiet" }));
    const wrongs = new Region(h("div", {}));
    const inHours = countsInHours(event);
    const unit = inHours ? 1 : 24;
    const update = (): void => {
      ends.show([draft.startsAt, draft.hours], () => [`Ends ${fmt.whenY(draft.startsAt + draft.hours * HOUR)}, Singapore time`]);
      wrongs.show([...wrong.values()], () => (wrong.size ? [h("ul", { class: "need wrongs" }, ...[...wrong.values()].map((words) => h("li", {}, words)))] : []));
      const changed = draftChanged(draft);
      this.touch(run ? changed || wrong.size > 0 : this.touched);
      box.set(wrong.size || !changed ? null : draftToChange(draft), run ? "Save the changes" : "Plan it", wrong.size ? "" : "Change something first.");
    };
    const edited = (): void => {
      this.touched = true;
      update();
    };
    const start = new StartField(draft.startsAt, (at) => {
      draft.startsAt = at;
      edited();
    });
    const range = (key: string, words: string, set: (value: number) => void) => (value: number | null): void => {
      if (value === null) wrong.set(key, words);
      else {
        wrong.delete(key);
        set(value);
      }
      edited();
    };
    const [least, most] = [event.minHours / unit, event.maxHours / unit];
    const length = numberInput(draft.hours / unit, least, most, false, (value) => {
      const hours = value === null ? null : Math.round(value * unit);
      range("hours", `How long: from ${least} to ${most}.`, (n) => (draft.hours = n))(hours);
    });
    const repeat = new Region(h("div", {}));
    const drawRepeat = (): void => {
      repeat.show([draft.repeat, draft.scope], () => [
        event.allowedRepeats.length > 1
          ? h("fieldset", {}, h("legend", {}, "Repeats"), segments("Repeats", "repeat", event.allowedRepeats.map((one) => [one, REPEAT_WORDS[one]] as const), draft.repeat, (value) => {
              draft.repeat = value;
              drawRepeat();
              edited();
            }))
          : quiet(`Repeats: ${REPEAT_WORDS[draft.repeat].toLowerCase()}.`),
        run && run.repeat !== "once"
          ? draft.repeat === run.repeat
            ? h("fieldset", {}, h("legend", {}, "Change"), segments("Change", "scope", [["this", "Only this run"], ["later", "This and all later"]], draft.scope, (value) => {
                draft.scope = value;
                drawRepeat();
                edited();
              }))
            : quiet("How often it repeats changes this run and all later ones.")
          : null,
      ]);
    };
    drawRepeat();
    const frost = event.kind === "frost" ? "Five steps, about one a day. More days give time to catch up." : null;
    const rule = event.onlyOneAtATime ? "Only one wave event can run at a time." : event.kind === "calendar" ? `At least ${lengthWords(event.minHours)}: it has 14 daily gifts.` : frost;
    const form = h(
      "form",
      { class: "form", attrs: { novalidate: "" } },
      start.element,
      h("div", { class: "amounts" }, field(`Lasts, in ${inHours ? "hours" : "days"}`, length, `From ${least} to ${most}.`)),
      ends.element,
      rule ? quiet(rule) : null,
      repeat.element,
      event.numbers.length ? h("h3", {}, "Numbers") : null,
      ...event.numbers.map((one) => this.number(draft, one, (key) => range(key, `${one.label}: from ${shown(one.min, one)} to ${shown(one.max, one)}.`, () => undefined))),
      event.facts.length ? h("details", { attrs: { "data-key": "facts" } }, h("summary", {}, "Fixed in the game's code"), pairs(...event.facts.map((fact) => [fact.label, fact.text] as const))) : null,
      wrongs.element,
      box.element,
    );
    form.addEventListener("submit", (submit) => submit.preventDefault());
    update();
    return card(run ? "Change it" : "When and how", form);
  }

  private number(draft: Draft, one: NumberField, check: (key: string) => (value: number | null) => void): HTMLElement {
    const now = draft.numbers[one.key];
    const [min, max] = [shown(one.min, one), shown(one.max, one)];
    const make = (value: number, part: number | null): HTMLInputElement =>
      numberInput(shown(value, one), min, max, (one.scale || 1) === 1, (typed) => {
        if (typed !== null) setNumber(draft, one, typed, part);
        check(`${one.key}.${part ?? ""}`)(typed);
      });
    const unit = labelSaysUnit(one) ? "" : `, ${one.unit}`;
    const hint = [`From ${min} to ${max}.`, one.hint, one.notFinal ? "You have not approved this number yet; the game uses it until you change it." : null].filter(Boolean).join(" ");
    if (Array.isArray(now) || one.parts) {
      const list = Array.isArray(now) ? now : [];
      return h("fieldset", {}, h("legend", {}, `${one.label}${unit}`), h("div", { class: "amounts small" }, ...(one.parts ?? list.map((_, i) => `Part ${i + 1}`)).map((part, i) => field(part, make(list[i] ?? 0, i)))), h("small", {}, hint));
    }
    return h("div", { class: "amounts" }, field(`${one.label}${unit}`, make(typeof now === "number" ? now : 0, null), hint));
  }

  /** One weekend: its own boost, another one, or none. */
  private weekend(run: RunView, event: CatalogueEvent, schedule: ScheduleView): HTMLElement {
    type Pick = "rotation" | "skip" | BoostId;
    const own = run.weekend?.rotationBoost ?? run.weekend?.boost ?? "builders";
    const was: Pick = run.cancelled || run.weekend?.how === "skipped" ? "skip" : run.weekend?.how === "swapped" ? run.weekend.boost : "rotation";
    const late = run.edit === "cancelOnly";
    const box = this.box(event, "weekend", "primary");
    const change = (pick: Pick): Change | null => (pick === was ? null : late ? (pick === "skip" ? { action: "cancel", ref: run.ref, scope: "this" } : null) : { action: "weekend", ref: run.ref, boost: pick });
    const choices: [Pick, string, string][] = [
      ["rotation", `Its own turn: ${boostName(schedule, own)}`, boostLine(schedule, own)],
      ...schedule.weekend.boosts.filter((one) => one.id !== own).map((one): [Pick, string, string] => [one.id, `${one.name} instead`, boostLine(schedule, one.id)]),
      ["skip", "No boost", "Nothing runs that weekend."],
    ];
    const set = (pick: Pick): void => box.set(change(pick), "Change this weekend", late ? "It starts within the hour: only “No boost” can be picked now." : "Pick another one to change it.");
    set(was);
    return card(
      "What runs this weekend",
      h(
        "fieldset",
        { class: "opts" },
        h("legend", { class: "sr" }, "What runs this weekend"),
        ...choices.map(([id, label, means]) => {
          const radio = h("input", { attrs: { type: "radio", name: "weekend", value: id, ...(late && id !== "skip" && id !== was ? { disabled: "" } : {}) } });
          radio.checked = id === was;
          radio.addEventListener("change", () => {
            this.touch(id !== was);
            set(id);
          });
          return h("label", {}, radio, h("span", {}, h("strong", {}, label), h("small", {}, means)));
        }),
      ),
      quiet("Only this weekend changes. The next one keeps its turn."),
      box.element,
      h("p", {}, link(moreHash("events", "rules"), "Change the rules for every weekend")),
    );
  }
}

type Rules = WeekendRules & { startsAt: number };

export class WeekendRulesPage extends Page<ScheduleView> {
  private box: ChangeBox | null = null;

  constructor(desk: Desk) {
    super(desk, { id: "events", title: "Weekend rules", topics: ["events"], lede: "What happens every weekend. One that already runs keeps its rules, and weekends you swapped or skipped stay so." });
  }

  protected fetch(): Promise<ScheduleView> {
    return fetchSchedule();
  }

  override leave(): void {
    super.leave();
    this.box?.stop();
    this.desk.drafts.delete("event:rules");
  }

  protected draw(): void {
    // The form keeps what was typed; the version it is saved against is always the newest.
  }

  protected parts(): Child[] {
    const { weekend, catalogue } = this.value!;
    const { limits, boosts } = weekend;
    const now: Rules = { ...weekend.rules, startsAt: weekend.appliesFrom };
    const next: Rules = { ...now, rotation: [...now.rotation], percent: { ...now.percent } };
    const wrong = new Map<string, string>();
    const start = new StartField(next.startsAt, (at) => ((next.startsAt = at), update()), "First weekend with these rules");
    const box = new ChangeBox({
      desk: this.desk,
      key: "rules",
      event: catalogue.find((one) => one.kind === "weekend"),
      schedule: () => this.value!,
      earliest: (at) => {
        next.startsAt = at;
        start.set(at);
        update();
      },
      saved: () => {
        this.desk.drafts.delete("event:rules");
        this.desk.go(back);
      },
      stale: () => void this.again(),
    });
    this.box = box;
    const wrongs = new Region(h("div", {}));
    const order = new Region(h("ol", { class: "rows numbered" }));
    const update = (): void => {
      const name = (id: BoostId): string => boostName(this.value!, id);
      order.show(next.rotation, () =>
        next.rotation.map((id, i) =>
          h(
            "li",
            {},
            h("strong", {}, `${i + 1}. ${name(id)}`),
            btn("Earlier", () => {
              [next.rotation[i - 1], next.rotation[i]] = [next.rotation[i]!, next.rotation[i - 1]!];
              update();
            }, { look: "small", off: i === 0, key: `up-${i}`, attrs: { "aria-label": `${name(id)} earlier` } }),
          ),
        ),
      );
      wrongs.show([...wrong.values()], () => (wrong.size ? [h("ul", { class: "need wrongs" }, ...[...wrong.values()].map((words) => h("li", {}, words)))] : []));
      const change = wrong.size ? null : rulesChange(now, next);
      if (change || wrong.size) this.desk.drafts.set("event:rules", "changed");
      else this.desk.drafts.delete("event:rules");
      box.set(change, "Save the rules", wrong.size ? "" : "Change something first.");
    };
    const amount = (label: string, value: number, min: number, max: number, set: (value: number) => void): HTMLElement =>
      field(
        label,
        numberInput(value, min, max, true, (typed) => {
          if (typed === null) wrong.set(label, `${label}: a whole number from ${min} to ${max}.`);
          else {
            wrong.delete(label);
            set(typed);
          }
          update();
        }),
        `From ${min} to ${max}.`,
      );
    update();
    const form = h(
      "form",
      { class: "form", attrs: { novalidate: "" } },
      h("h3", {}, "They take turns in this order"),
      order.element,
      h("h3", {}, "How strong each is, in %"),
      h("div", { class: "amounts" }, ...boosts.map((one) => amount(one.name, next.percent[one.id], limits.minPercent, limits.maxPercent, (value) => (next.percent[one.id] = value)))),
      h("h3", {}, "When"),
      h(
        "div",
        { class: "amounts" },
        amount("Lasts, in hours", next.hours, limits.minHours, limits.maxHours, (value) => (next.hours = value)),
        amount("Pop-up before it, in hours", next.announceHours, 0, limits.maxAnnounceHours, (value) => (next.announceHours = value)),
        amount("Glimmers for checking in", next.checkinGlimmers, 0, limits.maxCheckinGlimmers, (value) => (next.checkinGlimmers = value)),
      ),
      start.element,
      quiet("Its day and time become those of every later weekend."),
      wrongs.element,
      box.element,
    );
    form.addEventListener("submit", (event) => event.preventDefault());
    return [h("section", { class: "step card" }, form)];
  }
}
