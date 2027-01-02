import type { PracticeView } from "@/api/dominionTypes";
import { artUrl } from "@/artUrl";
import { el } from "@/ui/dom";
import { formatAmount } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import { boardArt } from "@/ui/noticeBoard/poster";
import "./leaderboardSheet.css";

/**
 * Dominion's leaderboard: one sheet of paper pinned to the Notice Board's cork
 * (owner, 2 Jan 2027: "just use board, then put the leaderboard there"), in the
 * place of the board's posters, which belong to the main yard.
 *
 * Only the list. Nothing on it can be tapped and nothing says where a player is
 * or who is in reach: the map's fog keeps that.
 */

/** How many hourly readings the final standings are the average of. */
export const BOARD_READINGS = 72;
export const BEFORE_START = "The leaderboard opens when the event begins.";

type Standing = PracticeView["standings"][number];

/** The pictures of the board itself, the same files as the Notice Board's. */
export const hangBoard = (popup: HTMLElement): void => {
  for (const name of ["cork", "frame", "paper"]) popup.style.setProperty(`--dm-${name}`, `url("${boardArt(`${name}-modern.webp`)}")`);
};

const cell = (name: string, ...content: (Node | string)[]): HTMLElement => {
  const node = el("span", `dm-rank__${name}`);
  node.append(...content);
  return node;
};

const spoken = (words: string): HTMLElement => el("span", "dm-rank__spoken", words);

const row = (player: Standing, place: number): HTMLLIElement => {
  const line = el("li", "dm-rank");
  line.dataset["place"] = String(place);
  const mark = cell("place");
  if (place <= 3) {
    line.classList.add("dm-rank--medal");
    const medal = el("img", "dm-rank__medal");
    medal.src = artUrl(`/ui/dominion/place-${place}.webp`);
    medal.alt = String(place);
    medal.draggable = false;
    mark.append(medal);
  } else mark.textContent = String(place);
  const name = cell("name", el("span", "dm-rank__alias", player.alias));
  if (player.you) {
    line.classList.add("dm-rank--you");
    line.setAttribute("aria-current", "true");
    name.append(el("span", "dm-rank__you", "You"));
  }
  line.append(mark, name,
    cell("outposts", String(player.outposts), spoken(player.outposts === 1 ? " outpost" : " outposts")),
    cell("points", formatAmount(player.points), spoken(" points")));
  return line;
};

const head = (): HTMLElement => {
  const line = el("div", "dm-rank dm-rank--head");
  line.setAttribute("aria-hidden", "true");
  line.append(cell("place"), cell("name", "Player"),
    cell("outposts", gameIcon("outpost", { size: 24, decorative: true }), el("span", "", "Outposts")),
    cell("points", gameIcon("empire", { size: 24, decorative: true }), el("span", "", "Points")));
  return line;
};

/** The sheet for one state of the world. `shared` worlds settle their final standings on the server. */
export const leaderboardSheet = (state: PracticeView, shared: boolean): HTMLElement => {
  const sheet = el("div", "dm-sheet");
  sheet.append(el("span", "nb-pin dm-sheet__pin"));
  const finished = !state.preparing && state.now >= state.endsAt;
  const line = state.preparing ? BEFORE_START
    : shared && finished && state.readings !== BOARD_READINGS ? "Final standings are being calculated." : null;
  if (line) {
    sheet.classList.add("dm-sheet--note");
    sheet.append(el("p", "dm-sheet__line", line));
    return sheet;
  }
  const own = state.standings.find((player) => player.you);
  if (shared && finished && own?.rank === 1) {
    sheet.append(el("p", "dm-sheet__line dm-sheet__line--won", "You earned the Dominion Champion title. Equip it on your player card."));
  }
  const list = el("ol", "dm-sheet__list");
  list.append(...state.standings.map((player, index) => row(player, player.rank ?? index + 1)));
  sheet.append(head(), list);
  sheet.append(el("p", "dm-sheet__foot", state.readings
    ? `Average Empire Points · ${state.readings}/${BOARD_READINGS} hourly readings` : "Empire Points of each player's yards"));
  return sheet;
};
