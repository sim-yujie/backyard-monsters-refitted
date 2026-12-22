import { LOCKER_KEYS, lockerActions, type LockerActions } from "@/api/yardMonsters";
import { academyLevel } from "@/game/monsters/housingSummary";
import { monsterPortrait, showPortrait } from "@/game/portraits";
import {
  cancelRefund,
  finishPrice,
  gateText,
  instantGate,
  instantPrice,
  LOCKER_OVERDRIVE,
  lockerRows,
  overdriveBlocked,
  overdriveEndsAt,
  rowStory,
  runningUnlock,
  startGate,
  type LockerRow,
  type RowStory,
  type RunningUnlock,
  type UnlockGate,
} from "@/game/monsters/lockerModel";
import { monsterEntry, type MonsterEntry } from "@/game/monsters/monsterCatalogue";
import { monsterRealmOf, monsterWords, type MonsterRealm, type MonsterWords } from "@/game/monsters/realm";
import { progressFraction } from "@/game/yard/jobs";
import { YardChangeReason, type YardActionResult, type YardChange } from "@/game/yard/YardStore";
import { formatAmount, formatCountdown, formatShortPrice } from "@/ui/format";
import { gameIcon, iconAmount } from "@/ui/gameIcon";
import { lockArt } from "@/ui/lockArt";
import "@/ui/styles/hatch.css";
import "@/ui/styles/locker.css";
import { aboutSwitch, storyPage, type AboutView } from "@/ui/yard/aboutSwitch";
import { whyWrap } from "@/ui/yard/whyBubble";
import { resourceAmount } from "@/ui/resourceIcon";
import { ShinyButton } from "@/ui/yard/ShinyButton";
import { monsterStats, statGrid } from "./monsterNumbers";
import { MonstersTabId, revealPicked, type MonstersFocus, type MonstersTab, type MonstersTabContext } from "./monstersTab";
import { refusalText } from "@/ui/dom";

/**
 * The Unlock tab: the Monster Locker (`docs/design/yard-buildings.md` §4.3).
 *
 * In the window layout (owner, desks win-layout1 and hatch-layout1, 17-18 Dec
 * 2026; notes/decisions/window-layout.md), the Hatch tab's order and parts:
 * the unlock running now in the queue's rack (its slot, its bar with the time
 * left on it, Finish now, the Locker Overdrive, a small Cancel); then every
 * obtainable monster as the Hatch tab's cards, each saying only what is left
 * (its price short, its time left, the locker level it waits for, a padlock);
 * beside them (under them on a phone) the chosen monster's plate: name,
 * Stats (its numbers, and Details: the blurb) or Story (`rowStory`: readable
 * once the monster is unlocked), what unlocking costs and takes, Unlock and
 * Instant. A greyed button says why on a tap (`whyBubble`).
 *
 * What is offered, why a button is disabled and every price come from
 * `game/monsters/lockerModel.ts`; the requests go through the store's queue
 * (`lockerActions`, `api/yardMonsters.ts`). Shiny spends are
 * {@link ShinyButton}s (tap, then tap again); Cancel opens one inline
 * confirmation stating the refund, capped as the server caps it.
 *
 * On the Inferno yard it is the Strongbox (Inferno WP 2.4): the Inferno roster,
 * priced in Sulfur, worded as Flash's Inferno popup ("Strongbox Level",
 * "Produce in your Incubator"). The Inferno shop sells no Locker Overdrive,
 * so there is none to buy there.
 */

/** Seconds as the list and the card spell a duration: "2d 4h", "10m 0s". */
const duration = (seconds: number): string => formatCountdown(seconds);

type Status = { readonly tone: "good" | "bad"; readonly content: (Node | string)[] };

/** The live parts of the running block, refreshed every second without a redraw. */
interface RunningRefs {
  readonly countdown: HTMLElement;
  readonly fill: HTMLElement;
  readonly bar: HTMLElement;
  readonly overdrive: HTMLElement;
}

export class LockerTab implements MonstersTab {
  readonly element: HTMLElement;

  private readonly context: MonstersTabContext;
  private readonly actions: LockerActions;
  private readonly running: HTMLElement;
  private readonly list: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly status: HTMLElement;

  /** The monster whose card is shown. */
  private selected: string | null = null;
  private confirmingCancel = false;
  /** The plate's Details: the monster's blurb shown. */
  private detailsOpen = false;
  /** Stats or Story, kept from one monster to the next while the window is open. */
  private about: AboutView = "stats";
  private runningRefs: RunningRefs | null = null;
  /** Long-lived Shiny buttons, so an armed one survives the redraws. */
  private readonly shiny = new Map<string, ShinyButton>();
  /** Plain buttons disabled while any locker request runs. */
  private plainButtons: HTMLButtonElement[] = [];

  constructor(context: MonstersTabContext, actions?: LockerActions) {
    this.context = context;
    this.actions = actions ?? lockerActions(context.binding.store);

    this.element = document.createElement("div");
    this.element.className = "locker";

    this.running = document.createElement("div");
    this.running.className = "locker__running-slot";

    // The Hatch tab's order (window layout rule 12): what runs on top, then
    // the monster cards, then the chosen monster's plate (beside the grid on
    // a wide screen, a bar at the bottom on a phone).
    const split = document.createElement("div");
    split.className = "locker__body";
    this.list = document.createElement("ul");
    this.list.className = "locker__grid";
    this.list.setAttribute("aria-label", "Monsters");
    this.detail = document.createElement("section");
    this.detail.className = "locker__detail kit-plate";
    this.detail.setAttribute("aria-live", "polite");
    split.append(this.list, this.detail);

    this.status = document.createElement("p");
    this.status.className = "monsters-status";
    this.status.setAttribute("role", "status");
    this.status.hidden = true;

    this.element.append(this.running, this.status, split);
  }

  private get store() {
    return this.context.binding.store;
  }

  private get realm(): MonsterRealm {
    return monsterRealmOf(this.store.kind);
  }

  private get words(): MonsterWords {
    return monsterWords(this.realm);
  }

  show(focus: MonstersFocus): void {
    if (focus.monster && monsterEntry(focus.monster)?.blocked === false) {
      this.select(focus.monster, false);
    }
    this.render();
    revealPicked(this.list);
  }

  update(change: YardChange): void {
    if (change.reason === YardChangeReason.PENDING) {
      this.syncPending();
      return;
    }
    this.render();
  }

  tick(): void {
    const now = this.store.now();
    const running = runningUnlock(this.store);
    if (running && this.runningRefs) this.drawRunningClock(running, this.runningRefs);
    const finish = this.shiny.get("finish");
    if (running && finish) finish.setPrice(finishPrice(running, now));
    this.syncPending();
  }

  destroy(): void {
    for (const button of this.shiny.values()) button.destroy();
    this.shiny.clear();
    this.element.remove();
  }

  /* ── Drawing ────────────────────────────────────────────────────────── */

  private render(): void {
    const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.["focusKey"];
    const rows = lockerRows(this.store);
    const running = runningUnlock(this.store);
    if (!this.selected || !rows.some((row) => row.monster.id === this.selected)) {
      this.selected = defaultSelection(rows, running);
    }
    if (!running) this.confirmingCancel = false;

    this.plainButtons = [];
    const used = new Set<string>();
    const rackMoved = this.running.hidden !== !running;
    this.renderRunning(running, used);
    this.renderList(rows);
    this.renderDetail(rows.find((row) => row.monster.id === this.selected) ?? null, used);

    for (const [key, button] of this.shiny) {
      if (!used.has(key)) {
        button.destroy();
        this.shiny.delete(key);
      }
    }
    this.syncPending();
    // The rack came or went and the list is shorter or taller: keep the picked card in sight.
    if (rackMoved) revealPicked(this.list);
    // Without preventScroll the browser scrolls the list to the redrawn copy:
    // on a phone that threw the list about on a tap (the Hatch tab's bug, 13 Nov).
    if (focusKey) this.element.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`)?.focus({ preventScroll: true });
  }

  /**
   * The unlock running now, as the Hatch tab's queue rack: the monster in its
   * slot, its bar with the time left on it, Finish now and the Overdrive, and
   * a small Cancel.
   */
  private renderRunning(running: RunningUnlock | null, used: Set<string>): void {
    this.runningRefs = null;
    if (!running) {
      this.running.replaceChildren();
      this.running.hidden = true;
      return;
    }
    this.running.hidden = false;
    const block = document.createElement("section");
    block.className = "locker-running kit-rack";
    block.setAttribute("aria-label", `Unlocking ${running.monster.name}`);

    const slot = document.createElement("span");
    slot.className = "locker-running__slot kit-slot kit-slot--on";
    slot.append(monsterPicture(running.monster, "small", "locker-running__picture"));

    const main = document.createElement("div");
    main.className = "locker-running__main";
    const title = document.createElement("h3");
    title.className = "locker-running__title";
    title.textContent = running.monster.name;
    title.title = `Unlocking ${running.monster.name}`;
    const overdrive = document.createElement("span");
    overdrive.className = "locker-running__overdrive";
    const head = document.createElement("div");
    head.className = "locker-running__head";
    head.append(title, overdrive);

    const bar = document.createElement("div");
    bar.className = "locker-running__bar";
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-label", "Unlock progress");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    const fill = document.createElement("span");
    fill.className = "locker-running__fill";
    const countdown = document.createElement("span");
    countdown.className = "locker-running__countdown";
    bar.append(fill, countdown);
    main.append(head, bar);

    const refs: RunningRefs = { countdown, fill, bar, overdrive };
    this.runningRefs = refs;
    this.drawRunningClock(running, refs);

    const row = document.createElement("div");
    row.className = "locker-running__buttons";
    const now = this.store.now();
    const price = finishPrice(running, now);
    used.add("finish");
    const finish = this.shinyButton("finish", "Finish now", () => void this.runFinish());
    finish.setPrice(price);
    finish.setBlocked(this.store.credits < price ? "Not enough Shiny." : null);
    row.append(whyWrap(finish.element));

    // The Inferno shop sells no Locker Overdrive (`INFERNO_SHOP_ITEMS`).
    if (this.realm !== "inferno") {
      used.add("overdrive");
      const boost = this.shinyButton("overdrive", "Overdrive 4h", () => void this.runOverdrive());
      boost.element.title = "Unlocks five times as fast for four hours.";
      boost.setPrice(LOCKER_OVERDRIVE.price);
      boost.setBlocked(overdriveBlocked(this.store));
      row.append(whyWrap(boost.element));
    }

    block.append(slot, main, row, this.cancelControl(running));
    this.running.replaceChildren(block);
  }

  private drawRunningClock(running: RunningUnlock, refs: RunningRefs): void {
    const now = this.store.now();
    const remaining = Math.max(0, running.endsAt - now);
    refs.countdown.textContent = duration(remaining);
    const total =
      running.startedAt !== null
        ? Math.max(remaining, running.endsAt - running.startedAt)
        : running.monster.time;
    const done = progressFraction(remaining, Math.max(total, 1));
    const percent = Math.round(done * 100);
    refs.fill.style.width = `${done * 100}%`;
    refs.bar.setAttribute("aria-valuenow", String(percent));
    refs.bar.setAttribute("aria-valuetext", `${percent}%, ${duration(remaining)} left`);
    const boosted = overdriveEndsAt(this.store);
    refs.overdrive.hidden = boosted === null;
    // While the Overdrive runs: "×5" and its time left, beside the name.
    refs.overdrive.textContent = boosted === null ? "" : `×5 · ${duration(boosted - now)}`;
    refs.overdrive.title = boosted === null ? "" : `Overdrive: five times as fast for ${duration(boosted - now)}`;
  }

  private cancelControl(running: RunningUnlock): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "locker-cancel";
    if (!this.confirmingCancel) {
      const button = plainButton("Cancel", () => {
        this.confirmingCancel = true;
        this.render();
        this.element.querySelector<HTMLButtonElement>(".locker-cancel__confirm")?.focus();
      });
      button.classList.add("btn--ghost", "locker-cancel__open");
      button.title = "Cancel the unlock";
      button.dataset["focusKey"] = "cancel";
      this.plainButtons.push(button);
      wrap.append(button);
      return wrap;
    }

    const { refund, lost } = cancelRefund(running, this.store);
    wrap.classList.add("locker-cancel--confirming");
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Confirm cancel");
    const question = document.createElement("p");
    question.className = "locker-cancel__question";
    question.append(
      "Cancel and get back ",
      refund > 0 ? resourceAmount("r3", refund) : "nothing",
      "? Progress is lost.",
    );
    wrap.append(question);
    if (lost > 0) {
      const warning = document.createElement("p");
      warning.className = "locker-cancel__lost";
      warning.append("Your storage is full: ", resourceAmount("r3", lost), " will not fit and is lost.");
      wrap.append(warning);
    }
    const row = document.createElement("div");
    row.className = "map-row";
    const confirm = plainButton("Yes, cancel", () => {
      this.confirmingCancel = false;
      void this.runCancel();
    });
    confirm.classList.add("btn--danger", "locker-cancel__confirm");
    const keep = plainButton("Keep unlocking", () => {
      this.confirmingCancel = false;
      this.render();
    });
    this.plainButtons.push(confirm);
    row.append(confirm, keep);
    wrap.append(row);
    wrap.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.confirmingCancel = false;
      this.render();
    });
    return wrap;
  }

  /**
   * Every monster as the Hatch tab's cards (hatch.css `.hatch-monster`, the
   * kit's card): its picture and name, and under them only what is left to
   * do: the price short ("1M"), the time left while it unlocks, the locker
   * level it waits for. An unlocked monster says nothing more; a locked one
   * wears the padlock on its grey picture, as in the Hatch tab.
   */
  private renderList(rows: readonly LockerRow[]): void {
    const items = rows.map((row) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      const grey = row.state.kind === "locked" || row.state.kind === "pit";
      button.className = `hatch-monster locker-card locker-card--${row.state.kind}${grey ? " hatch-monster--locked" : ""}`;
      button.dataset["monster"] = row.monster.id;
      button.dataset["focusKey"] = `row-${row.monster.id}`;
      const selected = row.monster.id === this.selected;
      button.setAttribute("aria-pressed", String(selected));
      button.addEventListener("click", () => this.select(row.monster.id));

      const name = document.createElement("span");
      // As the Hatch tab's cards: a long name a little smaller, so it is never cut with "…".
      const letters = row.monster.name.length;
      name.className = `hatch-monster__name${letters > 10 ? " hatch-monster__name--long" : ""}${letters > 8 ? " hatch-monster__name--mid" : ""}`;
      name.textContent = row.monster.name;
      const state = document.createElement("span");
      state.className = "hatch-monster__note locker-card__state";
      const marks: Node[] = [];
      switch (row.state.kind) {
        case "unlocked": {
          const word = document.createElement("span");
          word.className = "u-visually-hidden";
          word.textContent = "Unlocked";
          state.append(word);
          button.title = `${row.monster.name}: unlocked`;
          break;
        }
        case "unlocking": {
          // The rack above has its time: the card wears only the hourglass (no repeated countdown).
          const word = document.createElement("span");
          word.className = "u-visually-hidden";
          word.textContent = "Unlocking";
          state.append(word);
          button.title = `${row.monster.name}: unlocking, ${duration(row.state.endsAt - this.store.now())} left`;
          marks.push(gameIcon("time", { decorative: true, className: "hatch-monster__lock" }));
          break;
        }
        case "available":
          state.append(resourceAmount("r3", formatShortPrice(row.monster.resource)));
          button.title = `${row.monster.name}: ${formatAmount(row.monster.resource)} · ${duration(row.monster.time)}`;
          break;
        case "locked": {
          const where = this.realm === "inferno" ? this.words.locker : "Locker";
          // "Locker 4", not "Lv 4": the level is the Locker's, not the monster's (astra).
          state.textContent = `${where} ${row.state.need}`;
          button.title = `${row.monster.name}: needs ${where} ${row.state.need}`;
          marks.push(lockArt(26, "hatch-monster__lock"));
          break;
        }
        case "pit":
          state.textContent = `Pit ${row.state.floor}`;
          button.title = `${row.monster.name}: Moloch's Pit floor ${row.state.floor} reward`;
          marks.push(lockArt(26, "hatch-monster__lock"));
          break;
      }
      // The space keeps name and state two words for a screen reader.
      button.append(monsterPicture(row.monster, "small", "hatch-monster__picture"), ...marks, name, " ", state);
      item.append(button);
      return item;
    });
    this.list.replaceChildren(...items);
  }

  /**
   * The chosen monster's plate, as the Hatch tab's: picture and name; Stats
   * (its four numbers and Details, the blurb) or Story, the Champion Cage's
   * switch; then what unlocking it costs and
   * takes, Unlock (about two thirds) and Instant. A greyed button says why on
   * a tap (whyBubble); the plate's one hint is the reason only when the
   * player can do something about it here (a locker level, putty), never
   * "another unlock is running", which the rack above already shows.
   */
  private renderDetail(row: LockerRow | null, used: Set<string>): void {
    if (!row) {
      this.detail.replaceChildren();
      return;
    }
    const { monster, state } = row;
    const store = this.store;
    const level = academyLevel(store.save.academy, monster.id);

    const head = document.createElement("div");
    head.className = "locker-detail__head";
    head.append(monsterPicture(monster, "portrait", "locker-detail__portrait"));
    const heading = document.createElement("div");
    heading.className = "locker-detail__heading";
    const name = document.createElement("h3");
    name.className = "locker-detail__name";
    name.textContent = monster.name;
    // The hatch cost and time are the Hatch tab's: here only what the monster is.
    const stats = statGrid(
      monsterStats(monster.id, level).filter((stat) => stat.label !== "Hatch cost" && stat.label !== "Hatch time"),
      this.realm,
    );
    stats.classList.add("locker-detail__stats");
    heading.append(name);
    const details = document.createElement("button");
    details.type = "button";
    details.className = "btn btn--ghost hatch-info__details locker-detail__more";
    details.textContent = "Details";
    details.setAttribute("aria-expanded", String(this.detailsOpen));
    details.addEventListener("click", () => {
      this.detailsOpen = !this.detailsOpen;
      this.render();
    });
    head.append(heading);
    // The numbers, then Details at the row's end: the name keeps the head's width.
    const facts = document.createElement("div");
    facts.className = "locker-detail__row";

    const blurb = document.createElement("p");
    blurb.className = "locker-detail__blurb";
    blurb.hidden = !this.detailsOpen;
    blurb.append(...describe(monster.description));

    const action = document.createElement("div");
    action.className = "locker-detail__action";

    if (state.kind === "unlocked") {
      // Unlocked: the card says so (no padlock, no price); the plate only takes you to hatch it.
      const hatch = plainButton(`Hatch`, () => this.context.showTab(MonstersTabId.HATCH, { monster: monster.id }));
      hatch.classList.add("locker-detail__hatch");
      hatch.title =
        this.realm === "inferno" ? `Produce ${monster.name} in your ${this.words.hatchery}` : `Hatch ${monster.name}`;
      action.append(hatch);
    } else if (state.kind === "unlocking") {
      // The rack above has its time, bar and buttons.
      action.hidden = true;
    } else if (state.kind === "pit") {
      const note = document.createElement("p");
      note.className = "monsters-gate";
      note.textContent = `Moloch's Pit floor ${state.floor} reward`;
      note.title = `Clear floor ${state.floor} of Moloch's Pit to unlock ${monster.name}. It is not sold in the ${this.words.locker}.`;
      action.append(note);
    } else {
      const gate = startGate(monster, store);
      const lockedInstant = instantGate(monster, store);
      const cost = document.createElement("p");
      cost.className = "locker-detail__cost";
      cost.append(
        resourceAmount("r3", monster.resource),
        iconAmount("time", duration(monster.time), { size: 24, label: "Unlock time" }),
      );
      action.append(cost);
      if (gate && gate.reason !== "unlockRunning") action.append(gateLine(gate, this.realm));
      const row = document.createElement("div");
      row.className = "map-row locker-detail__buttons";
      const start = plainButton("Unlock", () => void this.runStart(monster.id), "btn--primary");
      start.dataset["focusKey"] = "start";
      start.disabled = gate !== null;
      if (gate) start.title = `${gateText(gate, this.realm)}.`;
      this.plainButtons.push(start);
      used.add("instant");
      const instant = this.shinyButton("instant", "Instant", () => void this.runInstant(monster.id));
      instant.setPrice(instantPrice(monster));
      instant.setBlocked(lockedInstant ? `${gateText(lockedInstant, this.realm)}.` : null);
      row.append(whyWrap(start, "building-upgrade__main"), whyWrap(instant.element, "building-upgrade__side"));
      action.append(row);
    }

    facts.append(stats, details);
    const story = rowStory(row);
    const about = story
      ? aboutSwitch(
          monster.name,
          this.about,
          this.about === "story" ? [storyView(story, monster.name, state.kind === "unlocking")] : [facts, blurb],
          (pick) => {
            this.about = pick;
            this.render();
            revealPicked(this.list);
          },
        )
      : null;
    // locker.css moves Hatch to make room for the story on a short upright phone.
    this.detail.dataset["about"] = about ? this.about : "stats";
    this.detail.replaceChildren(head, ...(about ? [about] : [facts, blurb]), action);
  }

  private select(id: string, redraw = true): void {
    if (this.selected === id) return;
    this.selected = id;
    // Another monster's Instant is a different price: never carry an armed one across.
    this.shiny.get("instant")?.destroy();
    this.shiny.delete("instant");
    if (!redraw) return;
    this.render();
    // A taller plate may have covered the picked card on a phone.
    revealPicked(this.list);
  }

  private shinyButton(key: string, label: string, onSpend: () => void): ShinyButton {
    let button = this.shiny.get(key);
    if (!button) {
      button = new ShinyButton({ label, spell: formatAmount, onSpend });
      button.element.dataset["focusKey"] = key;
      this.shiny.set(key, button);
    }
    return button;
  }

  /** Every locker button waits while any locker request is in flight or queued. */
  private syncPending(): void {
    const store = this.store;
    const busy = LOCKER_KEYS.some((key) => store.isRunning(key));
    for (const button of this.shiny.values()) button.setBusy(busy);
    for (const button of this.plainButtons) {
      if (busy) {
        if (!button.disabled) button.setAttribute("aria-busy", "true");
        button.disabled = true;
      } else if (button.getAttribute("aria-busy") === "true") {
        button.removeAttribute("aria-busy");
        button.disabled = false;
      }
    }
  }

  /* ── Actions ────────────────────────────────────────────────────────── */

  // What an action spent is red with a minus ("Putty −64,000", no "spent"),
  // what a cancel gave back green with a plus (owner, 28 Oct); the prices on
  // the buttons stay plain.

  private async runStart(id: string): Promise<void> {
    const result = await this.actions.start(id);
    this.report(result, (report) => [
      `Unlocking ${monsterEntry(report.monster)?.name ?? report.monster}: `,
      resourceAmount("r3", report.cost.r3, { change: "loss" }),
      ".",
    ]);
  }

  private async runInstant(id: string): Promise<void> {
    const result = await this.actions.instant(id);
    this.report(result, (report) => [
      `${monsterEntry(report.monster)?.name ?? report.monster} unlocked for `,
      resourceAmount("shiny", report.credits, { change: "loss" }),
      ".",
    ]);
  }

  private async runFinish(): Promise<void> {
    const result = await this.actions.finish();
    this.report(result, (report) => [
      `${monsterEntry(report.monster)?.name ?? report.monster} unlocked`,
      ...(report.credits > 0 ? [" for ", resourceAmount("shiny", report.credits, { change: "loss" })] : []),
      ".",
    ]);
  }

  private async runCancel(): Promise<void> {
    const result = await this.actions.cancel();
    this.report(result, (report) =>
      report.refund.r3 > 0
        ? ["Unlock cancelled. Got back ", resourceAmount("r3", report.refund.r3, { change: "gain" }), "."]
        : ["Unlock cancelled."],
    );
  }

  private async runOverdrive(): Promise<void> {
    const result = await this.actions.overdrive();
    this.report(result, () => ["Overdrive on: the unlock runs five times as fast for four hours."]);
  }

  private report<Report>(
    result: YardActionResult<Report>,
    success: (report: Report) => (Node | string)[],
  ): void {
    if (result.ok) this.setStatus({ tone: "good", content: success(result.report) });
    else {
      this.setStatus({ tone: "bad", content: [refusalText(result.refusal)] });
      this.render();
    }
  }

  private setStatus(status: Status | null): void {
    this.status.hidden = status === null;
    this.status.className = status ? `monsters-status monsters-status--${status.tone}` : "monsters-status";
    this.status.replaceChildren(...(status?.content ?? []));
  }
}

/* ── Pieces ──────────────────────────────────────────────────────────────── */

/**
 * The card a list opens on: the one named, else the one unlocking, else the
 * first the player could start, else the first.
 */
const defaultSelection = (rows: readonly LockerRow[], running: RunningUnlock | null): string | null =>
  running?.monster.id ??
  rows.find((row) => row.state.kind === "available")?.monster.id ??
  rows[0]?.monster.id ??
  null;

/**
 * A monster's picture: the painted card for the card, the painted icon for a
 * row, or the game server's art where there is no painting (`game/portraits.ts`).
 * Decorative: the name is always beside it.
 */
export const monsterPicture = (
  monster: MonsterEntry,
  size: "portrait" | "small",
  className: string,
): HTMLImageElement => {
  const image = document.createElement("img");
  image.className = `monster-picture ${className}`;
  showPortrait(image, monsterPortrait(monster.id, size === "portrait" ? "card" : "icon"));
  image.alt = "";
  image.loading = "lazy";
  image.decoding = "async";
  return image;
};

/**
 * The game's blurb as nodes: its only markup is `<br>` and `<b>…</b>`
 * (`monsterCatalogue.ts`), drawn as a line break and bold. Everything else is
 * text, never parsed as HTML.
 */
export const describe = (markup: string): Node[] => {
  const nodes: Node[] = [];
  let bold: HTMLElement | null = null;
  for (const part of markup.split(/(<br\s*\/?>|<b>|<\/b>)/i)) {
    const tag = part.toLowerCase();
    if (tag.startsWith("<br")) nodes.push(document.createElement("br"));
    else if (tag === "<b>") bold = document.createElement("strong");
    else if (tag === "</b>") {
      if (bold) nodes.push(bold);
      bold = null;
    } else if (part) {
      if (bold) bold.append(part);
      else nodes.push(document.createTextNode(part));
    }
  }
  if (bold) nodes.push(bold);
  return nodes;
};

/** The story on its page, or the page still shut: a padlock and what opens it. */
const storyView = (story: RowStory, name: string, unlocking: boolean): HTMLElement => {
  if (story.kind === "open") return storyPage(story.text);
  const page = storyPage(
    unlocking ? `Story opens once ${name} is unlocked.` : `Unlock ${name} to read its story.`,
  );
  page.classList.add("locker-detail__story--locked");
  page.prepend(lockArt(22, "locker-detail__story-lock"));
  return page;
};

/** The one line that says why Start is disabled; a putty (Sulfur) shortfall with its icon. */
const gateLine = (gate: UnlockGate, realm: MonsterRealm): HTMLElement => {
  const line = document.createElement("p");
  line.className = "monsters-gate";
  if (gate.reason === "shortfall" && !gate.overCap) {
    line.append("Need ", resourceAmount("r3", gate.need), " more");
  }
  else line.textContent = gateText(gate, realm);
  return line;
};

const plainButton = (label: string, onClick: () => void, variant?: string): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = variant ? `btn ${variant}` : "btn";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
};

