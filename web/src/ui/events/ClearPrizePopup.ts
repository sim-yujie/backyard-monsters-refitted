import type { ClearPickReport, ClearPrize, EventClearView } from "@/api/eventClears";
import { clearEventName, type CannonOffer } from "@/game/events/clearPicks";
import { CRYSTAL_ICON } from "@/game/events/crystals";
import { SPURTZ_TIER_NAMES, spurtzTypeForTier } from "@/game/yard/spurtzReward";
import { el } from "@/ui/dom";
import { spurtzPictureOf } from "@/ui/eventYards/yardEventUi";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/clearPrize.css";

/**
 * The pick pop-up of a battle event clear's prize (beta 10, owner 30 Nov
 * 2026; `api/eventClears.ts`): the Spurtz Cannon's next tier or one champion
 * crystal, and once the cannon is Black the crystal alone. "Later" leaves the
 * prize waiting; the Events page offers it again each time it opens.
 *
 * Three looks after neon's design advice (30 Nov 2026), for the owner to pick
 * on the desk ({@link ClearPickLook}):
 * - **A, twin cards**: the two prizes side by side, each with its own button;
 * - **B, choose then take**: tap a prize to see what it does, then Take;
 * - **C, before and after rows**: the cannon's tier step drawn as a jump, the
 *   crystal under it, each row with its button.
 * After the pick the same window says what came, with Build now (a cannon
 * still to build), Spend now (a crystal a champion can take) and Next prize
 * when more wait.
 */

export type ClearPickLook = "A" | "B" | "C";

/** The look in use until the owner picks one (neon's recommendation). */
export const DEFAULT_CLEAR_PICK_LOOK: ClearPickLook = "B";

/** The look: `?clearlook=A|B|C` on a development page (the desk's pictures), else the default. */
export const clearPickLook = (): ClearPickLook => {
  if (!import.meta.env.DEV || typeof location === "undefined") return DEFAULT_CLEAR_PICK_LOOK;
  const asked = new URLSearchParams(location.search).get("clearlook")?.toUpperCase();
  return asked === "A" || asked === "B" || asked === "C" ? asked : DEFAULT_CLEAR_PICK_LOOK;
};

export type ClearPickOutcome = { ok: true; report: ClearPickReport } | { ok: false; message: string };

export interface ClearPickOptions {
  readonly container: HTMLElement;
  /** The clear whose prize this picks. */
  readonly clear: EventClearView;
  /** How many prizes wait, this one included. */
  readonly waiting: number;
  readonly offer: CannonOffer;
  /** Crystals held now. */
  readonly crystals: number;
  /** Whether an owned champion can take a crystal now (Spend now). */
  readonly canSpend: boolean;
  readonly look?: ClearPickLook;
  readonly onPick: (prize: ClearPrize) => Promise<ClearPickOutcome>;
  /** Opens the build menu on a cannon still to build. */
  readonly onBuild: (type: number) => void;
  /** Opens the Abilities view. */
  readonly onSpend: () => void;
  /** Opens the next waiting prize, when more wait. */
  readonly onNext?: () => void;
  readonly onClose?: () => void;
}

const BASE = import.meta.env.BASE_URL;
const crystalArt = (className: string): HTMLImageElement => {
  const image = el("img", className);
  image.src = `${BASE}${CRYSTAL_ICON.slice(1)}`;
  image.alt = "";
  return image;
};

const cannonArt = (type: number, className: string): HTMLImageElement => {
  const image = el("img", className);
  image.src = spurtzPictureOf(type);
  image.alt = "";
  return image;
};

const button = (words: string, className: string, onClick: () => void): HTMLButtonElement => {
  const element = el("button", `btn ${className}`, words);
  element.type = "button";
  element.addEventListener("click", onClick);
  return element;
};

/** The short words under the cannon: what happens to the one in the yard. */
const cannonTag = (offer: CannonOffer): string =>
  offer.placed ? `Lv ${offer.placed.level} · same spot` : "Free Lv 1 · Build";

/** What the cannon does, in one line (look B's readout). */
const cannonLine = (offer: CannonOffer): string =>
  offer.placed ? `Upgrades your level ${offer.placed.level} cannon where it stands.` : "Build it free: Build → Defensive.";

/** Look B's Take for the cannon, short enough for a phone: "Take cannon", "Take Gold", "Take Black". */
const takeCannonWords = (tier: number): string => (tier === 2 ? "Take Gold" : tier === 3 ? "Take Black" : "Take cannon");

/** "Gold Spurtz Cannon" as a tile says it: "Gold Spurtz". */
const shortName = (name: string): string => name.replace(/ Cannon$/, "");

const crystalLine = (crystals: number): string => `Unlocks a champion ability · Held ${crystals} → ${crystals + 1}`;

/** The pills over the prizes: which event, and how many wait. */
const header = (clear: EventClearView, waiting: number): HTMLElement => {
  const head = el("div", "clear-pick__head");
  head.append(el("span", "clear-pick__event", `${clearEventName(clear.event)} cleared`));
  if (waiting > 1) head.append(el("span", "clear-pick__count", `1 of ${waiting}`));
  return head;
};

export const openClearPick = (options: ClearPickOptions): Popup => {
  const look = options.look ?? clearPickLook();
  const { offer, clear, waiting } = options;
  const blackOnly = offer.next === null;
  const popup = new Popup({
    title: look === "B" && !blackOnly ? "Choose your prize" : "Event prize",
    className: `clear-pick clear-pick--${look.toLowerCase()}${blackOnly ? " clear-pick--crystal-only" : ""}`,
    ...(options.onClose ? { onClose: options.onClose } : {}),
  });
  const note = el("p", "clear-pick__refusal");
  note.hidden = true;
  const buttons: HTMLButtonElement[] = [];
  let busy = false;

  const pick = async (prize: ClearPrize): Promise<void> => {
    if (busy) return;
    busy = true;
    for (const one of buttons) one.disabled = true;
    note.hidden = true;
    const outcome = await options.onPick(prize);
    busy = false;
    if (!outcome.ok) {
      note.textContent = outcome.message;
      note.hidden = false;
      for (const one of buttons) one.disabled = false;
      return;
    }
    popup.setTitle(outcome.report.prize === "cannon" ? "Cannon upgraded" : "Crystal earned");
    popup.setContent(confirmation(outcome.report, options, waiting - 1, () => popup.close()));
  };
  const later = button("Later", "clear-pick__later", () => popup.close());
  const take = (words: string, prize: ClearPrize, className = "btn--primary"): HTMLButtonElement => {
    const one = button(words, `${className} clear-pick__take`, () => void pick(prize));
    buttons.push(one);
    return one;
  };

  const body = el("div", "clear-pick__body");
  body.append(header(clear, waiting));

  if (blackOnly) {
    const card = el("div", "clear-pick__card clear-pick__card--crystal clear-pick__card--solo");
    card.append(
      crystalArt("clear-pick__crystal"),
      el("strong", "clear-pick__name", "+1 Crystal"),
      el("span", "clear-pick__tag", `Held: ${options.crystals}`),
      el("span", "clear-pick__note", "Your Spurtz Cannon is Black: every clear gives a crystal."),
    );
    const row = el("div", "clear-pick__actions");
    row.append(later, take("Take crystal", "crystal"));
    body.append(card, row, note);
  } else if (look === "A") {
    const cards = el("div", "clear-pick__cards");
    const cannon = el("div", "clear-pick__card clear-pick__card--cannon");
    cannon.append(
      cannonArt(offer.nextType!, "clear-pick__art"),
      el("strong", "clear-pick__name", shortName(offer.nextName!)),
      el("span", "clear-pick__tag", cannonTag(offer)),
      take(offer.placed ? "Upgrade" : "Unlock", "cannon"),
    );
    const crystal = el("div", "clear-pick__card clear-pick__card--crystal");
    crystal.append(
      crystalArt("clear-pick__crystal"),
      el("strong", "clear-pick__name", "+1 Crystal"),
      el("span", "clear-pick__tag", `Held: ${options.crystals}`),
      take("Take +1", "crystal"),
    );
    cards.append(cannon, crystal);
    const row = el("div", "clear-pick__actions clear-pick__actions--later");
    row.append(later);
    body.append(cards, row, note);
  } else if (look === "B") {
    const tiles = el("div", "clear-pick__tiles");
    const readout = el("p", "clear-pick__readout", "Tap a prize to see what it does.");
    let chosen: ClearPrize | null = null;
    // One button takes whichever tile is chosen; none until one is.
    const go = button("Pick one", "btn--primary clear-pick__take", () => {
      if (chosen) void pick(chosen);
    });
    go.disabled = true;
    buttons.push(go);
    const tile = (prize: ClearPrize, ...parts: HTMLElement[]): HTMLButtonElement => {
      const one = el("button", `clear-pick__tile clear-pick__tile--${prize}`);
      one.type = "button";
      one.setAttribute("aria-pressed", "false");
      one.append(...parts);
      one.addEventListener("click", () => {
        if (busy) return;
        chosen = prize;
        for (const other of tiles.querySelectorAll<HTMLButtonElement>(".clear-pick__tile")) {
          other.setAttribute("aria-pressed", String(other === one));
        }
        readout.textContent = prize === "cannon" ? cannonLine(offer) : crystalLine(options.crystals);
        go.textContent = prize === "cannon" ? takeCannonWords(offer.next!) : "Take crystal";
        go.disabled = false;
      });
      buttons.push(one);
      return one;
    };
    const pips = el("span", "clear-pick__pips");
    pips.setAttribute("aria-label", `Tier ${offer.next} of 3`);
    for (let at = 1; at <= 3; at++) pips.append(el("span", `clear-pick__pip${at <= offer.next! ? " clear-pick__pip--on" : ""}`));
    tiles.append(
      tile("cannon", cannonArt(offer.nextType!, "clear-pick__art"), el("strong", "clear-pick__name", shortName(offer.nextName!)), pips),
      tile(
        "crystal",
        crystalArt("clear-pick__crystal"),
        el("strong", "clear-pick__name", "+1 Crystal"),
        el("span", "clear-pick__tag", `Held: ${options.crystals}`),
      ),
    );
    const row = el("div", "clear-pick__actions");
    row.append(later, go);
    body.append(tiles, readout, row, note);
  } else {
    const rows = el("div", "clear-pick__rows");
    const cannon = el("div", "clear-pick__row clear-pick__row--cannon");
    const jump = el("div", "clear-pick__jump");
    const fromType = offer.tier > 0 ? spurtzTypeForTier(offer.tier) : null;
    if (fromType !== null) jump.append(cannonArt(fromType, "clear-pick__art clear-pick__art--from"), el("span", "clear-pick__arrow", "→"));
    jump.append(cannonArt(offer.nextType!, "clear-pick__art"));
    const cannonWords = el("div", "clear-pick__words");
    cannonWords.append(el("strong", "clear-pick__name", shortName(offer.nextName!)), el("span", "clear-pick__tag", cannonTag(offer)));
    cannon.append(jump, cannonWords, take(offer.placed ? "Upgrade" : "Unlock", "cannon"));
    const crystal = el("div", "clear-pick__row clear-pick__row--crystal");
    const crystalWords = el("div", "clear-pick__words");
    crystalWords.append(
      el("strong", "clear-pick__name", "+1 Crystal"),
      el("span", "clear-pick__tag", `Held: ${options.crystals} → ${options.crystals + 1}`),
    );
    const crystalJump = el("div", "clear-pick__jump");
    crystalJump.append(crystalArt("clear-pick__crystal"));
    crystal.append(crystalJump, crystalWords, take("Take +1", "crystal"));
    rows.append(cannon, crystal);
    const row = el("div", "clear-pick__actions clear-pick__actions--later");
    row.append(later);
    body.append(rows, row, note);
  }

  popup.setContent(body).mount(options.container);
  return popup;
};

/** What came: the new cannon or the crystal, and what to do next. */
const confirmation = (report: ClearPickReport, options: ClearPickOptions, left: number, close: () => void): HTMLElement => {
  const body = el("div", "clear-pick__body clear-pick__done");
  const row = el("div", "clear-pick__actions");
  const next =
    left > 0 && options.onNext
      ? button(`Next prize (${left})`, "btn--primary clear-pick__next", () => {
          close();
          options.onNext!();
        })
      : null;
  if (report.prize === "cannon" && report.cannon !== null) {
    const name = SPURTZ_TIER_NAMES[report.tier - 1] ?? "Spurtz Cannon";
    const standing = options.offer.placed;
    body.append(
      cannonArt(report.cannon, "clear-pick__art clear-pick__art--big"),
      el("strong", "clear-pick__name", name),
      el("span", "clear-pick__tag", standing ? `Lv ${standing.level} · kept its spot` : "Free Lv 1 · Build → Defensive"),
    );
    if (!standing) {
      const type = report.cannon;
      row.append(
        button("Later", "clear-pick__later", close),
        button("Build now", next ? "" : "btn--primary", () => {
          close();
          options.onBuild(type);
        }),
      );
    } else row.append(button("OK", next ? "clear-pick__later" : "btn--primary", close));
  } else {
    body.append(
      crystalArt("clear-pick__crystal clear-pick__crystal--big"),
      el("strong", "clear-pick__name", "+1 Crystal"),
      el("span", "clear-pick__tag", `You hold ${report.crystals}.`),
    );
    if (options.canSpend) {
      row.append(
        button("Later", "clear-pick__later", close),
        button("Spend now", next ? "" : "btn--primary", () => {
          close();
          options.onSpend();
        }),
      );
    } else row.append(button("OK", next ? "clear-pick__later" : "btn--primary", close));
  }
  if (next) row.append(next);
  body.append(row);
  return body;
};
