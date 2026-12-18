import { getEmpireBoard, type BoardRow, type EmpireBoard } from "@/api/leaderboard";
import { playerPicture, showPlayerPicture } from "@/game/playerPicture";
import { formatAmount } from "@/ui/format";
import { gameIcon, iconAmount, type GameIconName } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { scrollFade } from "@/ui/scrollFade";
import "./leaderboard.css";
import { el } from "@/ui/dom";

/**
 * The leaderboard (beta.4): every player ranked by empire points. Since beta 8
 * (the "outpost race", owner 17 Nov 2026) that is their main yard's score (the
 * original's yard points + base value) plus the points of every Map Room 2
 * outpost they hold; a row shows the total, and the outpost icon with how many
 * they hold (nothing when none). The top 100 in a list, the player's own row lit up; a player
 * below the top 100 gets a "You: #N" line under it. Opened from the Account
 * menu's "Leaderboard" item. The server keeps each board a few minutes
 * (`server/src/services/leaderboard/empireBoard.ts`).
 *
 * Window roll-out batch 3 (owner, 18 Dec 2026): the junkyard kit, pictures
 * for words. Each row a riveted plate (the player's own the orange-rimmed
 * one), the rank on a small dark key, the points with the empire crown for
 * "pts", and one short key line over the list: crown = yard + flag outposts.
 */

export const LOAD_FAILED = "Could not load the leaderboard. Try again in a moment.";
export const EMPTY = "Nobody is on the board yet.";

/** "1 outpost", "3 outposts". */
export const outpostText = (count: number): string => `${formatAmount(count)} ${count === 1 ? "outpost" : "outposts"}`;

/** The painted outpost flag (astra, beta 8), the same in both looks (owner, 17 Dec 2026: one interface). */
export const outpostIcon = (): GameIconName => "outpost";

/**
 * The outpost flag and how many they hold, as a small badge beside the name
 * (under it on a phone held upright); null when they hold none, so a row
 * without outposts is laid out exactly as before. The flag is drawn at 20 px
 * (leaderboard.css) from the 24 px files.
 */
export const outpostCount = (count: number): HTMLElement | null =>
  count > 0 ? iconAmount(outpostIcon(), count, { size: 24, label: outpostText(count), className: "leaderboard__outposts" }) : null;

/** "Main yard 479,849,665 + outposts 153,448,466", the total's tooltip; null without outpost points. */
export const splitText = (item: BoardRow): string | null =>
  item.outpostPoints && item.outpostPoints > 0
    ? `Main yard ${formatAmount(item.yardPoints ?? item.empirePoints - item.outpostPoints)} + outposts ${formatAmount(item.outpostPoints)}`
    : null;

const row = (item: BoardRow, mine: boolean): HTMLLIElement => {
  const line = el("li", "leaderboard__row");
  if (item.rank <= 3) line.classList.add(`leaderboard__row--medal-${item.rank}`);
  if (mine) {
    line.classList.add("leaderboard__row--you");
    line.setAttribute("aria-current", "true");
  }
  line.dataset["rank"] = String(item.rank);

  const face = el("img", "leaderboard__face");
  showPlayerPicture(face, playerPicture(item.userId, item.pic, item.photo, "small"));
  face.alt = "";
  face.decoding = "async";
  face.loading = "lazy";

  const words = el("div", "leaderboard__who");
  words.append(el("span", "leaderboard__name", item.name));
  const held = outpostCount(item.outposts);
  if (held) words.append(held);

  const points = el("span", "leaderboard__points");
  points.append(
    el("span", "leaderboard__points-value", formatAmount(item.empirePoints)),
    gameIcon("empire", { size: 24, label: "empire points", tooltip: false, className: "leaderboard__points-unit" }),
  );
  points.title = splitText(item) ?? `${formatAmount(item.empirePoints)} empire points`;

  line.append(el("span", "leaderboard__rank", `#${item.rank}`), face, words, points);
  return line;
};

/** The board's body: the list, and the "You" line when the player is below it. */
export const boardContent = (board: EmpireBoard, userId: number | null): HTMLElement => {
  const body = el("div", "leaderboard");
  // beta 8 (astra round 1): tie the painted flag to its meaning; batch 3: the
  // crown that stands for "points" in every row, too, in as few words.
  const intro = el("p", "leaderboard__intro");
  intro.append(
    gameIcon("empire", { size: 24, decorative: true }),
    " = your yard + ",
    gameIcon(outpostIcon(), { size: 24, decorative: true }),
    " outposts",
  );
  intro.setAttribute("aria-label", "Empire points: your yard plus your outposts");
  body.append(intro);
  if (board.top.length === 0) {
    body.append(el("p", "leaderboard__empty", EMPTY));
    return body;
  }
  const mineRank = board.you?.rank ?? null;
  const list = el("ol", "leaderboard__list");
  list.append(...board.top.map((item) => row(item, item.rank === mineRank || item.userId === userId)));
  body.append(list);

  const inTop = mineRank !== null && board.top.some((item) => item.rank === mineRank);
  if (board.you && !inTop) {
    const you = el("div", "leaderboard__you");
    you.append(el("span", "leaderboard__you-label kit-sign", `You: #${formatAmount(board.you.rank)}`));
    const own = el("ol", "leaderboard__list leaderboard__list--you");
    own.append(row(board.you, true));
    you.append(own);
    body.append(you);
  }
  return body;
};

export interface LeaderboardOptions {
  /** Where the popup mounts: the modal layer. */
  readonly container: HTMLElement;
  /** The signed-in player, for lighting up their row. */
  readonly userId: number | null;
  /** The board's request; the server's by default. */
  readonly load?: () => Promise<EmpireBoard>;
  readonly onClose?: () => void;
}

/** Opens the leaderboard: a loading line until the board arrives, then the list. */
export const openLeaderboard = (options: LeaderboardOptions): Popup => {
  let stopFade: (() => void) | undefined;
  let closed = false;
  const popup = new Popup({
    title: "Leaderboard",
    // `kit`: the junkyard kit (kit.css); `win-leaderboard`: this window's own name (a background of its own later).
    className: "leaderboard-popup kit win-leaderboard",
    onClose: () => {
      closed = true;
      stopFade?.();
      options.onClose?.();
    },
  });
  const waiting = el("div", "leaderboard");
  waiting.append(el("p", "leaderboard__status", "Loading the leaderboard…"));
  popup.setContent(waiting).mount(options.container);

  void (options.load ?? getEmpireBoard)()
    .then((board) => {
      if (closed) return;
      popup.setContent(boardContent(board, options.userId));
      // The player's own row in view, without moving the page behind.
      popup.element.querySelector<HTMLElement>(".leaderboard__list .leaderboard__row--you")?.scrollIntoView?.({ block: "nearest" });
      // beta 8 (astra round 1): fade the edges where more rows wait.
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
