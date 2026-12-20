import { tutTarget, TutTarget } from "@/game/guide/targets";
import type { BaseLoadResponse } from "@/api/types";
import { KRALLEN_TYPE } from "@/game/attack/AttackSession";
import {
  TEST_ROSTER,
  allLevel1,
  allMax,
  armySize,
  capOf,
  championLevels,
  championPowerLevels,
  clampArmy,
  clampLevel,
  emptyArmy,
  hasCrystalUnlocks,
  isUnlocked,
  maxOf,
  myArmy,
  maxUnlocksAt,
  myLevels,
  powerOfUnlocks,
  spaceOf,
  unlocksOf,
  withChampion,
  withoutChampion,
  type BaiterRun,
  type TestArmy,
  type TestChampion,
} from "@/game/baiter/baiterSession";
import { arenaRequested, type ArenaSetup } from "@/game/baiter/arena";
import { recentTests, replayOf, type RecordedTest } from "@/game/baiter/testHistory";
import { CHAMPION_STANCES, isChampionStance } from "@/game/combat/rules";
import { ABILITY_LEVELS, abilitiesInFight } from "@/game/events/crystals";
import { maxTrainingLevel, monsterEntry } from "@/game/monsters/monsterCatalogue";
import { CHAMPION_CATALOGUE } from "@/game/yard/championCatalogue";
import { STANCE_TEXT, championName, monsterName } from "@/ui/attack/ArmyPanel";
import { formatAmount } from "@/ui/format";
import { monsterPicture } from "@/ui/monsters/LockerTab";
import { Popup } from "@/ui/Popup";
import { gameIcon } from "@/ui/gameIcon";
import type { BaiterView } from "@/game/yard/yardIntent";
import { BaiterFriends, leftText, type BaiterFriendsOptions, type FriendsView } from "./BaiterFriends";
import { QuantityStepper } from "@/ui/QuantityStepper";
import { ArenaView } from "./ArenaView";
import "@/ui/styles/baiter.css";
import "@/ui/styles/baiterFriends.css";

/**
 * The Wild Monster Baiter's test setup (issues #126 and #22,
 * `docs/design/baiter-simulator.md` §5.1 and §6 steps 1-5): Flash's baiter
 * popup (`client/scripts/MONSTERBAITERPOPUP.as`) as a defence simulator.
 *
 * A large window in the middle of the screen with the yard dimmed behind it
 * (the owner's pick, #308): at the top the army size against the Baiter
 * level's cap and the shortcuts (My army, My levels, All level 1, All max);
 * then a grid of cards, one per test monster (the 18 surface monsters,
 * unlocked ones first, locked ones tagged), each with its own level picker
 * and a stepper whose Fill takes as many as still fit; then the champions
 * (one ordinary champion at any level, number of crystal unlocks (0 to 3,
 * with the abilities they bring named under it, owner 30 Nov 2026) and Mode,
 * plus Krallen at any level and her own power level: she has no Mode, owner
 * 25 Nov 2026, and no crystal abilities), Clear and
 * **Start test**. Start hands the test to the Baiter scene;
 * nothing here talks to the server, and a test is free. On a phone the
 * window is a full-screen sheet and the grid scrolls.
 *
 * The army is kept for the session, as Flash kept its queue
 * (`MONSTERBAITER.Export`), so a second test starts from the first one's.
 *
 * Beside the army, a **Recent tests** tab (#22, WP5, §5.3): the last five
 * finished tests, newest first, each with its result line, **Watch** (its
 * replay) and **Report**. They are gone on a page reload (owner answer Q3).
 */

export interface BaiterPanelOptions {
  /** The Baiter's level: the army's cap. */
  readonly level: number;
  /** The own yard as it stands now, read when Start test is pressed. */
  readonly save: () => BaseLoadResponse;
  /** Why no test can start now (the Baiter is damaged or busy), or null. */
  readonly blocked: string | null;
  readonly onRun: (run: BaiterRun) => void;
  /** Plays a finished test back; without it the list offers no Watch. */
  readonly onWatch?: (run: BaiterRun) => void;
  /** Reopens a finished test's report; without it the list offers no Report. */
  readonly onReport?: (test: RecordedTest) => void;
  /** The finished tests to list, newest first; the kept ones by default. */
  readonly recent?: readonly RecordedTest[];
  /** The window was closed by the player: its close button or Escape. */
  readonly onClose?: () => void;
  /**
   * The friend tabs (beta 9 #4, design A): Invite, Invited me and Results
   * beside the Army. Without it the window keeps its own Recent tests tab.
   */
  readonly friends?: Omit<BaiterFriendsOptions, "ownTests" | "onCounts">;
  /** The tab to open on, with the friend tabs. */
  readonly view?: BaiterView;
  /**
   * A friend's yard to test instead of the player's own (beta 9 #4): the
   * army is capped by THEIR Baiter, and Start asks the server for their yard.
   */
  readonly host?: BaiterHost;
  /**
   * LOCAL TEST GAME ONLY: the Champion Arena tab (owner, 30 Nov 2026,
   * `ArenaView.ts`); by default the address's `?arena=1`. A production
   * build never shows it, and a friend's test never does.
   */
  readonly arena?: boolean;
}

/** Whose yard a friend's test army is for. */
export interface BaiterHost {
  readonly inviter: number;
  readonly name: string;
  /** Their Baiter's cap, in housing space. */
  readonly cap: number;
  /** Unix seconds the invite ends. */
  readonly expiresAt: number;
  /** Starts the test with `army`; the words to show when it could not, or null. */
  readonly start: (army: TestArmy) => Promise<string | null>;
  readonly now?: () => number;
}

/** The last panel's army, for the next one this session. */
let remembered: TestArmy | null = null;

/** For tests: forget what earlier panels were set to. */
export const resetBaiterMemory = (): void => {
  remembered = null;
};

/**
 * The ordinary champions, in the cage's order: every one but Krallen. The
 * player's own Krampus (G7) is one of them since patch 12.4, his crystal
 * unlocks capped by level as the others' (owner, 20 Dec 2026); the raid's
 * Krampus (G6) is not in the cage's catalogue, so never offered.
 */
const ORDINARY_CHAMPIONS: readonly number[] = CHAMPION_CATALOGUE.filter((entry) => entry.t !== KRALLEN_TYPE).map(
  (entry) => entry.t,
);

/** The Mode a champion fights in when none was picked. */
const DEFAULT_STANCE = "hybrid";

/** The crystal unlocks picker's hover text. */
const UNLOCKS_TITLE =
  "How many of the champion's three crystal abilities are unlocked. A crystal unlocks ability 1, 2 and 3 " +
  `at level ${ABILITY_LEVELS[0]}, ${ABILITY_LEVELS[1]} and ${ABILITY_LEVELS[2]}.`;

/** One champion slot's controls: the ordinary one or Krallen's. */
interface ChampionSlot {
  readonly krallen: boolean;
  /** The ordinary slot's type picker, or Krallen's on/off box. */
  readonly pick: HTMLSelectElement | HTMLInputElement;
  readonly details: HTMLElement;
  readonly level: HTMLSelectElement;
  /**
   * The ordinary champion's Crystal unlocks, 0 to 3 (owner, 30 Nov 2026), or
   * Krallen's own power level, 0 to 2: the pick's `pl` either way.
   */
  readonly power: HTMLSelectElement;
  /** The Mode picker; none on Krallen's, who has no Mode (patch 8.7). */
  readonly mode: HTMLSelectElement | null;
  /** The abilities the ordinary champion fights with; none on Krallen's, who has none. */
  readonly abilities: HTMLElement | null;
}

export class BaiterPanel {
  /** The dimmed backdrop the window stands on: what {@link mount} adds. */
  readonly element: HTMLElement;
  /** The window's contents. */
  readonly body: HTMLElement;

  private readonly popup: Popup;
  private readonly options: BaiterPanelOptions;
  private readonly cap: number;
  private readonly figures: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly steppers = new Map<string, QuantityStepper>();
  private readonly levelPickers = new Map<string, HTMLSelectElement>();
  private readonly eachLabels = new Map<string, HTMLElement>();
  private readonly slots: ChampionSlot[] = [];
  private readonly clearButton: HTMLButtonElement;
  private readonly runButton: HTMLButtonElement;

  private testArmy: TestArmy;
  /** Set while {@link destroy} closes the window, which is not the player closing it. */
  private destroying = false;
  private friends: BaiterFriends | null = null;
  private readonly tabControls: HTMLButtonElement[] = [];
  /** A friend's test is being started: the server is asked for their yard. */
  private starting = false;
  private readonly gate: HTMLElement;
  /** The Arena tab's control (local test game only), or null. */
  private arenaTab: HTMLButtonElement | null = null;

  constructor(options: BaiterPanelOptions) {
    this.options = options;
    this.cap = options.host ? options.host.cap : capOf(options.level);
    const save = options.save();
    this.testArmy = clampArmy(remembered ?? emptyArmy(save), this.cap);

    this.popup = new Popup({
      title: options.host ? `Test ${options.host.name}'s yard` : "Baiter: test attack",
      // `kit win-baiter`: the junkyard kit (kit.css, kit-popups.css; window
      // roll-out batch 8); the test report (TestReport.ts) is `win-test-report`.
      className: "baiter-window kit win-baiter",
      // A stray tap beside the window must not close it.
      closeOnBackdrop: false,
      onClose: () => this.closed(),
    });
    this.element = this.popup.backdrop;
    this.element.classList.add("baiter-window__backdrop");

    this.body = document.createElement("section");
    this.body.className = "baiter";
    this.body.setAttribute("aria-label", "Defence test");

    const lead = options.host
      ? hostLead(options.host)
      : text(
          "p",
          "baiter__note",
          "Test any army on your yard: free, nothing is saved.",
        );

    // Shortcuts.
    const shortcuts = document.createElement("div");
    shortcuts.className = "baiter__shortcuts";
    const choices: ReadonlyArray<readonly [string, string, (army: TestArmy) => TestArmy]> = [
      ["My army", "The monsters housed in your yard now, at your levels", (army) => myArmy(army, this.options.save())],
      [
        "My levels",
        "Each monster at the level your Monster Academy has trained it to",
        (army) => myLevels(army, this.options.save()),
      ],
      ["All level 1", "Every monster at level 1", allLevel1],
      ["All max", "Every monster at its highest level", allMax],
    ];
    for (const [label, title, apply] of choices) {
      const shortcut = button(label, "btn btn--outline baiter__shortcut");
      shortcut.title = title;
      shortcut.addEventListener("click", () => {
        this.testArmy = clampArmy(apply(this.testArmy), this.cap);
        this.render();
      });
      shortcuts.append(shortcut);
    }

    // Size.
    this.figures = text("p", "baiter__figures", "");
    this.bar = document.createElement("div");
    this.bar.className = "monsters-bar baiter__bar";
    this.bar.setAttribute("role", "meter");
    this.bar.setAttribute("aria-label", "Army size");
    this.bar.setAttribute("aria-valuemin", "0");
    this.bar.setAttribute("aria-valuemax", String(this.cap));
    this.fill = document.createElement("span");
    this.fill.className = "monsters-bar__fill";
    // The numbers ON the bar (owner, 17-18 Dec 2026: bars with their numbers, as `kitMeter`).
    this.bar.append(this.fill, this.figures);
    const size = document.createElement("div");
    size.className = "baiter__size";
    size.append(gameIcon("housing", { size: 24, decorative: true, className: "baiter__size-icon" }), this.bar);
    const top = document.createElement("div");
    top.className = "baiter__top";
    top.append(size, shortcuts);

    // Cards: the monsters the player has unlocked first, each group in roster order.
    const list = document.createElement("ul");
    list.className = "baiter__list";
    list.setAttribute("aria-label", "Monsters in the test");
    const unlocked = TEST_ROSTER.filter((id) => isUnlocked(save, id));
    const locked = TEST_ROSTER.filter((id) => !isUnlocked(save, id));
    for (const id of unlocked) list.append(this.row(id, false));
    for (const id of locked) list.append(this.row(id, true));

    // Champions.
    const champions = document.createElement("div");
    champions.className = "baiter__champions";
    champions.setAttribute("role", "group");
    champions.setAttribute("aria-label", "Champions");
    champions.append(this.slot(false), this.slot(true));

    // Actions.
    this.clearButton = button("Clear", "btn btn--ghost baiter__clear");
    this.clearButton.addEventListener("click", () => {
      this.testArmy = clampArmy({ monsters: this.withCounts(() => 0), champions: [] }, this.cap);
      this.render();
    });
    this.runButton = button("Start test", "btn btn--primary baiter__run");
    tutTarget(this.runButton, TutTarget.BAITER_RUN);
    this.runButton.addEventListener("click", () => this.run());
    const actions = document.createElement("div");
    actions.className = "baiter__actions";
    this.gate = text("p", "baiter__gate", options.blocked ?? "");
    this.gate.hidden = !options.blocked;
    this.gate.setAttribute("role", "status");
    actions.append(this.gate, this.clearButton, this.runButton);

    const foot = document.createElement("div");
    foot.className = "baiter__foot";
    foot.append(champions, actions);

    const army = document.createElement("div");
    army.className = "baiter__view baiter__view--army";
    army.append(lead, top, list, foot);

    // LOCAL TEST GAME ONLY: the Champion Arena, a tab after the others (`?arena=1`).
    const arena =
      import.meta.env.DEV && !options.host && (options.arena ?? arenaRequested(window.location.search))
        ? new ArenaView({ save: options.save, blocked: options.blocked, onStart: (setup) => this.runArena(setup) })
        : null;
    const extra: [string, HTMLElement][] = arena ? [["Arena", arena.element]] : [];

    // The player's own tests: never a test they ran of a friend's yard.
    const recent = (options.recent ?? recentTests()).filter((test) => !test.run.friend);
    if (options.friends && !options.host) {
      const own =
        recent.length > 0
          ? (() => {
              const box = document.createElement("section");
              box.className = "baiter-friends__own";
              box.append(text("h3", "baiter-friends__head", "Your own tests this session"), this.recentList(recent));
              return box;
            })()
          : null;
      const friends = new BaiterFriends({
        ...options.friends,
        ownTests: own,
        onCounts: (counts) => {
          const [, , invitedMe, results] = this.tabControls;
          if (invitedMe) invitedMe.textContent = counts.invitedMe > 0 ? `Invited me ${counts.invitedMe}` : "Invited me";
          if (results) {
            results.textContent = counts.results > 0 ? `Results ${counts.results}` : "Results";
            results.classList.toggle("baiter__tab--fresh", counts.fresh > 0);
          }
        },
      });
      this.friends = friends;
      const views: [string, HTMLElement][] = [
        ["Army", army],
        ["Invite", friends.invite],
        ["Invited me", friends.invitedMe],
        ["Results", friends.results],
        ...extra,
      ];
      const order: readonly BaiterView[] = ["army", "invite", "invitedMe", "results", ...(arena ? ["arena" as const] : [])];
      // The tabs in the window's fixed head, so they never scroll away on a phone.
      this.popup.setHead(
        this.tabs(views, Math.max(0, order.indexOf(options.view ?? "army")), (index) => {
          if (order[index] === "results") friends.markSeen();
        }),
      );
      this.body.append(...views.map(([, view]) => view));
      void friends.load();
    } else if (recent.length > 0) {
      const history = document.createElement("div");
      history.className = "baiter__view baiter__view--recent";
      history.append(
        text("p", "baiter__note", "Your tests this session, newest first. They are gone when the page reloads."),
        this.recentList(recent),
      );
      this.body.append(
        this.tabs(
          [["Army", army], [`Recent tests (${recent.length})`, history], ...extra],
          arena && options.view === "arena" ? 2 : 0,
        ),
        army,
        history,
        ...extra.map(([, view]) => view),
      );
    } else if (arena) {
      this.body.append(
        this.tabs([["Army", army], ...extra], options.view === "arena" ? 1 : 0),
        army,
        arena.element,
      );
    } else {
      this.body.append(army);
    }
    if (arena) {
      this.arenaTab = this.tabControls[this.tabControls.length - 1] ?? null;
      // Five tabs on a phone: the arena's own style (dev only) makes them fit.
      this.arenaTab?.parentElement?.classList.add("baiter__tabs--arena");
    }
    this.popup.setContent(this.body);
    this.render();
  }

  /** Opens the window over `container`: the overlay's modal layer. */
  mount(container: HTMLElement): this {
    this.popup.mount(container);
    return this;
  }

  /** Shows the friend tab `view` (beta 9 #4). */
  show(view: FriendsView | "army" | "arena"): void {
    if (view === "arena") {
      this.arenaTab?.click();
      return;
    }
    const index = (["army", "invite", "invitedMe", "results"] as const).indexOf(view);
    this.tabControls[index]?.click();
  }

  /** Closes the window without {@link BaiterPanelOptions.onClose}: its owner asked. */
  destroy(): void {
    this.destroying = true;
    this.popup.close();
  }

  /** The window is gone: its close button, Escape or {@link destroy}. */
  private closed(): void {
    for (const stepper of this.steppers.values()) stepper.destroy();
    this.steppers.clear();
    this.friends?.destroy();
    if (!this.destroying) this.options.onClose?.();
  }

  /** The tab row over the army and the recent tests; the army is shown first. */
  private tabs(
    views: ReadonlyArray<readonly [string, HTMLElement]>,
    first = 0,
    onSelect?: (index: number) => void,
  ): HTMLElement {
    const row = document.createElement("div");
    row.className = "tab-row baiter__tabs";
    row.setAttribute("role", "tablist");
    row.setAttribute("aria-label", "Baiter");
    const controls: HTMLButtonElement[] = [];
    const select = (index: number): void => {
      views.forEach(([, view], at) => {
        const opening = at === index && view.hidden;
        view.hidden = at !== index;
        // On a phone each view scrolls under the row: another tab opens at its
        // top. Only once shown: a browser ignores scrollTop on a hidden box.
        if (opening) view.scrollTop = 0;
        const control = controls[at];
        if (!control) return;
        control.setAttribute("aria-selected", String(at === index));
        control.tabIndex = at === index ? 0 : -1;
      });
      onSelect?.(index);
    };
    const key = Math.random().toString(36).slice(2, 9);
    views.forEach(([label, view], index) => {
      const tab = button(label, "btn btn--ghost baiter__tab");
      tab.id = `baiter-tab-${key}-${index}`;
      tab.setAttribute("role", "tab");
      view.id = `baiter-view-${key}-${index}`;
      view.setAttribute("role", "tabpanel");
      view.setAttribute("aria-labelledby", tab.id);
      tab.setAttribute("aria-controls", view.id);
      tab.addEventListener("click", () => select(index));
      controls.push(tab);
      this.tabControls.push(tab);
      row.append(tab);
    });
    row.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const current = controls.findIndex((one) => one.getAttribute("aria-selected") === "true");
      const next = (current + (event.key === "ArrowRight" ? 1 : controls.length - 1)) % controls.length;
      event.preventDefault();
      select(next);
      controls[next]?.focus();
    });
    select(first);
    return row;
  }

  /** The test army, for the tests. */
  get army(): TestArmy {
    return this.testArmy;
  }

  /** Every row with the count `countOf` gives it, at its level. */
  private withCounts(countOf: (id: string) => number): TestArmy["monsters"] {
    return Object.fromEntries(
      TEST_ROSTER.map((id) => [id, { count: countOf(id), level: this.testArmy.monsters[id]?.level ?? 1 }]),
    );
  }

  /** One line per finished test: what happened, then Watch and Report. */
  private recentList(tests: readonly RecordedTest[]): HTMLElement {
    const list = document.createElement("ul");
    list.className = "baiter__recent";
    list.setAttribute("aria-label", "Recent tests");
    for (const test of tests) {
      const { report } = test;
      const item = document.createElement("li");
      item.className = "baiter__recent-row";
      const line = text(
        "span",
        "baiter__recent-line",
        `${report.resultLine} · ${Math.floor(report.damagePercent)}% damage · ${report.time}`,
      );
      item.append(line);
      const { onWatch, onReport } = this.options;
      if (onWatch) {
        const watch = button("Watch", "btn btn--ghost baiter__recent-watch");
        watch.setAttribute("aria-label", `Watch the replay: ${line.textContent}`);
        watch.addEventListener("click", () => onWatch(replayOf(test)));
        item.append(watch);
      }
      if (onReport) {
        const open = button("Report", "btn btn--ghost baiter__recent-report");
        open.setAttribute("aria-label", `Open the report: ${line.textContent}`);
        open.addEventListener("click", () => onReport(test));
        item.append(open);
      }
      list.append(item);
    }
    return list;
  }

  private row(id: string, locked: boolean): HTMLElement {
    const item = document.createElement("li");
    item.className = locked ? "baiter__row baiter__row--locked" : "baiter__row";
    const name = monsterName(id);

    const head = document.createElement("span");
    head.className = "baiter__name";
    const entry = monsterEntry(id);
    if (entry) head.append(monsterPicture(entry, "small", "baiter__picture"));
    const label = document.createElement("span");
    label.className = "baiter__label";
    label.append(text("span", "baiter__monster", name));
    if (locked) {
      const tag = text("span", "baiter__tag", "Not unlocked");
      tag.title = "You have not unlocked this monster, but a test can still send it";
      label.append(tag);
    }
    head.append(label);
    const each = text("span", "baiter__each", "");
    this.eachLabels.set(id, each);

    const level = select("baiter__level", `${name}'s level`);
    for (let value = 1; value <= Math.max(1, maxTrainingLevel(id)); value += 1) {
      level.append(option(String(value), `Level ${value}`));
    }
    level.disabled = level.options.length < 2;
    level.addEventListener("change", () => this.setLevel(id, Number(level.value)));
    this.levelPickers.set(id, level);

    const stepper = new QuantityStepper({
      block: "baiter",
      inputLabel: `${name} in the test`,
      fewerLabel: `Fewer ${name}`,
      moreLabel: `More ${name}`,
      fillTitle: "As many as still fit in the army",
      value: () => this.testArmy.monsters[id]?.count ?? 0,
      set: (value) => this.set(id, value),
      fill: () => this.set(id, Number.MAX_SAFE_INTEGER),
      commit: () => this.render(),
    });
    this.steppers.set(id, stepper);

    const size = document.createElement("div");
    size.className = "baiter__row-level";
    size.append(level, each);
    item.append(head, size, stepper.element);
    return item;
  }

  /** The ordinary champion's controls, or Krallen's. */
  private slot(krallen: boolean): HTMLElement {
    const element = document.createElement("div");
    element.className = "baiter-champion";

    let pick: HTMLSelectElement | HTMLInputElement;
    if (krallen) {
      const box = document.createElement("input");
      box.type = "checkbox";
      box.className = "baiter-champion__krallen";
      box.addEventListener("change", () => {
        this.testArmy = box.checked
          ? withChampion(this.testArmy, { t: KRALLEN_TYPE, l: 1, pl: 0 })
          : withoutChampion(this.testArmy, KRALLEN_TYPE);
        this.render();
      });
      const label = document.createElement("label");
      label.className = "baiter-champion__pick";
      label.append(box, ` ${championName(KRALLEN_TYPE)} as well`);
      element.append(label);
      pick = box;
    } else {
      const type = select("baiter-champion__type", "Champion");
      type.append(option("", "No champion"));
      for (const t of ORDINARY_CHAMPIONS) type.append(option(String(t), championName(t)));
      type.addEventListener("change", () => {
        const current = this.champion(false);
        const t = Number(type.value);
        this.testArmy = type.value
          ? withChampion(this.testArmy, {
              t,
              l: current?.l ?? 1,
              // Another champion keeps the number of crystal unlocks picked.
              pl: hasCrystalUnlocks(t) ? powerOfUnlocks(t, current ? unlocksOf(current) : 0) : (current?.pl ?? 0),
              ...(current?.s ? { s: current.s } : {}),
            })
          : current
            ? withoutChampion(this.testArmy, current.t)
            : this.testArmy;
        this.render();
      });
      const label = document.createElement("label");
      label.className = "baiter-champion__pick";
      label.append("Champion ", type);
      element.append(label);
      pick = type;
    }

    const who = krallen ? championName(KRALLEN_TYPE) : "Champion";
    const level = select("baiter-champion__level", `${who}'s level`);
    // Crystal unlocks for Gorgo, Drull, Fomor, Korath (owner, 30 Nov 2026) and the own Krampus (patch 12.4);
    // Krallen is no crystal champion and keeps her own power level.
    const power = select("baiter-champion__power", krallen ? `${who}'s power level` : `${who}'s crystal unlocks`);
    power.title = krallen
      ? "Krallen's own power level, 0 to 2. She has no crystal abilities."
      : UNLOCKS_TITLE;
    // Krallen has no Mode (owner, 25 Nov 2026, patch 8.7): no picker on hers.
    const mode = krallen ? null : select("baiter-champion__mode", `${who}'s Mode`);
    for (const one of mode ? CHAMPION_STANCES : []) {
      const choice = option(one, STANCE_TEXT[one].label);
      choice.title = STANCE_TEXT[one].title;
      mode?.append(choice);
    }
    const change = (patch: (champion: TestChampion) => TestChampion): void => {
      const current = this.champion(krallen);
      if (!current) return;
      this.testArmy = withChampion(this.testArmy, patch(current));
      this.render();
    };
    level.addEventListener("change", () => change((one) => ({ ...one, l: Number(level.value) })));
    power.addEventListener("change", () =>
      change((one) => ({
        ...one,
        pl: hasCrystalUnlocks(one.t) ? powerOfUnlocks(one.t, Number(power.value)) : Number(power.value),
      })),
    );
    mode?.addEventListener("change", () => {
      const stance = mode.value;
      if (isChampionStance(stance)) change((one) => ({ ...one, s: stance }));
    });

    const details = document.createElement("div");
    details.className = "baiter-champion__details";
    details.append(
      field("Level", level),
      field(krallen ? "Power level" : "Crystal unlocks", power),
      ...(mode ? [field("Mode", mode)] : []),
    );
    element.append(details);
    const abilities = krallen ? null : text("p", "baiter-champion__abilities", "");
    if (abilities) {
      abilities.setAttribute("aria-live", "polite");
      element.append(abilities);
    }

    this.slots.push({ krallen, pick, details, level, power, mode, abilities });
    return element;
  }

  /** The army's ordinary champion, or its Krallen. */
  private champion(krallen: boolean): TestChampion | undefined {
    return this.testArmy.champions.find((one) => (one.t === KRALLEN_TYPE) === krallen);
  }

  private set(id: string, value: number): void {
    const count = Math.max(0, Math.min(Math.floor(value), maxOf(this.testArmy, id, this.cap)));
    const level = this.testArmy.monsters[id]?.level ?? 1;
    this.testArmy = { ...this.testArmy, monsters: { ...this.testArmy.monsters, [id]: { count, level } } };
    this.render();
  }

  /** A row at a new level: its count kept, or cut to what still fits at that level. */
  private setLevel(id: string, value: number): void {
    const level = clampLevel(id, value);
    const count = this.testArmy.monsters[id]?.count ?? 0;
    const relevelled = { ...this.testArmy, monsters: { ...this.testArmy.monsters, [id]: { count, level } } };
    const fits = Math.min(count, maxOf(relevelled, id, this.cap));
    this.testArmy = { ...relevelled, monsters: { ...relevelled.monsters, [id]: { count: fits, level } } };
    this.render();
  }

  private render(): void {
    remembered = this.testArmy;

    const used = armySize(this.testArmy);
    // "Army size" for a screen reader; the housing icon beside the bar says it on screen.
    this.figures.replaceChildren(hidden("Army size "), strong(formatAmount(used)), ` / ${formatAmount(this.cap)}`);
    this.bar.setAttribute("aria-valuenow", String(Math.min(used, this.cap)));
    this.fill.style.width = `${+((Math.min(used, this.cap) / this.cap) * 100).toFixed(2)}%`;

    for (const id of TEST_ROSTER) {
      const row = this.testArmy.monsters[id];
      const level = row?.level ?? 1;
      const each = this.eachLabels.get(id);
      // "[housing] 20": the space one takes, its words for a screen reader.
      if (each) {
        each.replaceChildren(
          gameIcon("housing", { size: 16, decorative: true }),
          formatAmount(spaceOf(id, level)),
          hidden(" space each"),
        );
      }
      const picker = this.levelPickers.get(id);
      if (picker) picker.value = String(level);
      this.steppers.get(id)?.sync({
        value: row?.count ?? 0,
        max: maxOf(this.testArmy, id, this.cap),
        disabled: false,
        rewrite: document.activeElement !== this.steppers.get(id)?.input,
      });
    }

    for (const slot of this.slots) this.renderSlot(slot);

    const empty = used === 0 && this.testArmy.champions.length === 0;
    this.clearButton.disabled = empty;
    this.runButton.disabled = empty || this.options.blocked !== null || this.starting;
    this.runButton.title = this.options.blocked ?? (empty ? "Pick some monsters or a champion first" : "");
  }

  private renderSlot(slot: ChampionSlot): void {
    const champion = this.champion(slot.krallen);
    if (slot.pick instanceof HTMLInputElement) slot.pick.checked = champion !== undefined;
    else slot.pick.value = champion ? String(champion.t) : "";
    slot.details.hidden = !champion;
    if (slot.abilities) slot.abilities.hidden = !champion;
    if (!champion) return;
    fillNumbers(slot.level, 1, championLevels(champion.t));
    slot.level.value = String(champion.l);
    if (hasCrystalUnlocks(champion.t)) {
      // Only the unlocks the picked level allows (owner, 20 Dec 2026): a crystal
      // is spent at level 3, 4 and 5 (`ABILITY_LEVELS`), so level 1-2 has none.
      const allowed = maxUnlocksAt(champion.l);
      const unlocks = unlocksOf(champion);
      fillNumbers(slot.power, 0, allowed);
      slot.power.value = String(unlocks);
      slot.power.disabled = allowed === 0;
      const names = abilitiesInFight(champion.t, champion.l, unlocks);
      const none = allowed === 0 ? `none before level ${ABILITY_LEVELS[0]}` : "none unlocked";
      if (slot.abilities) slot.abilities.textContent = `Abilities: ${names.length > 0 ? names.join(" · ") : none}`;
    } else {
      fillNumbers(slot.power, 0, championPowerLevels(champion.t));
      slot.power.value = String(champion.pl);
      slot.power.disabled = false;
    }
    if (slot.mode) slot.mode.value = champion.s ?? DEFAULT_STANCE;
  }

  /** Starts a Champion Arena fight (local test game only): the own yard, as it stands now, copied. */
  private runArena(setup: ArenaSetup): void {
    if (this.options.blocked) return;
    const save = this.options.save();
    this.options.onRun({ save, army: emptyArmy(save), baiterLevel: this.options.level, arena: setup });
  }

  private run(): void {
    if (this.options.blocked || this.starting) return;
    const army = clampArmy(this.testArmy, this.cap);
    if (armySize(army) === 0 && army.champions.length === 0) return;
    const host = this.options.host;
    if (!host) {
      this.options.onRun({ save: this.options.save(), army, baiterLevel: this.options.level });
      return;
    }
    // A friend's yard comes from the server, as it stands now.
    this.starting = true;
    this.runButton.textContent = "Starting…";
    this.render();
    void host.start(army).then((refusal) => {
      this.starting = false;
      this.runButton.textContent = "Start test";
      this.gate.hidden = refusal === null;
      this.gate.textContent = refusal ?? "";
      this.render();
    });
  }
}

/** The line over a friend's test army: whose yard, the cap, the time left (design A). */
const hostLead = (host: BaiterHost): HTMLElement => {
  const lead = document.createElement("p");
  lead.className = "baiter__note baiter__host";
  const now = host.now?.() ?? Math.floor(Date.now() / 1000);
  const left = document.createElement("span");
  left.className = "baiter__host-left";
  left.append(gameIcon("time", { size: 16, decorative: true }), ` ${leftText(host.expiresAt - now)} left`);
  // Icons and numbers (window roll-out batch 8): whose yard, the army's cap,
  // the time left; the sentence stays for a screen reader.
  const cap = document.createElement("span");
  cap.className = "baiter__host-cap";
  cap.append(gameIcon("housing", { size: 16, decorative: true }), ` ${formatAmount(host.cap)} max`);
  lead.append(
    gameIcon("friends", { size: 24, decorative: true }),
    text("span", "baiter__host-name", host.name),
    hidden(
      ` invited you to test their main yard. A free made-up army, up to their Baiter's ${formatAmount(host.cap)}. Nothing is lost or won. `,
    ),
    cap,
    left,
  );
  return lead;
};

/** Gives `picker` the options `from`..`to`, unless it already has them; its caption names them. */
const fillNumbers = (picker: HTMLSelectElement, from: number, to: number): void => {
  const first = picker.options[0]?.value;
  if (picker.options.length === to - from + 1 && first === String(from)) return;
  picker.replaceChildren();
  for (let value = from; value <= to; value += 1) picker.append(option(String(value), String(value)));
};

/** Words for a screen reader only. */
const hidden = (words: string): HTMLElement => text("span", "u-visually-hidden", words);

const text = (tag: "p" | "span" | "h3", className: string, content: string): HTMLElement => {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = content;
  return element;
};

const strong = (content: string): HTMLElement => {
  const element = document.createElement("strong");
  element.textContent = content;
  return element;
};

const button = (label: string, className: string): HTMLButtonElement => {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = label;
  return element;
};

const select = (className: string, label: string): HTMLSelectElement => {
  const element = document.createElement("select");
  element.className = `baiter__select ${className}`;
  element.setAttribute("aria-label", label);
  return element;
};

const option = (value: string, label: string): HTMLOptionElement => {
  const element = document.createElement("option");
  element.value = value;
  element.textContent = label;
  return element;
};

/** A small caption over a picker. */
const field = (caption: string, control: HTMLElement): HTMLElement => {
  const element = document.createElement("span");
  element.className = "baiter-champion__field";
  element.append(text("span", "baiter-champion__caption", caption), control);
  return element;
};
