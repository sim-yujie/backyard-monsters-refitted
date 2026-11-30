import type { ClearPickReport, ClearPrize, EventClearView } from "@/api/eventClears";
import { clearEventName, crystalOnly, type CannonOffer } from "@/game/events/clearPicks";
import { CRYSTAL_ICON } from "@/game/events/crystals";
import { SPURTZ_CANNON_LIMIT, SPURTZ_TIER_NAMES, tierOfSpurtzType } from "@/game/yard/spurtzReward";
import { el } from "@/ui/dom";
import { spurtzPictureOf } from "@/ui/eventYards/yardEventUi";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/clearPrize.css";

/**
 * The pick pop-up of a battle event clear's prize (beta 10, owner 30 Nov
 * 2026; `api/eventClears.ts`). Up to three prizes, by the Spurtz Cannons won
 * (two at most; owner: "they can choose to collect another cannon, upgrade
 * their existing cannon, or get the gem"):
 *
 * - none won: a cannon or a crystal;
 * - one won: another cannon, a tier up for it, or a crystal;
 * - two won: a tier up or a crystal; two Black: the crystal alone.
 *
 * "Later" leaves the prize waiting; the Events page offers it again each time
 * it opens.
 *
 * Three looks after neon's design advice (30 Nov 2026), for the owner to pick
 * on the desk ({@link ClearPickLook}):
 * - **A, cards**: the prizes side by side, each with its own button;
 * - **B, choose then take**: tap a prize to see what it does, then Take;
 * - **C, rows**: one row each, the tier step drawn as a jump.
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

/** "Gold Spurtz Cannon" as a card says it: "Gold Spurtz". */
const shortName = (name: string): string => name.replace(/ Cannon$/, "");

/** One prize as every look draws it. */
export interface PrizeCard {
  readonly prize: ClearPrize;
  /** The picture (the new tier's, the new cannon's, the crystal). */
  readonly art: (className: string) => HTMLImageElement;
  /** The cannon type it goes up from, for look C's jump. */
  readonly from?: number;
  readonly name: string;
  readonly tag: string;
  /** Look A and C's button. */
  readonly go: string;
  /** Look B's Take. */
  readonly take: string;
  /** Look B's one line on what it does. */
  readonly line: string;
}

/** The prizes on offer, in the owner's order: another cannon, a tier up, the crystal. */
export const prizeCards = (offer: CannonOffer, crystals: number): PrizeCard[] => {
  const cards: PrizeCard[] = [];
  const { add, upgrade } = offer;
  if (add) {
    const first = offer.cannons.length === 0;
    cards.push({
      prize: "cannon",
      art: (className) => cannonArt(add.type, className),
      name: first ? shortName(add.name) : `+1 ${shortName(add.name)}`,
      tag: `Free Lv 1 · ${offer.cannons.length + 1} of ${SPURTZ_CANNON_LIMIT}`,
      go: first ? "Get cannon" : "Build another",
      take: first ? "Take cannon" : "Build another",
      line: first ? "A Spurtz Cannon: build it free, Build → Defensive." : "A second cannon: build it free, Build → Defensive.",
    });
  }
  if (upgrade) {
    const where = upgrade.placed ? `Lv ${upgrade.placed.level} · same spot` : "Not built yet";
    const fromName = shortName(SPURTZ_TIER_NAMES[upgrade.from - 1]!).replace("Spurtz", "cannon").toLowerCase();
    cards.push({
      prize: "upgrade",
      art: (className) => cannonArt(upgrade.toType, className),
      from: upgrade.fromType,
      name: shortName(upgrade.name),
      tag: upgrade.count > 1 ? "Both cannons" : where,
      go: "Upgrade",
      take: upgrade.to === 3 ? "Take Black" : "Take Gold",
      line: upgrade.placed
        ? `Upgrades your level ${upgrade.placed.level} ${fromName} where it stands.`
        : `Your cannon goes ${upgrade.to === 3 ? "Black" : "Gold"} before you build it.`,
    });
  }
  cards.push({
    prize: "crystal",
    art: crystalArt,
    name: "+1 Crystal",
    tag: `Held: ${crystals}`,
    // A no-break space: "+1" never wraps away from "Take" on a phone's card.
    go: "Take\u00a0+1",
    take: "Take crystal",
    line: `Unlocks a champion ability · Held ${crystals} → ${crystals + 1}`,
  });
  return cards;
};

/** The pills over the prizes: which event, and how many wait. */
const header = (clear: EventClearView, waiting: number): HTMLElement => {
  const head = el("div", "clear-pick__head");
  head.append(el("span", "clear-pick__event", `${clearEventName(clear.event)} cleared`));
  if (waiting > 1) head.append(el("span", "clear-pick__count", `1 of ${waiting}`));
  return head;
};

const artFor = (card: PrizeCard): HTMLImageElement => card.art(card.prize === "crystal" ? "clear-pick__crystal" : "clear-pick__art");

export const openClearPick = (options: ClearPickOptions): Popup => {
  const look = options.look ?? clearPickLook();
  const { offer, clear, waiting } = options;
  const only = crystalOnly(offer);
  const cards = prizeCards(offer, options.crystals);
  const popup = new Popup({
    title: look === "B" && !only ? "Choose your prize" : "Event prize",
    className: [
      "clear-pick",
      `clear-pick--${look.toLowerCase()}`,
      `clear-pick--${cards.length === 3 ? "three" : "two"}`,
      ...(only ? ["clear-pick--crystal-only"] : []),
    ].join(" "),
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
    const titles: Record<ClearPrize, string> = { cannon: "Cannon won", upgrade: "Cannon upgraded", crystal: "Crystal earned" };
    popup.setTitle(titles[outcome.report.prize]);
    popup.setContent(confirmation(outcome.report, options, waiting - 1, () => popup.close()));
  };
  const later = button("Later", "clear-pick__later", () => popup.close());
  const take = (words: string, prize: ClearPrize): HTMLButtonElement => {
    const one = button(words, `btn--primary clear-pick__take clear-pick__take--${prize}`, () => void pick(prize));
    buttons.push(one);
    return one;
  };

  const body = el("div", "clear-pick__body");
  body.append(header(clear, waiting));

  if (only) {
    const card = el("div", "clear-pick__card clear-pick__card--crystal clear-pick__card--solo");
    card.append(
      crystalArt("clear-pick__crystal"),
      el("strong", "clear-pick__name", "+1 Crystal"),
      el("span", "clear-pick__tag", `Held: ${options.crystals}`),
      el("span", "clear-pick__note", "Both your Spurtz Cannons are Black: every clear gives a crystal."),
    );
    const row = el("div", "clear-pick__actions");
    row.append(later, take("Take crystal", "crystal"));
    body.append(card, row, note);
  } else if (look === "A") {
    const grid = el("div", "clear-pick__cards");
    for (const card of cards) {
      const box = el("div", `clear-pick__card clear-pick__card--${card.prize}`);
      box.append(artFor(card), el("strong", "clear-pick__name", card.name), el("span", "clear-pick__tag", card.tag), take(card.go, card.prize));
      grid.append(box);
    }
    const row = el("div", "clear-pick__actions clear-pick__actions--later");
    row.append(later);
    body.append(grid, row, note);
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
    for (const card of cards) {
      const tile = el("button", `clear-pick__tile clear-pick__tile--${card.prize}`);
      tile.type = "button";
      tile.setAttribute("aria-pressed", "false");
      tile.append(artFor(card), el("strong", "clear-pick__name", card.name));
      if (card.prize === "upgrade" && offer.upgrade) {
        const pips = el("span", "clear-pick__pips");
        pips.setAttribute("aria-label", `Tier ${offer.upgrade.to} of 3`);
        for (let at = 1; at <= 3; at++) pips.append(el("span", `clear-pick__pip${at <= offer.upgrade.to ? " clear-pick__pip--on" : ""}`));
        tile.append(pips);
      } else tile.append(el("span", "clear-pick__tag", card.tag));
      tile.addEventListener("click", () => {
        if (busy) return;
        chosen = card.prize;
        for (const other of tiles.querySelectorAll<HTMLButtonElement>(".clear-pick__tile")) {
          other.setAttribute("aria-pressed", String(other === tile));
        }
        readout.textContent = card.line;
        go.textContent = card.take;
        go.disabled = false;
      });
      buttons.push(tile);
      tiles.append(tile);
    }
    const row = el("div", "clear-pick__actions");
    row.append(later, go);
    body.append(tiles, readout, row, note);
  } else {
    const rows = el("div", "clear-pick__rows");
    for (const card of cards) {
      const row = el("div", `clear-pick__row clear-pick__row--${card.prize}`);
      const jump = el("div", "clear-pick__jump");
      if (card.from !== undefined) jump.append(cannonArt(card.from, "clear-pick__art clear-pick__art--from"), el("span", "clear-pick__arrow", "→"));
      jump.append(artFor(card));
      const words = el("div", "clear-pick__words");
      words.append(
        el("strong", "clear-pick__name", card.name),
        el("span", "clear-pick__tag", card.prize === "crystal" ? `Held: ${options.crystals} → ${options.crystals + 1}` : card.tag),
      );
      row.append(jump, words, take(card.go, card.prize));
      rows.append(row);
    }
    const row = el("div", "clear-pick__actions clear-pick__actions--later");
    row.append(later);
    body.append(rows, row, note);
  }

  popup.setContent(body).mount(options.container);
  return popup;
};

/** What came: the new or raised cannon, or the crystal, and what to do next. */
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
  if (report.prize !== "crystal" && report.cannon !== null) {
    const name = SPURTZ_TIER_NAMES[tierOfSpurtzType(report.cannon) - 1] ?? "Spurtz Cannon";
    // A raised cannon standing in the yard turned in place; any other waits to be built.
    const standing = report.prize === "upgrade" && report.upgraded.length > 0 ? options.offer.upgrade?.placed : null;
    body.append(
      cannonArt(report.cannon, "clear-pick__art clear-pick__art--big"),
      el("strong", "clear-pick__name", name),
      el("span", "clear-pick__tag", standing ? `Lv ${standing.level} · kept its spot` : "Free Lv 1 · Build → Defensive"),
    );
    if (standing) row.append(button("OK", next ? "clear-pick__later" : "btn--primary", close));
    else {
      const type = report.cannon;
      row.append(
        button("Later", "clear-pick__later", close),
        button("Build now", next ? "" : "btn--primary", () => {
          close();
          options.onBuild(type);
        }),
      );
    }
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
