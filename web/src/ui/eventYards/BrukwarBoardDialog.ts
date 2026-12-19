import { getBrukwarBoard, type BrukwarBoard, type BrukwarBoardRow } from "@/api/brukwarBoard";
import { playerPicture, showPlayerPicture } from "@/game/playerPicture";
import { formatAmount } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { el } from "@/ui/dom";
import "@/ui/leaderboard/leaderboard.css";
import "@/ui/styles/eventYards.css";
import "@/ui/styles/kit-modes.css";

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

/** What the score is made of under the name, in words (astra r1: the swords and Town Hall icons with bare numbers needed guessing). */
const madeOfLine = (row: Pick<BrukwarBoardRow, "waves" | "yards">): HTMLElement => {
  const line = el("span", "brukwar-board__made", `${row.waves} ${row.waves === 1 ? "wave" : "waves"} · ${row.yards} ${row.yards === 1 ? "yard" : "yards"}`);
  line.setAttribute("aria-label", madeOf(row));
  return line;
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
  who.append(el("span", "leaderboard__name", item.name), madeOfLine(item));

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
  // How points come and how many play stay pinned over the list (astra r1: they scrolled away as it opened).
  const head = el("div", "brukwar-board__head");
  head.append(intro);
  body.append(head);
  if (board.top.length === 0) {
    body.append(el("p", "leaderboard__empty", EMPTY));
    return body;
  }
  const mineRank = board.you?.rank ?? null;
  head.append(el("p", "brukwar-board__top", board.total > board.top.length ? `Top ${board.top.length} of ${formatAmount(board.total)} players` : `${formatAmount(board.total)} ${board.total === 1 ? "player" : "players"}`));
  const list = el("ol", "leaderboard__list");
  list.append(...board.top.map((item) => row(item, item.rank === mineRank)));
  body.append(list);
  if (board.you && !board.top.some((item) => item.rank === mineRank)) {
    const you = el("div", "leaderboard__you");
    you.classList.add("brukwar-board__you");
    you.append(el("span", "leaderboard__you-label", `You: #${formatAmount(board.you.rank)} of ${formatAmount(board.total)}`));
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
  let closed = false;
  const popup = new Popup({
    title: BOARD_TITLE,
    className: "leaderboard-popup brukwar-board-popup kit win-event",
    onClose: () => {
      closed = true;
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
      // The board opens at #1 with the rules pinned over it; the player's own row is pinned under the list when it
      // is below the top 100 (astra r1), else scrolled into the middle.
      if (!popup.element.querySelector(".leaderboard__you")) {
        popup.element.querySelector<HTMLElement>(".leaderboard__list .leaderboard__row--you")?.scrollIntoView?.({ block: "center" });
      }
    })
    .catch(() => {
      if (closed) return;
      const failed = el("div", "leaderboard");
      failed.append(el("p", "leaderboard__status leaderboard__status--error", LOAD_FAILED));
      popup.setContent(failed);
    });
  return popup;
};
