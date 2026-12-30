import { maxTrainingLevel, housingSpace } from "@/game/monsters/monsterCatalogue";
import { monsterPortrait, showPortrait } from "@/game/portraits";
import { Panel } from "@/ui/Panel";
import { button, copyButton, el, option } from "./dom";
import { logText, openRun, runWords } from "./floorLog";
import { troubleText, type PitTest } from "./PitTest";
import { ARMY_KINDS, compoundRoom, HALLS, MONSTER_IDS, MOST_COMPOUNDS, TOP_COMPOUND_LEVEL } from "./players";
import {
  armyOf,
  clearArmy,
  costOf,
  fillArmy,
  fillRest,
  levelsOf,
  monsterName,
  mostOf,
  pickHall,
  refusalOf,
  roomOf,
  roomUsed,
  setCompoundCount,
  setCompoundLevel,
  setCount,
  setMonster,
  timeWords,
  typeRoom,
  type Setup,
} from "./setup";

interface MonsterRow {
  readonly root: HTMLElement;
  readonly on: HTMLInputElement;
  readonly level: HTMLSelectElement;
  readonly space: HTMLElement;
  readonly less: HTMLButtonElement;
  readonly count: HTMLInputElement;
  readonly more: HTMLButtonElement;
  readonly fill: HTMLButtonElement;
}

/** A plate with its small heading. */
const plate = (heading: string, className: string): HTMLElement => {
  const node = el("section", `kit-plate pit-test-plate ${className}`);
  node.append(el("h2", "pit-test-plate__name", heading));
  return node;
};

const labelled = (text: string, control: HTMLElement): HTMLLabelElement => {
  const label = el("label", "pit-test-field");
  control.setAttribute("aria-label", text);
  label.append(el("span", "pit-test-field__name", text), control);
  return label;
};

const numberBox = (label: string, most: number): HTMLInputElement => {
  const box = el("input", "field__input pit-test-number");
  box.type = "number";
  box.inputMode = "numeric";
  box.min = "0";
  box.max = String(most);
  box.setAttribute("aria-label", label);
  box.addEventListener("focus", () => box.select());
  return box;
};

/**
 * The Pit test page's first screen: the floor, the player pretended to be,
 * the army, and what the floors went through so far. Its title, the room line
 * and Fight stay; what is between them scrolls. Built once and brought up to
 * date after each change, so a box being typed in keeps its cursor.
 */
export class SetupScreen {
  private readonly panel: Panel;
  private readonly floor = el("select", "field__input");
  private readonly previous = button("◀", "pit-test-key", () => this.step(-1), "Previous floor");
  private readonly next = button("▶", "pit-test-key", () => this.step(1), "Next floor");
  private readonly standing = el("p", "pit-test-standing");
  private readonly reset = button("Reset floor", "", () => {
    this.test.reset(this.setup.floor);
    this.refresh();
  });
  private readonly hall = el("select", "field__input");
  private readonly compoundCount = el("select", "field__input");
  private readonly compoundLevels = el("div", "pit-test-levels");
  private readonly room = numberBox("Total room", 100_000);
  private readonly roomRule = el("p", "pit-test-note");
  private readonly kinds: HTMLButtonElement[];
  private readonly rows = new Map<string, MonsterRow>();
  private readonly log = el("ol", "pit-test-log");
  private readonly logPlate: HTMLElement;
  private readonly meter = el("div", "pit-test-meter");
  private readonly meterFill = el("span", "pit-test-meter__fill");
  private readonly meterWords = el("span", "pit-test-meter__words");
  private readonly cost = el("span", "pit-test-foot__cost");
  private readonly trouble = el("p", "pit-test-trouble");
  private readonly fight = button("Fight", "btn--primary pit-test-foot__fight", () => void this.attack());
  private busy = false;
  private gone = false;

  constructor(
    host: HTMLElement,
    private readonly test: PitTest,
  ) {
    this.panel = new Panel({ title: "Pit test", closable: false, className: "kit win-inferno pit-test" });
    this.kinds = ARMY_KINDS.map(({ kind, label, title }) =>
      button(label, "", () => this.change(fillArmy(this.setup, kind)), title),
    );
    this.logPlate = this.buildLog();
    const side = el("div", "pit-test__side");
    side.append(this.buildFloor(), this.buildPlayer(), this.logPlate);
    const columns = el("div", "pit-test__columns");
    columns.append(side, this.buildArmy());
    this.panel.body.append(columns);
    this.panel.element.append(this.buildFoot());
    host.append(this.panel.element);
    this.refresh();
    void this.loadFloors();
  }

  destroy(): void {
    this.gone = true;
    this.panel.close();
  }

  private get setup(): Setup {
    return this.test.setup;
  }

  private change(setup: Setup): void {
    this.test.change(setup);
    this.refresh();
  }

  private step(step: 1 | -1): void {
    const floor = this.test.floorBeside(step);
    if (floor !== null) this.change({ ...this.setup, floor });
  }

  private async loadFloors(): Promise<void> {
    try {
      const { floors } = await this.test.load();
      if (this.gone) return;
      this.trouble.textContent = "";
      this.floor.replaceChildren(...floors.map((one) => option(one.floor, `${one.floor}: ${one.label.replace(/^Floor \d+ - /, "")}`)));
      this.refresh();
    } catch (caught) {
      if (!this.gone) this.trouble.textContent = troubleText(caught);
    }
  }

  private async attack(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.trouble.textContent = "";
    this.refresh();
    try {
      await this.test.attack();
    } catch (caught) {
      this.trouble.textContent = troubleText(caught);
    }
    this.busy = false;
    if (!this.gone) this.refresh();
  }

  /* ── Building it ────────────────────────────────────────────────────── */

  private buildFloor(): HTMLElement {
    const node = plate("Floor", "pit-test-floor");
    this.floor.setAttribute("aria-label", "Floor");
    this.floor.addEventListener("change", () => this.change({ ...this.setup, floor: Number(this.floor.value) }));
    const pick = el("div", "pit-test-floor__pick");
    pick.append(this.previous, this.floor, this.next);
    const state = el("div", "pit-test-floor__state");
    state.append(this.standing, this.reset);
    node.append(pick, state);
    return node;
  }

  private buildPlayer(): HTMLElement {
    const node = plate("Player", "pit-test-player");
    this.hall.append(...HALLS.map((hall) => option(hall, String(hall))));
    this.hall.addEventListener("change", () => this.change(pickHall(this.setup, Number(this.hall.value))));
    this.compoundCount.append(...Array.from({ length: MOST_COMPOUNDS }, (_, at) => option(at + 1, String(at + 1))));
    this.compoundCount.addEventListener("change", () =>
      this.change(setCompoundCount(this.setup, Number(this.compoundCount.value))),
    );
    this.room.addEventListener("change", () =>
      this.change(typeRoom(this.setup, Number(this.room.value) > 0 ? Number(this.room.value) : null)),
    );
    const fields = el("div", "pit-test-fields");
    fields.append(
      labelled("Under Hall", this.hall),
      labelled("Compounds", this.compoundCount),
      labelled("Total room", this.room),
    );
    node.append(fields, el("span", "pit-test-field__name", "Compound levels"), this.compoundLevels, this.roomRule);
    return node;
  }

  private buildArmy(): HTMLElement {
    const node = plate("Army", "pit-test-army");
    const quick = el("div", "pit-test-army__quick");
    quick.append(...this.kinds, button("Clear", "", () => this.change(clearArmy(this.setup))));
    const list = el("ul", "pit-test-army__list");
    for (const id of MONSTER_IDS) {
      const row = this.buildRow(id);
      this.rows.set(id, row);
      list.append(row.root);
    }
    node.append(quick, list);
    return node;
  }

  private buildRow(id: string): MonsterRow {
    const name = monsterName(id);
    const root = el("li", "pit-test-row");
    const picture = el("img", "pit-test-row__picture");
    picture.alt = "";
    showPortrait(picture, monsterPortrait(id, "icon"));

    const on = el("input", "pit-test-row__on");
    on.type = "checkbox";
    on.addEventListener("change", () => this.change(setMonster(this.setup, id, { on: on.checked })));
    const who = el("label", "pit-test-row__who");
    who.title = "Unlocked or not";
    const space = el("span", "pit-test-row__space");
    const words = el("span", "pit-test-row__words");
    words.append(el("span", "pit-test-row__name", name), space);
    who.append(on, picture, words);

    const level = el("select", "field__input pit-test-row__level");
    level.setAttribute("aria-label", `${name} level`);
    level.append(...Array.from({ length: maxTrainingLevel(id) }, (_, at) => option(at + 1, `Lv ${at + 1}`)));
    level.addEventListener("change", () => this.change(setMonster(this.setup, id, { level: Number(level.value) })));

    const count = numberBox(`How many ${name}`, 9999);
    count.addEventListener("change", () => this.change(setCount(this.setup, id, Number(count.value))));
    const by = (step: number): void => this.change(setCount(this.setup, id, (this.setup.army[id] ?? 0) + step));
    const less = button("−", "pit-test-key", () => by(-1), `One ${name} less`);
    const more = button("+", "pit-test-key", () => by(1), `One ${name} more`);
    const fill = button("Fill", "pit-test-row__fill", () => this.change(fillRest(this.setup, id)), `Fill the rest with ${name}`);
    const amount = el("div", "pit-test-row__amount");
    amount.append(less, count, more, fill);
    root.append(who, level, amount);
    return { root, on, level, space, less, count, more, fill };
  }

  private buildLog(): HTMLElement {
    const node = plate("This session", "pit-test-session");
    const actions = el("div", "pit-test-session__actions");
    actions.append(
      copyButton(() => logText(this.test.log)),
      button("Clear log", "", () => {
        this.test.forget();
        this.refresh();
      }, "Forget every attack; all floors are fresh again"),
    );
    node.append(this.log, actions);
    return node;
  }

  private buildFoot(): HTMLElement {
    const foot = el("div", "pit-test-foot kit-foot");
    this.meter.append(this.meterFill, this.meterWords);
    const words = el("div", "pit-test-foot__words");
    words.append(this.meter, this.cost, this.trouble);
    this.trouble.setAttribute("role", "alert");
    foot.append(words, this.fight);
    return foot;
  }

  /* ── Bringing it up to date ─────────────────────────────────────────── */

  private refresh(): void {
    const { setup, test } = this;
    this.floor.value = String(setup.floor);
    this.previous.disabled = test.floorBeside(-1) === null;
    this.next.disabled = test.floorBeside(1) === null;
    const run = openRun(test.log, setup.floor);
    this.standing.textContent = run ? runWords(run) : "Fresh floor";
    this.reset.hidden = run === undefined;

    this.hall.value = String(setup.hall);
    this.compoundCount.value = String(setup.compounds.length);
    this.refreshCompounds();
    const room = roomOf(setup);
    this.room.value = String(room);
    const held = compoundRoom(setup.compounds);
    this.roomRule.textContent =
      setup.typedRoom === null
        ? `The Compounds hold ${held.toLocaleString("en-US")}.`
        : `Typed by hand. The Compounds hold ${held.toLocaleString("en-US")}.`;

    ARMY_KINDS.forEach(({ kind }, at) => this.kinds[at]!.setAttribute("aria-pressed", String(setup.kind === kind)));
    for (const [id, row] of this.rows) this.refreshRow(id, row);
    this.refreshLog();
    this.refreshFoot(room);
  }

  private refreshCompounds(): void {
    const { compounds } = this.setup;
    while (this.compoundLevels.childElementCount > compounds.length) this.compoundLevels.lastElementChild!.remove();
    while (this.compoundLevels.childElementCount < compounds.length) {
      const at = this.compoundLevels.childElementCount;
      const pick = el("select", "field__input");
      pick.setAttribute("aria-label", `Compound ${at + 1} level`);
      pick.append(...Array.from({ length: TOP_COMPOUND_LEVEL }, (_, l) => option(l + 1, `Lv ${l + 1}`)));
      pick.addEventListener("change", () => this.change(setCompoundLevel(this.setup, at, Number(pick.value))));
      this.compoundLevels.append(pick);
    }
    compounds.forEach((level, at) => {
      (this.compoundLevels.children[at] as HTMLSelectElement).value = String(level);
    });
  }

  private refreshRow(id: string, row: MonsterRow): void {
    const { setup } = this;
    const { on, level } = setup.monsters[id] ?? { on: false, level: 1 };
    const count = setup.army[id] ?? 0;
    const most = on ? mostOf(setup, id) : 0;
    row.root.classList.toggle("pit-test-row--off", !on);
    row.on.checked = on;
    row.level.value = String(level);
    row.level.disabled = !on;
    row.space.textContent = `${housingSpace(id, level) ?? 0} room each`;
    row.count.value = String(count);
    row.count.disabled = !on;
    row.less.disabled = count === 0;
    row.more.disabled = count >= most;
    row.fill.disabled = count >= most;
  }

  private refreshLog(): void {
    const { log } = this.test;
    this.logPlate.hidden = log.length === 0;
    // The newest first: it is what was just fought.
    this.log.replaceChildren(
      ...[...log].reverse().map((run) => {
        const row = el("li", "pit-test-log__run", `Floor ${run.floor}: ${runWords(run)}`);
        const steps = run.attacks.map((attack) => `${attack.after}%`).join(" → ");
        row.append(el("span", "pit-test-log__steps", steps));
        return row;
      }),
    );
  }

  private refreshFoot(room: number): void {
    const { setup } = this;
    const used = roomUsed(setup);
    const left = room - used;
    this.meterFill.style.width = `${Math.min(100, (100 * used) / room)}%`;
    this.meter.classList.toggle("pit-test-meter--over", left < 0);
    const words = `Room ${used.toLocaleString("en-US")} / ${room.toLocaleString("en-US")}`;
    this.meterWords.textContent = left < 0 ? `${words}, ${-left} too much` : `${words}, ${left} left`;
    const cost = costOf(armyOf(setup), levelsOf(setup));
    this.cost.textContent = `${cost.magma.toLocaleString("en-US")} Magma, ${timeWords(cost.seconds)} hatching`;
    const refusal = refusalOf(setup);
    this.fight.disabled = this.busy || refusal !== null || this.test.floors === null;
    this.fight.title = refusal ?? "";
  }
}
