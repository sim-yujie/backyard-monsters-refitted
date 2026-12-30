import { Popup } from "@/ui/Popup";
import { button, copyButton, el } from "./dom";
import { logText, type FloorLog, type FloorRun } from "./floorLog";
import { armyWords, costOf, timeWords } from "./setup";
import { troubleText } from "./PitTest";

export interface ResultActions {
  readonly again: () => Promise<void>;
  readonly change: () => void;
  readonly reset: () => void;
  /** Null on the last floor. */
  readonly next: (() => void) | null;
  readonly log: () => FloorLog;
}

/** What a test attack did, and what to do next. It stays up until a button is pressed. */
export class ResultPopup {
  private readonly popup: Popup;

  constructor(
    host: HTMLElement,
    private readonly actions: ResultActions,
  ) {
    this.popup = new Popup({
      title: "Test attack",
      className: "kit win-inferno inferno-popup pit-test-result",
      dismissable: false,
    }).mount(host);
  }

  close(): void {
    this.popup.close();
  }

  wait(): void {
    this.popup.setContent(el("p", "pit-test-result__line", "Counting the damage…"));
  }

  fail(why: string, retry: () => void): void {
    const foot = el("div", "kit-foot");
    foot.append(button("Leave", "btn--ghost", this.actions.change), button("Try again", "btn--primary", retry));
    this.popup.setContent(el("p", "pit-test-result__line", why), foot);
  }

  show(run: FloorRun, refused: number, win: number): void {
    const attack = run.attacks[run.attacks.length - 1]!;
    const { magma, seconds } = costOf(attack.sent, attack.levels);
    const sum = (counts: Readonly<Record<string, number>>): number => Object.values(counts).reduce((all, n) => all + n, 0);

    const big = el("p", "pit-test-result__damage", `${attack.after}%`);
    const verdict = el(
      "p",
      "pit-test-result__line",
      run.cleared ? `Floor ${run.floor} cleared!` : `Floor ${run.floor} falls at ${win}%`,
    );
    verdict.classList.toggle("pit-test-result__line--won", run.cleared);

    const facts = el("dl", "kit-plate pit-test-facts");
    const fact = (name: string, value: string): void => {
      facts.append(el("dt", "", name), el("dd", "", value));
    };
    fact("This attack", `+${Math.max(0, attack.after - attack.before)}% in ${timeWords(attack.seconds)}`);
    fact("Attacks so far", String(run.attacks.length));
    fact("Monsters lost", `${sum(attack.sent)} (${sum(attack.died)} died)`);
    fact("Their Magma", magma.toLocaleString("en-US"));
    fact("Their hatching", timeWords(seconds));

    const sent = el("p", "pit-test-result__note", armyWords(attack.sent, attack.levels));
    const note = el("p", "pit-test-result__note", "All monsters sent are lost, as in the pit.");
    const trouble = el("p", "pit-test-result__line pit-test-result__line--bad");
    trouble.hidden = refused === 0;
    if (refused > 0) trouble.textContent = `${refused} drops did not count: they were on a building.`;

    const again = button("Attack again", "btn--primary", () => {
      again.disabled = true;
      this.actions.again().catch((caught: unknown) => {
        again.disabled = false;
        trouble.hidden = false;
        trouble.textContent = troubleText(caught);
      });
    });
    const foot = el("div", "kit-foot");
    const next = this.actions.next && button("Next floor", run.cleared ? "btn--primary" : "", this.actions.next);
    foot.append(button("Change army", "", this.actions.change));
    // A cleared floor is fresh again by itself.
    if (!run.cleared) foot.append(button("Reset floor", "", this.actions.reset));
    if (next) foot.append(next);
    if (!run.cleared) foot.append(again);

    this.popup.setContent(big, verdict, facts, sent, note, trouble, copyButton(() => logText(this.actions.log())), foot);
  }
}
