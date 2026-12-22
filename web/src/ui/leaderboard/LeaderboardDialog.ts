import { getEmpireBoard, type BoardRow, type EmpireBoard } from "@/api/leaderboard";
import { getFameBoard, type FameBoard, type FameBoardRow } from "@/api/fame";
import { fameCount, fameStar } from "@/ui/fame/fameStar";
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
 *
 * Beta 13 (owner, 22 Dec 2026) adds the "Most helpful" tab: players by fame
 * received this calendar month (UTC), fresh on the 1st, no prize; the server's
 * `services/fame/fameBoard.ts`. The tabs stay put, the list under them scrolls.
 */

export const LOAD_FAILED = "Could not load the leaderboard. Try again in a moment.";
export const EMPTY = "Nobody is on the board yet.";
export const FAME_EMPTY = "No fame yet this month. Thank someone from their profile.";
export const TABS = { empire: "Empire", fame: "Most helpful" } as const;
export type LeaderboardTab = keyof typeof TABS;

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

/** What every row has, whichever board it is on. */
type RowPlayer = Pick<BoardRow, "rank" | "userId" | "name" | "pic" | "photo">;

/** A row: the rank, the face, the name with what goes beside it, and the number it is ranked by. */
const rowOf = (item: RowPlayer, mine: boolean, beside: HTMLElement | null, points: HTMLElement): HTMLLIElement => {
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
  if (beside) words.append(beside);

  line.append(el("span", "leaderboard__rank", `#${item.rank}`), face, words, points);
  return line;
};

const row = (item: BoardRow, mine: boolean): HTMLLIElement => {
  const points = el("span", "leaderboard__points");
  points.append(
    el("span", "leaderboard__points-value", formatAmount(item.empirePoints)),
    gameIcon("empire", { size: 24, label: "empire points", tooltip: false, className: "leaderboard__points-unit" }),
  );
  points.title = splitText(item) ?? `${formatAmount(item.empirePoints)} empire points`;
  return rowOf(item, mine, outpostCount(item.outposts), points);
};

const fameRow = (item: FameBoardRow, mine: boolean): HTMLLIElement => {
  const line = rowOf(item, mine, null, fameCount(item.fame, "leaderboard__fame"));
  line.classList.add("leaderboard__row--fame");
  return line;
};

/** The rows under the key line, and the "You: #N" line when the player is below them. */
const boardList = <T extends RowPlayer>(
  body: HTMLElement,
  board: { readonly top: readonly T[]; readonly you: T | null },
  userId: number | null,
  draw: (item: T, mine: boolean) => HTMLLIElement,
): void => {
  const mineRank = board.you?.rank ?? null;
  const list = el("ol", "leaderboard__list");
  list.append(...board.top.map((item) => draw(item, item.rank === mineRank || item.userId === userId)));
  body.append(list);

  const inTop = mineRank !== null && board.top.some((item) => item.rank === mineRank);
  if (board.you && !inTop) {
    const you = el("div", "leaderboard__you");
    you.append(el("span", "leaderboard__you-label kit-sign", `You: #${formatAmount(board.you.rank)}`));
    const own = el("ol", "leaderboard__list leaderboard__list--you");
    own.append(draw(board.you, true));
    you.append(own);
    body.append(you);
  }
};

/** "December": the month a "Most helpful" list is for (UTC). */
export const fameMonth = (startsAt: number): string =>
  new Date(startsAt * 1000).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

/** The "Most helpful" tab: this month's fame. */
export const fameContent = (board: FameBoard, userId: number | null): HTMLElement => {
  const body = el("div", "leaderboard");
  const intro = el("p", "leaderboard__intro");
  const next = new Date(board.endsAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  intro.append(fameStar(), ` fame in ${fameMonth(board.startsAt)} · new list ${next}`);
  body.append(intro);
  if (board.top.length === 0) body.append(el("p", "leaderboard__empty", FAME_EMPTY));
  else boardList(body, board, userId, fameRow);
  return body;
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
  boardList(body, board, userId, row);
  return body;
};

export interface LeaderboardOptions {
  /** Where the popup mounts: the modal layer. */
  readonly container: HTMLElement;
  /** The signed-in player, for lighting up their row. */
  readonly userId: number | null;
  /** The board's request; the server's by default. */
  readonly load?: () => Promise<EmpireBoard>;
  /** The "Most helpful" list's request; the server's by default. */
  readonly loadFame?: () => Promise<FameBoard>;
  /** The tab it opens on; empire points by default. */
  readonly tab?: LeaderboardTab;
  readonly onClose?: () => void;
}

/** Opens the leaderboard on a tab: a loading line until its board arrives, then the list. Each board is asked for once. */
export const openLeaderboard = (options: LeaderboardOptions): Popup => {
  let stopFade: (() => void) | undefined;
  let closed = false;
  let shown: LeaderboardTab | null = null;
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
  const boards: Partial<Record<LeaderboardTab, Promise<HTMLElement>>> = {};
  const load = (tab: LeaderboardTab): Promise<HTMLElement> =>
    tab === "fame"
      ? (options.loadFame ?? getFameBoard)().then((board) => fameContent(board, options.userId))
      : (options.load ?? getEmpireBoard)().then((board) => boardContent(board, options.userId));

  const line = (className: string, words: string): HTMLElement => {
    const holder = el("div", "leaderboard");
    holder.append(el("p", `leaderboard__status ${className}`.trim(), words));
    return holder;
  };

  const strip = el("div", "tabs tab-row leaderboard__tabs");
  strip.setAttribute("role", "tablist");
  strip.setAttribute("aria-label", "Boards");
  const tabs = (Object.keys(TABS) as LeaderboardTab[]).map((id) => {
    const tab = el("button", "tabs__tab");
    tab.append(id === "fame" ? fameStar() : gameIcon("empire", { size: 24, decorative: true }), el("span", "", TABS[id]));
    tab.type = "button";
    tab.id = `leaderboard-tab-${id}`;
    tab.dataset["tab"] = id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", "leaderboard-pane");
    tab.addEventListener("click", () => show(id));
    return tab;
  });
  strip.append(...tabs);
  strip.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const other = tabs.find((tab) => tab !== document.activeElement);
    other?.focus();
    other?.click();
  });
  popup.body.id = "leaderboard-pane";
  popup.body.setAttribute("role", "tabpanel");

  const show = (id: LeaderboardTab): void => {
    if (shown === id) return;
    shown = id;
    for (const tab of tabs) {
      const on = tab.dataset["tab"] === id;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    popup.body.setAttribute("aria-labelledby", `leaderboard-tab-${id}`);
    stopFade?.();
    stopFade = undefined;
    popup.setContent(line("", "Loading the leaderboard…"));
    const board = (boards[id] ??= load(id));
    void board
      .then((content) => {
        if (closed || shown !== id) return;
        popup.setContent(content);
        popup.body.scrollTop = 0;
        // The player's own row in view, without moving the page behind. The month's list starts at its first place.
        if (id === "empire") popup.element.querySelector<HTMLElement>(".leaderboard__list .leaderboard__row--you")?.scrollIntoView?.({ block: "nearest" });
        // beta 8 (astra round 1): fade the edges where more rows wait.
        const list = popup.body.querySelector<HTMLOListElement>(".leaderboard__list");
        if (list) stopFade = scrollFade(popup.body, list);
      })
      .catch(() => {
        // Asked again the next time the tab is pressed.
        delete boards[id];
        if (closed || shown !== id) return;
        popup.setContent(line("leaderboard__status--error", LOAD_FAILED));
        shown = null;
      });
  };

  popup.setHead(strip);
  popup.mount(options.container);
  show(options.tab ?? "empire");
  return popup;
};
