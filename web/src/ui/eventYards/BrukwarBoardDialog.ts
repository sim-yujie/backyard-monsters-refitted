import { getBrukwarBoard, type BrukwarBoard, type BrukwarBoardRow } from "@/api/brukwarBoard";
import { playerPicture, showPlayerPicture } from "@/game/playerPicture";
import { formatAmount } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { scrollFade } from "@/ui/scrollFade";
import { el } from "@/ui/dom";
import "@/ui/leaderboard/leaderboard.css";
import "@/ui/styles/eventYards.css";

/**
 * Brukkarg War's leaderboard (beta 12, owner 12 Dec 2026): the run's players
 * by score, Flash's 1 point per wave won and 1,000 per yard wrecked, in the
 * game's leaderboard look (`ui/leaderboard/LeaderboardDialog.ts`, its rows
 * and CSS): rank, face, name with the waves and yards under it, points. The
 * top 100, the player's own row lit, "You: #N" under the list when below
 * it. Opened from the Brukkarg War card's score line (`yardEventUi.ts`).
 */

export const BOARD_TITLE = "Brukkarg War";
export const LOAD_FAILED = "Could not load the board. Try again in a moment.";
export const EMPTY = "No scores yet. Win a wave to get on the board!";
export const NO_RUN = "Brukkarg War is not on.";

/** "18 waves won, 3 yards wrecked": what the score is made of, for a screen reader. */
export const madeOf = (row: Pick<BrukwarBoardRow, "waves" | "yards">): string =>
  `${row.waves} ${row.waves === 1 ? "wave" : "waves"} won, ${row.yards} ${row.yards === 1 ? "yard" : "yards"} wrecked`;

/** What the score is made of under the name: swords and waves won, a Town Hall and yards wrecked (astra r0, direction A). */
const madeOfChips = (row: Pick<BrukwarBoardRow, "waves" | "yards">): HTMLElement => {
  const chips = el("span", "brukwar-board__made");
  chips.setAttribute("aria-label", madeOf(row));
  const waves = el("span", "brukwar-board__part");
  waves.append(gameIcon("swords", { size: 16, decorative: true }), String(row.waves));
  const yards = el("span", "brukwar-board__part");
  yards.append(gameIcon("townhall", { size: 16, decorative: true }), String(row.yards));
  chips.append(waves, yards);
  return chips;
};

const row = (item: BrukwarBoardRow, mine: boolean): HTMLLIElement => {
  const line = el("li", "leaderboard__row brukwar-board__row");
  if (item.rank <= 3) line.classList.add(`leaderboard__row--medal-${item.rank}`);
  if (mine) {
    line.classList.add("leaderboard__row--you");
    line.setAttribute("aria-current", "true");
  }
  line.dataset["rank"] = String(item.rank);

  const face = el("img", "leaderboard__face");
  showPlayerPicture(face, playerPicture(item.userId, item.pic, item.photo ?? null, "small"));
  face.alt = "";
  face.decoding = "async";
  face.loading = "lazy";

  const who = el("div", "leaderboard__who brukwar-board__who");
  who.append(el("span", "leaderboard__name", item.name), madeOfChips(item));

  const points = el("span", "leaderboard__points");
  points.append(el("span", "leaderboard__points-value", formatAmount(item.score)), el("span", "leaderboard__points-unit", "pts"));

  line.append(el("span", "leaderboard__rank", `#${item.rank}`), face, who, points);
  return line;
};

/** The board's body: how points come, the list, and the "You" line when the player is below it. */
export const brukwarBoardContent = (board: BrukwarBoard | null): HTMLElement => {
  const body = el("div", "leaderboard brukwar-board");
  if (!board) {
    body.append(el("p", "leaderboard__empty", NO_RUN));
    return body;
  }
  const intro = el("p", "leaderboard__intro brukwar-board__intro");
  const wave = el("span", "brukwar-board__rule");
  wave.append(gameIcon("swords", { size: 16, decorative: true }), " Wave won: 1 pt");
  const yard = el("span", "brukwar-board__rule");
  yard.append(gameIcon("townhall", { size: 16, decorative: true }), " Yard wrecked: 1,000 pts");
  intro.append(wave, yard);
  body.append(intro);
  if (board.top.length === 0) {
    body.append(el("p", "leaderboard__empty", EMPTY));
    return body;
  }
  const mineRank = board.you?.rank ?? null;
  body.append(el("p", "brukwar-board__top", board.total > board.top.length ? `Top ${board.top.length} of ${formatAmount(board.total)}` : `${formatAmount(board.total)} ${board.total === 1 ? "player" : "players"}`));
  const list = el("ol", "leaderboard__list");
  list.append(...board.top.map((item) => row(item, item.rank === mineRank)));
  body.append(list);
  if (board.you && !board.top.some((item) => item.rank === mineRank)) {
    const you = el("div", "leaderboard__you");
    you.append(el("span", "leaderboard__you-label", `You: #${formatAmount(board.you.rank)}`));
    const own = el("ol", "leaderboard__list leaderboard__list--you");
    own.append(row(board.you, true));
    you.append(own);
    body.append(you);
  }
  return body;
};

export interface BrukwarBoardOptions {
  readonly container: HTMLElement;
  readonly load?: () => Promise<BrukwarBoard | null>;
  readonly onClose?: () => void;
}

/** Opens the board: a loading line until it arrives, then the list. */
export const openBrukwarBoard = (options: BrukwarBoardOptions): Popup => {
  let stopFade: (() => void) | undefined;
  let closed = false;
  const popup = new Popup({
    title: BOARD_TITLE,
    className: "leaderboard-popup brukwar-board-popup",
    onClose: () => {
      closed = true;
      stopFade?.();
      options.onClose?.();
    },
  });
  const waiting = el("div", "leaderboard");
  waiting.append(el("p", "leaderboard__status", "Loading the board…"));
  popup.setContent(waiting).mount(options.container);
  void (options.load ?? getBrukwarBoard)()
    .then((board) => {
      if (closed) return;
      popup.setContent(brukwarBoardContent(board));
      // The player's own row in full sight: below the top 100 it is the last thing, so the list scrolls to its end
      // (on a phone on its side "nearest" left it under the bottom fade, own review of the r1 shots).
      const below = popup.element.querySelector<HTMLElement>(".leaderboard__you");
      if (below) popup.body.scrollTop = popup.body.scrollHeight;
      else popup.element.querySelector<HTMLElement>(".leaderboard__list .leaderboard__row--you")?.scrollIntoView?.({ block: "center" });
      const list = popup.body.querySelector<HTMLOListElement>(".leaderboard__list");
      if (list) stopFade = scrollFade(popup.body, list);
    })
    .catch(() => {
      if (closed) return;
      const failed = el("div", "leaderboard");
      failed.append(el("p", "leaderboard__status leaderboard__status--error", LOAD_FAILED));
      popup.setContent(failed);
    });
  return popup;
};
