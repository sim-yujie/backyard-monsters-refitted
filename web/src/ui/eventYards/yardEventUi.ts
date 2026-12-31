import type { EventYardLanded, EventYards, EventYardView, YardEventKey, YardPrizeView } from "@/api/eventYards";
import { artUrl } from "@/artUrl";
import { classicLook } from "@/game/classicLook";
import { buildPicture, buttonUrl } from "@/game/yard/buildButtonArt";
import { BLACK_SPURTZ_TYPE, GOLD_SPURTZ_TYPE, SPURTZ_TYPE } from "@/game/yard/spurtzReward";
import { formatAmount, formatCountdown } from "@/ui/format";
import { coinAmount, coinWords } from "@/ui/events/coinUi";
import { el } from "@/ui/dom";
import { gameIcon } from "@/ui/gameIcon";
import { lockArt } from "@/ui/lockArt";
import { Popup } from "@/ui/Popup";
import { mistPercent } from "@/game/attack/mistText";
import { brukkargPowersOf, COPY_ROOT_TOWERS, MIST_SECONDS, ROOT_TOWER_NAME } from "@/game/combat/rules/brukkarg";
import "@/ui/styles/eventYards.css";
import "@/ui/styles/kit-modes.css";

/**
 * The Brukkarg attack events' screens (beta 10): the Events card's yard
 * track and "next yard" box with Attack, the box under an attack's result,
 * and the prize pop-up at home. Short words, icons over words (owner);
 * layout after neon's direction A (27 Nov 2026): the track on top, then one
 * inset box like the Krallen Hunt's tiers holding the next yard, its prize
 * and Attack.
 */

const TOTAL_YARDS = { carnage: 10, brukwar: 5 } as const;

/** The event's own yards, without Brukkarg War's optional bonus ones. */
export const ownYards = (yards: Pick<EventYards, "yards">): EventYardView[] => yards.yards.filter((yard) => !yard.bonus);

/** "Yard 3 of 10"; Brukkarg War's last says it is the copy of your yard; "Bonus 1" for a bonus yard. */
export const yardName = (yard: Pick<EventYardView, "index" | "copy" | "bonus">, total: number): string =>
  yard.bonus ? `Bonus ${yard.bonus}` : yard.copy ? `Yard ${yard.index} of ${total}: copy of your yard` : `Yard ${yard.index} of ${total}`;

/** Each Spurtz Cannon tier's art folder under `/assets/buildings/` (the Gold one's art: feat/gold-cannon-art). */
const SPURTZ_FOLDERS: Readonly<Record<number, string>> = {
  [SPURTZ_TYPE]: "spurtztower",
  [GOLD_SPURTZ_TYPE]: "goldspurtztower",
  [BLACK_SPURTZ_TYPE]: "blackspurtztower",
};

/**
 * A Spurtz Cannon's picture, plain, Gold or Black: its build button in the
 * Classic look, the Modern tower otherwise.
 */
/** True when {@link spurtzPictureOf} is Flash's build button (on white), so the window shows it as a card. */
export const spurtzPictureIsFlash = (): boolean => classicLook();

/**
 * Flash's build buttons are painted on white: on the steel windows (both
 * looks since 17 Dec 2026) they show as a small rounded card (`.flash-card`,
 * ui.css) rather than a white box. Modern pictures stand on their own.
 */
const markFlash = (img: HTMLImageElement, flash: boolean): HTMLImageElement => {
  img.classList.toggle("flash-card", flash);
  return img;
};

export const spurtzPictureOf = (type: number): string =>
  classicLook()
    ? buttonUrl(type)
    : artUrl(`/assets/buildings/${SPURTZ_FOLDERS[type] ?? "spurtztower"}/top.t1@2x.webp`);

/** A prize's name in words: "Carnage trophy", "Pick a prize" (a clear). */
export const prizeName = (prize: YardPrizeView): string | null => {
  if (prize.decoration) return "Carnage trophy";
  if (prize.clear) return "Pick a prize";
  return null;
};

/** The prize as small pictures and words. */
export const prizeChips = (prize: YardPrizeView, size: 16 | 24 | 32 = 24): HTMLElement => {
  const chips = el("span", "yard-prize");
  if (prize.glimmers) {
    const coins = coinAmount(`+${prize.glimmers}`, { size });
    coins.setAttribute("aria-label", coinWords(prize.glimmers));
    chips.append(coins);
  }
  if (prize.decoration) {
    const img = el("img", "yard-prize__building");
    const picture = buildPicture(prize.decoration);
    img.src = picture.url;
    markFlash(img, !picture.modern);
    img.alt = "";
    chips.append(img, el("span", "yard-prize__name", prizeName(prize) ?? ""));
  }
  // The clear (Brukkarg War's 5th yard): the cannon's next tier or a crystal, picked after.
  if (prize.clear) {
    chips.append(gameIcon("gift", { size, decorative: true, className: "yard-prize__gift" }), el("span", "yard-prize__name", "Cannon or crystal"));
  }
  return chips;
};

/** The next prize the player can win, or null when all are won. */
export const nextPrize = (yards: EventYards): YardPrizeView | null =>
  yards.prizes.find((prize) => prize.yards > yards.beaten) ?? null;

/** The yard track: one tile per yard, wrecked, next or still to come; five to a row. */
const track = (yards: EventYards): HTMLElement => {
  const own = ownYards(yards);
  const total = own.length;
  const list = el("ol", "yard-track");
  list.setAttribute("aria-label", `${own.filter((yard) => yard.destroyed).length} of ${total} yards wrecked`);
  for (const yard of own) {
    const state = yard.destroyed ? "won" : yard.next ? "next" : "ahead";
    const item = el("li", `yard-track__yard yard-track__yard--${state}`);
    item.title = `${yardName(yard, total)}${yard.destroyed ? ": wrecked" : ""}`;
    if (yard.destroyed) item.append(el("span", "yard-track__check", "✓"));
    // "5 · Final": the copy of your own yard is the last of the 5 (astra r1: "Copy" read as a copy button; r2:
    // "5 · Copy" still read as an instruction). The Next box names it "copy of your yard".
    item.append(el("span", "yard-track__number", yard.copy && !yard.destroyed ? `${yard.index} · Final` : String(yard.index)));
    const prize = yards.prizes.find((one) => one.yards === yard.index);
    if (prize && !yard.destroyed && (prize.clear || prize.decoration)) {
      item.append(gameIcon("gift", { size: 16, decorative: true, className: "yard-track__gift" }));
    }
    list.append(item);
  }
  return list;
};

/**
 * Brukkarg War's bonus yards under its own five: a row of their own, each
 * with what it pays, grey and locked until the fifth yard falls, then gold as
 * Wild Monster Invasion's bonus waves are.
 */
const bonusTrack = (yards: EventYards): HTMLElement[] => {
  const bonus = yards.yards.filter((yard) => yard.bonus);
  if (bonus.length === 0) return [];
  const open = ownYards(yards).every((yard) => yard.destroyed);
  const head = el("p", "yard-track__head", open ? "Bonus yards · optional" : "Bonus yards · optional, open after yard 5");
  const list = el("ol", "yard-track yard-track--bonus");
  list.setAttribute("aria-label", `Bonus yards: ${bonus.filter((yard) => yard.destroyed).length} of ${bonus.length} wrecked`);
  for (const yard of bonus) {
    const state = yard.destroyed ? "won" : yard.next ? "next" : "ahead";
    const item = el("li", `yard-track__yard yard-track__yard--${state}`);
    item.title = `${yardName(yard, bonus.length)}${yard.destroyed ? ": wrecked" : yard.next ? "" : ": locked"}`;
    if (yard.destroyed) item.append(el("span", "yard-track__check", "✓"));
    else if (!yard.next) item.append(lockArt(14, "yard-track__lock"));
    item.append(el("span", "yard-track__number", yardName(yard, bonus.length)));
    const prize = yards.prizes.find((one) => one.yards === yard.index);
    if (prize && !yard.destroyed) item.append(prizeChips(prize, 16));
    list.append(item);
  }
  return [head, list];
};

export interface YardCardOptions {
  readonly yards: EventYards;
  readonly now: number;
  /** Starts the attack; returns why it cannot, or null. */
  readonly onAttack: (yard: EventYardView) => string | null;
  /** Opens the event's leaderboard (Brukkarg War); absent, no button. */
  readonly onBoard?: () => void;
  /** False when the score line is drawn above the wave part instead (`eventYards.ts`). */
  readonly scoreInBody?: boolean;
}

/** A yard's poison mist in a few words. */
const mistNote = (baseid: string): string =>
  `Mist: ${mistPercent(brukkargPowersOf(baseid)?.mist ?? 0)}% health lost every ${MIST_SECONDS} seconds.`;

/** Brukkarg War's top score: 25 waves and 5 yards (Flash's 5,025). */
export const BRUKWAR_MAX_SCORE = 5_025;
/** The top with the 3 bonus yards: shown only once one is wrecked, so 5 of 5 never looks unfinished (neon r1). */
export const BRUKWAR_BONUS_MAX_SCORE = 8_025;

/** "25 waves × 1 + 3 yards × 1,000": the score taken apart (Flash's 1 a wave, 1,000 a yard). */
export const scoreSum = (score: number, yardsWrecked: number): string => {
  const waves = Math.max(0, score - yardsWrecked * 1_000);
  return `${waves} ${waves === 1 ? "wave" : "waves"} × 1 + ${yardsWrecked} ${yardsWrecked === 1 ? "yard" : "yards"} × 1,000`;
};

/**
 * Brukkarg War's score line (beta 12, Flash's score: 1 a wave, 1,000 a
 * yard): the points, the most there are, and the leaderboard button.
 */
export const scoreLine = (score: number, onBoard?: () => void, yardsWrecked?: number): HTMLElement => {
  const line = el("div", "yard-score");
  const what = el("div", "yard-score__what");
  const points = el("p", "yard-score__points");
  points.title = "1 point a wave won, 1,000 a yard wrecked";
  points.append(
    el("span", "yard-score__label", "Score"),
    el("strong", "yard-score__value", formatAmount(score)),
    el("span", "yard-score__max", `/ ${formatAmount(score > BRUKWAR_MAX_SCORE ? BRUKWAR_BONUS_MAX_SCORE : BRUKWAR_MAX_SCORE)}`),
  );
  what.append(points);
  // What the points are made of, in sight (astra r1: the score alone read like a bar to a prize).
  if (yardsWrecked !== undefined) what.append(el("p", "yard-score__sum", scoreSum(score, yardsWrecked)));
  line.append(what);
  if (onBoard) {
    const board = el("button", "btn btn--outline yard-score__board");
    board.type = "button";
    board.append(gameIcon("empire", { size: 24, decorative: true }), " Ranks");
    board.setAttribute("aria-label", "Ranks: the Brukkarg War leaderboard");
    board.addEventListener("click", () => onBoard());
    line.append(board);
  }
  return line;
};

/** What a bonus yard is: another player's yard, never whose. */
const bonusNote = (bonus: number, baseid: string): string =>
  `A copy of another player's yard. Towers ${bonus} ${bonus === 1 ? "level" : "levels"} up, ${COPY_ROOT_TOWERS[baseid]} ${ROOT_TOWER_NAME}s. Traps hold monsters too. ${mistNote(baseid)}`;

/** What waits in each of Brukkarg War's yards, on its card before the attack (the rules: `rules/brukkarg.ts`). */
export const BRUKWAR_YARD_NOTES: readonly string[] = [
  "Twin Teslas hit 2 monsters at once. Traps hold the ground monsters that survive the blast.",
  `Burning Lasers set monsters on fire, and the Twin Teslas and traps are back. ${mistNote("902")}`,
  `2 ${ROOT_TOWER_NAME}s hold your monsters still, beside Twin Teslas, Burning Lasers and traps. ${mistNote("903")}`,
  `All 3 special towers, with 3 ${ROOT_TOWER_NAME}s, and traps. ${mistNote("904")}`,
  `Your own yard as it held wave 25, scrambled and a level up, with ${COPY_ROOT_TOWERS["905"]} ${ROOT_TOWER_NAME}s! Its traps hold monsters too. ${mistNote("905")}`,
  bonusNote(1, "916"),
  bonusNote(2, "917"),
  bonusNote(3, "918"),
];

/** The Events card's body for a Brukkarg attack event. */
export const yardCardBody = ({ yards, now, onAttack, onBoard, scoreInBody = true }: YardCardOptions): HTMLElement => {
  const body = el("div", "yard-card");
  body.dataset["event"] = yards.event;
  if (scoreInBody && typeof yards.score === "number") body.append(scoreLine(yards.score, onBoard, yards.beaten));
  // Brukkarg War's yards open with its waves (astra r1: the small Town Halls on the wave track did not say so).
  if (yards.event === "brukwar") {
    const opening = ownYards(yards).some((yard) => !yard.destroyed && yard.wavesNeeded > 0);
    body.append(el("p", "yard-track__head", opening ? "Brukkarg's yards · 1 opens every 5 waves" : "Brukkarg's yards"));
  }
  body.append(track(yards));
  const total = ownYards(yards).length || TOTAL_YARDS[yards.event];
  const next = yards.yards.find((yard) => yard.next) ?? null;
  const bonus = bonusTrack(yards);

  // The five are the event; what follows is extra, so it is done here whether or not the bonus yards are.
  if (!next || next.bonus) body.append(el("p", "yard-card__done", `✓ All ${total} yards wrecked!`));
  if (!next || next.bonus) body.append(...bonus);
  if (!next) {
    const extra = yards.yards.length - total;
    if (extra > 0) body.append(el("p", "yard-card__done", `✓ All ${extra} bonus yards wrecked!`));
    return body;
  }

  const box = el("div", "yard-next");
  const info = el("div", "yard-next__info");
  info.append(el("p", "yard-next__kicker", next.bonus ? yardName(next, total) : `Next · ${yardName(next, total)}`));
  if (next.damage > 0 && next.repairsAt > now) {
    const hurt = el("p", "yard-next__damage");
    const damaged = el("span", "yard-next__part");
    damaged.append(gameIcon("yarddamage", { size: 16, decorative: true }), ` ${next.damage}% damaged`);
    const repairs = el("span", "yard-next__part");
    repairs.append(gameIcon("time", { size: 16, decorative: true }), ` Repairs in ${formatCountdown(next.repairsAt - now)}`);
    hurt.append(damaged, repairs);
    info.append(hurt);
  }
  const special = yards.event === "brukwar" ? BRUKWAR_YARD_NOTES[next.index - 1] : undefined;
  if (special) info.append(el("p", "yard-next__note", special));
  const prize = nextPrize(yards);
  if (prize) {
    const line = el("div", "yard-next__prize");
    line.append(el("span", "yard-next__label", prize.yards > yards.beaten + 1 ? `At yard ${prize.yards}:` : "Prize:"), prizeChips(prize));
    info.append(line);
  }
  box.append(info);

  const reason = yards.locked ?? (next.wavesNeeded > 0 ? `Beat ${next.wavesNeeded} more wave${next.wavesNeeded > 1 ? "s" : ""} first.` : null);
  if (reason) {
    box.append(el("p", "yard-next__locked", reason));
    body.append(box, ...(next.bonus ? [] : bonus));
    return body;
  }
  const attack = el("button", "btn btn--primary yard-next__attack");
  attack.type = "button";
  attack.append(gameIcon("swords", { size: 24, decorative: true }), " Attack");
  const refusal = el("p", "yard-card__refusal");
  refusal.hidden = true;
  attack.addEventListener("click", () => {
    const why = onAttack(next);
    if (why) {
      refusal.textContent = why;
      refusal.hidden = false;
    } else attack.disabled = true;
  });
  box.append(attack);
  body.append(box, refusal, ...(next.bonus ? [] : bonus));
  return body;
};

/** The box under an attack's result: the yard wrecked or not, the event's count and the prize won. */
export const eventYardResult = (landed: EventYardLanded, event: YardEventKey): HTMLElement => {
  const box = el("div", `yard-result yard-result--${landed.won ? "won" : "standing"}`);
  const head = el("p", "yard-result__head");
  if (landed.won) {
    head.append(el("span", "yard-track__check", "✓"), landed.bonus ? ` Bonus ${landed.bonus} wrecked!` : ` ${landed.beaten} of ${landed.total} yards wrecked!`);
  }
  else head.append(gameIcon("townhall", { size: 24, decorative: true }), " Town Hall still standing.");
  // Brukkarg War's 90% is the panel's own first line: not said twice.
  if (landed.won || event !== "brukwar") box.append(head);
  if (!landed.won) box.append(el("p", "yard-result__hint", "Its damage stays for a day. Attack again!"));
  for (const prize of landed.prizes) {
    const line = el("div", "yard-result__prize");
    line.append(el("span", "yard-next__label", "Prize won:"), prizeChips(prize));
    box.append(line);
  }
  return box;
};

/**
 * The pop-up's headline for a prize, or null for one that needs none:
 * Glimmers alone, and the clear, whose own pick pop-up opens at home
 * (`ui/events/ClearPrizePopup.ts`).
 */
export const prizeHeadline = (prize: YardPrizeView): string | null => {
  if (prize.decoration) return "Creature Carnage trophy!";
  return null;
};

/** The words under a prize's headline. */
export const prizeWords = (prize: YardPrizeView): string => {
  if (prize.decoration) return "It is in your Decorations: Build → Decorations.";
  return "";
};

/** Whether a landing's prizes earn the pop-up at home (Glimmers alone show on the end panel only). */
export const wantsPrizePopup = (landed: EventYardLanded): boolean => landed.prizes.some((prize) => prizeHeadline(prize));

/** Whether a landing cleared the run: its prize waits for the pick (Brukkarg War's 5th yard). */
export const clearedRun = (landed: EventYardLanded): boolean => landed.prizes.some((prize) => prize.clear === true);

export interface PrizePopupOptions {
  readonly onClose?: () => void;
  /** Opens the build menu on the prize's building. */
  readonly onBuild?: (type: number) => void;
}

/** The prize pop-up at home after an attack that won the trophy. */
export const openYardPrizePopup = (container: HTMLElement, landed: EventYardLanded, options: PrizePopupOptions = {}): Popup => {
  const popup = new Popup({
    title: landed.event === "carnage" ? "Creature Carnage" : "Brukkarg War",
    className: "yard-prize-popup kit win-event",
    ...(options.onClose ? { onClose: options.onClose } : {}),
  });
  const body = el("div", "yard-prize-popup__body");
  const shown = landed.prizes.filter((prize) => prizeHeadline(prize));
  for (const prize of shown) {
    const item = el("div", "yard-prize-popup__item kit-plate");
    const img = el("img", "yard-prize-popup__art");
    const picture = buildPicture(prize.decoration!);
    img.src = picture.url;
    markFlash(img, !picture.modern);
    img.alt = "";
    const words = el("p", "yard-prize-popup__words");
    // "Build → Defensive." stays on one line (neon r3).
    const [before, path] = prizeWords(prize).split(/(?=Build →)/);
    words.append(before ?? "");
    if (path) words.append(el("span", "yard-prize-popup__path", path));
    item.append(img, el("h3", "yard-prize-popup__headline", prizeHeadline(prize)!), words);
    body.append(item);
  }
  // The run's yards as the kit's bar with "3 / 10" on it, not a sentence (window layout rule 9).
  const count = el("div", "yard-prize-popup__count kit-bar");
  const sentence = `${landed.beaten} of ${landed.total} yards wrecked`;
  count.setAttribute("role", "img");
  count.setAttribute("aria-label", sentence);
  count.title = sentence;
  const fill = el("span", "kit-bar__fill");
  fill.style.width = `${landed.total > 0 ? Math.min(100, (landed.beaten / landed.total) * 100) : 0}%`;
  const figure = el("span", "kit-bar__text");
  figure.append(gameIcon("townhall", { size: 24, decorative: true }), `${landed.beaten} / ${landed.total}`);
  count.append(fill, figure);
  body.append(count);
  const row = el("div", "yard-prize-popup__buttons kit-foot");
  const ok = el("button", `btn ${row.childElementCount > 0 ? "" : "btn--primary "}yard-prize-popup__button`, "OK");
  ok.type = "button";
  ok.addEventListener("click", () => popup.close());
  row.append(ok);
  body.append(row);
  popup.setContent(body).mount(container);
  return popup;
};
