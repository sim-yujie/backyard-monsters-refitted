import type { ClearPickReport, ClearPrize, EventClearView, UpgradeTarget } from "@/api/eventClears";
import { clearEventName, type CannonCard, type CannonOffer } from "@/game/events/clearPicks";
import { SPURTZ_TIER_NAMES, spurtzTypeForTier, tierOfSpurtzType } from "@/game/yard/spurtzReward";
import { el } from "@/ui/dom";
import { crystalArt } from "@/ui/events/crystalArt";
import { spurtzPictureIsFlash, spurtzPictureOf } from "@/ui/eventYards/yardEventUi";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/clearPrize.css";

/**
 * The pick pop-up of a battle event clear's prize (beta 10, owner 30 Nov
 * 2026; `api/eventClears.ts`): neon's look B, "choose then claim", which the
 * owner picked. Always three cards (owner): cannon 1, cannon 2, the crystal.
 *
 * - No cannon yet: build a cannon; the 2nd cannon's card waits for the first.
 * - One cannon: upgrade it (its next tier); build another (plain).
 * - Two cannons: upgrade cannon 1, or cannon 2 (the player picks which).
 * - A Black cannon's card shows but cannot be picked; two Black leave the
 *   crystal alone.
 *
 * Tap a card to see what it does, then Claim. "Later" leaves the prize
 * waiting; the Events page offers it again each time it opens. After the
 * claim the same window says what came, with Build now (a cannon still to
 * build), Spend now (a crystal a champion can take) and Next prize when more
 * wait.
 */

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
  readonly onPick: (prize: ClearPrize, target?: UpgradeTarget) => Promise<ClearPickOutcome>;
  /** Opens the build menu on a cannon still to build. */
  readonly onBuild: (type: number) => void;
  /** Opens the Abilities view. */
  readonly onSpend: () => void;
  /** Opens the next waiting prize, when more wait. */
  readonly onNext?: () => void;
  readonly onClose?: () => void;
}

const cannonArt = (type: number, className: string): HTMLImageElement => {
  const image = el("img", className);
  image.src = spurtzPictureOf(type);
  // Classic's cannon is Flash's build button on white: a small rounded card on the steel (ui.css `.flash-card`).
  image.classList.toggle("flash-card", spurtzPictureIsFlash());
  image.alt = "";
  return image;
};

const button = (words: string, className: string, onClick: () => void): HTMLButtonElement => {
  const element = el("button", `btn ${className}`, words);
  element.type = "button";
  element.addEventListener("click", onClick);
  return element;
};

/** A tier's short word: Plain, Gold, Black. */
const TIER_WORDS = ["Plain", "Gold", "Black"] as const;
const tierWord = (tier: number): string => TIER_WORDS[tier - 1] ?? "Plain";
/** A tier in a sentence: "plain" is a plain word, Gold and Black are the tiers' names. */
const tierInLine = (tier: number): string => (tier <= 1 ? "plain" : tierWord(tier));

/** "Gold Spurtz Cannon" as a card says it: "Gold Spurtz". */
const shortName = (name: string): string => name.replace(/ Cannon$/, "");

/** One card as the pop-up draws it. */
export interface PrizeCard {
  readonly key: string;
  readonly prize: ClearPrize | null;
  readonly target?: UpgradeTarget;
  /** Not selectable (a Black cannon, the 2nd cannon before the first). */
  readonly disabled: boolean;
  /** The small label over it: "Cannon 1", "Cannon 2", "Crystal". */
  readonly label: string;
  readonly art: (className: string) => HTMLElement;
  readonly name: string;
  readonly tag: string;
  /** Words before the tag a phone leaves out ("Upgrade · "): its picture shows the step. */
  readonly tagLead?: string;
  /** A pill before the tag on a card that cannot be picked ("MAX" on a Black cannon). */
  readonly badge?: string;
  /** The one line under the cards when it is chosen. */
  readonly line: string;
}

/** The card for cannon `index + 1`. */
const cannonCardOf = (card: CannonCard, index: number): PrizeCard => {
  const label = `Cannon ${index + 1}`;
  switch (card.kind) {
    case "build":
      return {
        key: `build-${index}`,
        prize: "cannon",
        disabled: false,
        label,
        art: (className) => cannonArt(card.type, className),
        name: card.nth === 1 ? "Spurtz Cannon" : "+1 Spurtz",
        tag: "New, free",
        line: card.nth === 1 ? "A Spurtz Cannon: build it free, Build → Defensive." : "A second cannon: build it free, Build → Defensive.",
      };
    case "upgrade": {
      const fromType = spurtzTypeForTier(card.from)!;
      const toType = spurtzTypeForTier(card.to)!;
      return {
        key: `upgrade-${card.slot}`,
        prize: "upgrade",
        target: { slot: card.slot, ...(card.building ? { cannon: card.building.id } : {}) },
        disabled: false,
        label,
        art: (className) => {
          const jump = el("span", "clear-pick__jump");
          jump.append(cannonArt(fromType, `${className} clear-pick__art--from`), el("span", "clear-pick__arrow", "→"), cannonArt(toType, className));
          return jump;
        },
        name: shortName(SPURTZ_TIER_NAMES[card.to - 1]!),
        tag: `${tierWord(card.from)}\u00a0→\u00a0${tierWord(card.to)}`,
        line: card.building
          ? `Your ${tierInLine(card.from)} cannon turns ${tierWord(card.to)} where it stands.`
          : `Your ${tierInLine(card.from)} cannon turns ${tierWord(card.to)} before you build it.`,
      };
    }
    case "top":
      return {
        key: `top-${card.slot}`,
        prize: null,
        disabled: true,
        label,
        art: (className) => cannonArt(spurtzTypeForTier(3)!, className),
        name: "Black Spurtz",
        tag: "Top tier",
        badge: "MAX",
        line: "",
      };
    case "needsFirst":
      return {
        key: "needs-first",
        prize: null,
        disabled: true,
        label,
        art: (className) => cannonArt(spurtzTypeForTier(1)!, `${className} clear-pick__art--ghost`),
        name: "2nd cannon",
        tag: "After the 1st",
        line: "",
      };
  }
};

/** The three cards, cannon 1, cannon 2 and the crystal. */
export const prizeCards = (offer: CannonOffer, crystals: number): PrizeCard[] => [
  ...offer.cards.map(cannonCardOf),
  {
    key: "crystal",
    prize: "crystal",
    disabled: false,
    label: "Crystal",
    art: crystalArt,
    name: "+1 Crystal",
    tag: `Held: ${crystals}`,
    line: `Unlocks a champion ability · Held ${crystals} → ${crystals + 1}`,
  },
];

/** The pills over the prizes: which event, and how many wait. */
const header = (clear: EventClearView, waiting: number): HTMLElement => {
  const head = el("div", "clear-pick__head");
  head.append(el("span", "clear-pick__event", `${clearEventName(clear.event)} cleared`));
  if (waiting > 1) head.append(el("span", "clear-pick__count", `Prize 1 of ${waiting}`));
  return head;
};

export const openClearPick = (options: ClearPickOptions): Popup => {
  const { offer, clear, waiting } = options;
  const cards = prizeCards(offer, options.crystals);
  const popup = new Popup({
    title: "Choose your prize",
    // `kit win-prize`: the junkyard kit (kit.css, kit-popups.css; window roll-out batch 8).
    className: "clear-pick kit win-prize",
    ...(options.onClose ? { onClose: options.onClose } : {}),
  });
  const note = el("p", "clear-pick__refusal");
  note.hidden = true;
  let busy = false;
  let chosen: PrizeCard | null = null;

  const tiles = el("div", "clear-pick__tiles");
  const readout = el("p", "clear-pick__readout", "Pick a prize to see what it does.");
  const claim = button("Claim", "btn--primary clear-pick__take", () => {
    if (chosen?.prize) void pick(chosen);
  });
  claim.disabled = true;
  const tileButtons: HTMLButtonElement[] = [];

  const pick = async (card: PrizeCard): Promise<void> => {
    if (busy || !card.prize) return;
    busy = true;
    claim.disabled = true;
    for (const one of tileButtons) one.disabled = true;
    note.hidden = true;
    const outcome = await options.onPick(card.prize, card.target);
    busy = false;
    if (!outcome.ok) {
      note.textContent = outcome.message;
      note.hidden = false;
      claim.disabled = false;
      tileButtons.forEach((one, index) => (one.disabled = cards[index]!.disabled));
      return;
    }
    const titles: Record<ClearPrize, string> = { cannon: "Cannon won", upgrade: "Cannon upgraded", crystal: "Crystal earned" };
    popup.setTitle(titles[outcome.report.prize]);
    popup.setContent(confirmation(outcome.report, options, waiting - 1, () => popup.close()));
  };

  for (const card of cards) {
    const tile = el("button", `clear-pick__tile clear-pick__tile--${card.key}${card.disabled ? " clear-pick__tile--off" : ""}`);
    tile.type = "button";
    tile.disabled = card.disabled;
    tile.setAttribute("aria-pressed", "false");
    tile.setAttribute("aria-label", `${card.label}: ${card.name}, ${card.tagLead ?? ""}${card.tag}`);
    tile.append(
      el("span", "clear-pick__label", card.label),
      card.art(card.prize === "crystal" ? "clear-pick__crystal" : "clear-pick__art"),
      el("strong", "clear-pick__name", card.name),
    );
    const tag = el("span", "clear-pick__tag");
    // "MAX" as a pill in the tag line, clear of the "Cannon 1" label (neon r2).
    if (card.badge) tag.append(el("span", "clear-pick__badge", card.badge), " ");
    if (card.tagLead) tag.append(el("span", "clear-pick__tag-lead", card.tagLead));
    tag.append(card.tag);
    tile.append(tag);
    tile.addEventListener("click", () => {
      if (busy || card.disabled) return;
      chosen = card;
      for (const other of tileButtons) other.setAttribute("aria-pressed", String(other === tile));
      readout.textContent = card.line;
      claim.disabled = false;
    });
    tileButtons.push(tile);
    tiles.append(tile);
  }

  const body = el("div", "clear-pick__body");
  const row = el("div", "clear-pick__actions");
  row.append(button("Later", "clear-pick__later", () => popup.close()), claim);
  body.append(header(clear, waiting), tiles, readout, row, note);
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
    const raised = options.offer.cards.find(
      (card) => card.kind === "upgrade" && card.building !== null && report.upgraded.includes(String(card.building.id)),
    );
    const standing = raised?.kind === "upgrade" ? raised.building : null;
    body.append(
      cannonArt(report.cannon, "clear-pick__art clear-pick__art--big"),
      el("strong", "clear-pick__name", name),
      el("span", "clear-pick__tag", standing ? "Kept its spot" : "Free · Build → Defensive"),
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
