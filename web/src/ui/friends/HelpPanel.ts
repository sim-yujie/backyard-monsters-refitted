import type { HelpKind } from "@/api/friends";
import {
  HELPERS_PER_JOB,
  helpersOf,
  helpersText,
  repairText,
  speedupSeconds,
  speedupText,
  timeLeft,
  type BuildingHelpView,
  type HelpChoice,
} from "@/game/friends/helpModel";
import type { YardBuilding } from "@/game/yard/yardModel";
import { Panel } from "../Panel";
import { make } from "./rows";
import { formatCountdown } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import { whyWrap } from "@/ui/yard/whyBubble";
import "./help.css";

/**
 * The help panel on a friend's yard (`docs/design/friends.md` §3.3, issue
 * #374): pressing a building with a wrench opens it, docked where the
 * building panel docks.
 *
 * - **Speed up**: "Takes 6m 30s off the Storage Silo upgrade (5% of the time
 *   left)" and "3 of 5 friends have helped".
 * - **Repair**: "Repairs this Cannon Tower now."
 * - Once the helper's first 5 helps of the day are given: "Reward used up
 *   for today" under the choices; helping still works (owner, 15 Nov 2026).
 *
 * Each button is disabled with the server's reason, in words, when the help
 * cannot go. The scene does the call (`onHelp`) and shows the panel again
 * with what the server said, plus the thank-you or the refusal.
 */

export const HELP_PANEL_TEXT = {
  speedup: "Speed up",
  repair: "Repair",
  working: "Helping…",
  nothing: "There is nothing to help with here.",
  rewardUsedUp: "Reward used up for today",
} as const;

export interface HelpPanelOptions {
  /** Runs one help; resolves once the scene has shown the outcome. */
  readonly onHelp: (building: YardBuilding, kind: HelpKind) => Promise<void>;
  readonly onClose?: () => void;
  /** Unix seconds now, for the speed-up's line; the clock by default. */
  readonly now?: () => number;
}

export class HelpPanel {
  readonly element: HTMLElement;

  private readonly panel: Panel;
  private readonly options: HelpPanelOptions;
  private readonly choices: HTMLElement;
  private readonly status: HTMLElement;
  private building: YardBuilding | null = null;
  private help: BuildingHelpView | null = null;
  private busy = false;

  constructor(options: HelpPanelOptions) {
    this.options = options;
    this.panel = new Panel({
      title: "Help",
      // `kit win-help`: the junkyard kit (kit.css, help.css; owner 18 Dec
      // 2026), and the window's own root class for a background variant.
      className: "map-panel help-panel kit win-help",
      closeOnEscape: true,
      ...(options.onClose && { onClose: options.onClose }),
    });
    this.element = this.panel.element;
    this.choices = make("div", "help-panel__choices");
    this.status = make("p", "help-panel__status");
    this.status.setAttribute("role", "status");
    this.status.hidden = true;
    this.panel.setContent(this.choices, this.status);
  }

  /** The building shown now. */
  get shown(): YardBuilding | null {
    return this.building;
  }

  mount(container: HTMLElement): this {
    this.panel.mount(container);
    return this;
  }

  /** Shows a building and what can be done for it; keeps any message unless `clear`. */
  show(building: YardBuilding, help: BuildingHelpView | null, options: { clear?: boolean } = {}): void {
    const other = this.building?.id !== building.id;
    this.building = building;
    this.help = help;
    if (other || options.clear) this.setMessage(null);
    // A friend's yard is someone else's: no level (owner report 2026-10-22).
    this.panel.setTitle(building.name);
    this.render();
  }

  /** A thank-you (`thanks`) or a refusal (`error`) under the buttons; null hides it. */
  setMessage(text: string | null, kind: "thanks" | "error" = "thanks"): void {
    this.status.hidden = text === null;
    this.status.textContent = text ?? "";
    this.status.classList.toggle("help-panel__status--error", text !== null && kind === "error");
    this.status.classList.toggle("help-panel__status--thanks", text !== null && kind === "thanks");
    if (text !== null) this.revealMessage();
  }

  /**
   * On a short screen the body scrolls (a phone on its side): the words just
   * set are scrolled up into view, inside the body only, never the page.
   */
  private revealMessage(): void {
    const body = this.status.closest<HTMLElement>(".panel__body");
    if (!body) return;
    const below = this.status.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom;
    if (below > 0) body.scrollTop += Math.ceil(below);
  }

  /** The words under the buttons now, for a test. */
  get message(): string {
    return this.status.hidden ? "" : (this.status.textContent ?? "");
  }

  close(): void {
    this.panel.close();
  }

  private render(): void {
    const building = this.building;
    const help = this.help;
    this.choices.replaceChildren();
    if (!building) return;
    if (!help || (!help.speedup && !help.repair)) {
      this.choices.append(make("p", "help-panel__line", HELP_PANEL_TEXT.nothing));
      return;
    }
    const now = this.options.now?.() ?? Date.now() / 1000;
    if (help.speedup) {
      const left = timeLeft(building, now);
      const seconds = left === null ? 0 : speedupSeconds(left);
      // "[speed-up] −6m 30s" and the friends who helped as "3 / 5" on a bar:
      // the sentence only for a screen reader (owner: icons, numbers, bars).
      const facts = make("div", "help-panel__facts");
      facts.append(
        fact("speedup", seconds > 0 ? `\u2212${formatCountdown(seconds)}` : "\u22125%"),
        helpersBar(helpersOf(building)),
      );
      this.choices.append(
        this.choice("speedup", help.speedup, speedupText(building, now), helpersText(helpersOf(building)), facts),
      );
    }
    // Repair: the button says it all; its sentence is for a screen reader.
    if (help.repair) this.choices.append(this.choice("repair", help.repair, repairText(building), undefined, null));
    if (help.rewardUsedUp) this.choices.append(make("p", "help-panel__note help-panel__reward-off", HELP_PANEL_TEXT.rewardUsedUp));
  }

  /** `facts`: pictures and numbers in place of the words (null: none, words hidden too); absent: the words show. */
  private choice(kind: HelpKind, choice: HelpChoice, line: string, note?: string, facts?: HTMLElement | null): HTMLElement {
    const box = make("div", `help-panel__choice help-panel__choice--${kind}`);
    box.dataset["kind"] = kind;
    // The facts as pictures and numbers; the words stay for a screen reader.
    const quiet = facts !== undefined;
    if (facts) box.append(facts);
    box.append(make("p", `help-panel__line${quiet ? " u-visually-hidden" : ""}`, line));
    if (note) box.append(make("p", `help-panel__note${quiet ? " u-visually-hidden" : ""}`, note));
    const press = make(
      "button",
      `btn ${choice.allowed ? "btn--primary" : "btn--outline"} help-panel__button`,
      this.busy ? HELP_PANEL_TEXT.working : HELP_PANEL_TEXT[kind],
    );
    press.type = "button";
    press.disabled = !choice.allowed || this.busy;
    if (choice.allowed) press.addEventListener("click", () => void this.run(kind));
    box.append(whyWrap(press, "help-panel__press"));
    if (!choice.allowed) {
      // Greyed: a tap says why in a bubble (whyBubble.ts; rule 7,
      // notes/decisions/window-layout.md); the line is for a screen reader.
      const why = make("p", "help-panel__reason u-visually-hidden", choice.text);
      box.append(why);
      press.title = choice.text;
    }
    return box;
  }

  private async run(kind: HelpKind): Promise<void> {
    const building = this.building;
    if (!building || this.busy) return;
    this.busy = true;
    this.render();
    try {
      await this.options.onHelp(building, kind);
    } finally {
      this.busy = false;
      this.render();
    }
  }
}

/** "[icon] −6m 30s": one fact as a picture and a number. */
const fact = (icon: "speedup", value: string): HTMLElement => {
  const node = make("span", `help-panel__fact help-panel__fact--${icon}`);
  node.append(gameIcon(icon, { size: 32, decorative: true }), make("span", "help-panel__value", value));
  return node;
};

/** The friends who helped this job, "[friends] 3 / 5" on a bar. */
const helpersBar = (helpers: number): HTMLElement => {
  const node = make("span", "help-panel__helpers");
  node.setAttribute("aria-hidden", "true");
  const bar = make("span", "help-panel__bar");
  bar.style.setProperty("--fill", `${Math.round((100 * Math.min(helpers, HELPERS_PER_JOB)) / HELPERS_PER_JOB)}%`);
  bar.append(make("span", "help-panel__bar-text", `${helpers} / ${HELPERS_PER_JOB}`));
  node.append(gameIcon("friends", { size: 24, decorative: true }), bar);
  return node;
};
