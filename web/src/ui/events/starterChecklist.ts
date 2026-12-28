import type { ChecklistStepId, StarterChecklistStatus } from "@/api/events";
import { DISCORD_URL } from "@/config";
import { buildPicture } from "@/game/yard/buildButtonArt";
import { discordLink } from "@/game/discord/discordLink";
import type { YardBuilding } from "@/game/yard/yardModel";
import { el } from "@/ui/dom";
import { gameIcon } from "@/ui/gameIcon";
import { eventsArt } from "./eventsArt";
import "./checklist.css";
import { artUrl } from "@/artUrl";

/**
 * The starter checklist (owner, 14 Dec 2026; server
 * `services/events/starterChecklist.ts`): four first steps after the
 * tutorial, apart from the Rookie Pass and with no rewards. Each step ticks
 * as it is done, in any order; the list goes once all four are done or 10
 * days after the tutorial (the server sends null).
 *
 * A self-contained component (this module and `checklist.css`; owner's
 * lead, 14 Dec 2026: it may later move to a bulletin board's Today tab):
 * {@link starterChecklistCard} draws it from the steps, `inline` in any
 * window or as the yard's own card; {@link liveSteps} adds the yard's facts;
 * {@link readChecklistFolded} / {@link saveChecklistFolded} keep the yard
 * card's fold. It assumes nothing about its parent.
 *
 * Two places were tried (the owner picks on the Review Desk):
 *
 * - `yard`: a small card on the yard by the HUD, folded to one line ("First
 *   steps 2/4") and opened with a tap, so the next step is always one tap
 *   away without opening a window (built; {@link CHECKLIST_PLACEMENT});
 * - `events`: a card under the Rookie Pass on the Events page.
 *
 * "Join the Discord": with "Connect Discord" on, its button opens that window
 * and the step ticks once connected. While that is off the game cannot see
 * who joined: the button opens the invite in a new tab and ticks the step.
 */

export type ChecklistPlacement = "yard" | "events";

/**
 * Where the list shows. `?checklist=events` (or `yard`) on the page's address
 * swaps it, for the Review Desk's pictures.
 */
export const checklistPlacement = (search: string = globalThis.location?.search ?? ""): ChecklistPlacement => {
  const asked = new URLSearchParams(search).get("checklist");
  return asked === "events" || asked === "yard" ? asked : CHECKLIST_PLACEMENT;
};

/** The place built for players. */
export const CHECKLIST_PLACEMENT: ChecklistPlacement = "yard";

export const CHECKLIST_TITLE = "First steps";

/** Each step's words. */
export const CHECKLIST_WORDS: Readonly<Record<ChecklistStepId, string>> = {
  townHall: "Town Hall level 2",
  hatchery: "Build a Hatchery",
  tribe: "Flatten a tribe",
  discord: "Join the Discord",
};

const TOWN_HALL = 14;
const HATCHERY = 13;

/**
 * The steps with the yard's own facts on top: Town Hall 2 and a Hatchery
 * tick the moment the yard has them, before the next read of the list.
 */
export const liveSteps = (
  status: StarterChecklistStatus,
  buildings: readonly Pick<YardBuilding, "type" | "level">[],
  discordTapped = false,
): StarterChecklistStatus["steps"] =>
  status.steps.map((step) => {
    if (step.done) return step;
    if (step.id === "townHall") return { ...step, done: buildings.some((one) => one.type === TOWN_HALL && one.level >= 2) };
    if (step.id === "hatchery") return { ...step, done: buildings.some((one) => one.type === HATCHERY && one.level >= 1) };
    if (step.id === "discord") return { ...step, done: discordTapped || discordLink()?.linked === true };
    return step;
  });

const stepPicture = (id: ChecklistStepId): HTMLElement => {
  if (id === "discord") return gameIcon("friends", { size: 24, decorative: true, className: "checklist__picture" });
  if (id === "townHall") return gameIcon("townhall", { size: 24, decorative: true, className: "checklist__picture" });
  const image = el("img", "checklist__picture");
  image.alt = "";
  image.decoding = "async";
  image.width = 28;
  image.height = 28;
  // The Modern button art in both looks: Classic's Flash button is a white tile.
  image.src = id === "hatchery" ? buildPicture(HATCHERY, "main", false).url : artUrl("/tribes/legionnaire-256.png");
  return image;
};

const FOLDED_KEY = "bymr.checklistFolded";

/** Whether the yard's card was left folded on this device. */
export const readChecklistFolded = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(FOLDED_KEY) === "1";
  } catch {
    return false;
  }
};

/** Keeps the yard card's fold on this device. */
export const saveChecklistFolded = (folded: boolean): void => {
  try {
    globalThis.localStorage?.setItem(FOLDED_KEY, folded ? "1" : "0");
  } catch {
    // No storage: it opens again next visit.
  }
};

export interface ChecklistOptions {
  readonly placement: ChecklistPlacement;
  /** The yard card is folded to its one line. */
  readonly folded?: boolean;
  readonly onFold?: (folded: boolean) => void;
  /** "Join the Discord" tapped (the link itself opens the invite). */
  readonly onDiscord: () => void;
  /** With "Connect Discord" on: opens its window in place of the invite. */
  readonly onConnectDiscord?: () => void;
}

/** The card (either place). */
export const starterChecklistCard = (steps: StarterChecklistStatus["steps"], options: ChecklistOptions): HTMLElement => {
  const done = steps.filter((step) => step.done).length;
  const yard = options.placement === "yard";
  // On the yard `kit win-checklist`: the junkyard kit, small (kit-toasts.css; window roll-out batch 11).
  const card = el(yard ? "aside" : "section", yard ? "checklist checklist--yard kit win-checklist" : "checklist checklist--inline");
  card.dataset["checklist"] = options.placement;
  const titleText = `${CHECKLIST_TITLE} ${done}/${steps.length}`;

  const list = el("ol", "checklist__steps");
  list.id = `checklist-steps-${options.placement}`;
  for (const [index, step] of steps.entries()) {
    const item = el("li", `checklist__step${step.done ? " checklist__step--done" : ""}`);
    item.dataset["step"] = step.id;
    const mark = step.done
      ? eventsArt("tick", 20, "checklist__mark")
      : el("span", "checklist__mark checklist__mark--open", String(index + 1));
    const words = el("span", "checklist__words", CHECKLIST_WORDS[step.id]);
    item.append(mark, stepPicture(step.id), words);
    const onConnect = options.onConnectDiscord;
    if (step.id === "discord" && !step.done && onConnect) {
      const connect = el("button", "btn btn--primary checklist__join", "Join");
      connect.type = "button";
      connect.setAttribute("aria-label", "Join the Discord");
      connect.addEventListener("click", () => onConnect());
      item.append(connect);
    } else if (step.id === "discord" && !step.done) {
      const join = el("a", "btn btn--primary checklist__join", "Join");
      join.href = DISCORD_URL;
      join.target = "_blank";
      join.rel = "noopener noreferrer";
      join.setAttribute("aria-label", "Join the Discord (opens in a new tab)");
      join.addEventListener("click", () => options.onDiscord());
      item.append(join);
    }
    item.setAttribute("aria-label", `${CHECKLIST_WORDS[step.id]}: ${step.done ? "done" : "to do"}`);
    list.append(item);
  }

  if (yard) {
    const head = el("button", "checklist__head");
    head.type = "button";
    head.setAttribute("aria-controls", list.id);
    const folded = options.folded === true;
    head.setAttribute("aria-expanded", String(!folded));
    head.append(
      gameIcon("goals", { size: 24, decorative: true, className: "checklist__head-icon" }),
      el("span", "checklist__title", CHECKLIST_TITLE),
      el("span", "checklist__count", `${done}/${steps.length}`),
      el("span", "checklist__chevron"),
    );
    head.title = folded ? `${titleText}: show` : `${titleText}: hide`;
    list.hidden = folded;
    card.classList.toggle("checklist--folded", folded);
    head.addEventListener("click", () => options.onFold?.(!folded));
    card.append(head, list);
  } else {
    const head = el("div", "checklist__inline-head");
    head.append(el("h3", "checklist__heading", CHECKLIST_TITLE), el("span", "checklist__count", `${done}/${steps.length}`));
    card.append(head, list);
  }
  return card;
};
