import type { DominionView } from "@/api/events";
import { el } from "@/ui/dom";
import { formatCountdown } from "@/ui/format";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import "./dominion.css";

export const DOMINION_TITLE = "Monster Dominion";
export const DOMINION_REGISTER_KEY = "dominion:register";
export const DOMINION_IDENTITY_TEXT =
  "Play under an alias. Only your world sees your username after the event.";

const PHASE_TEXT: Record<DominionView["phase"], string> = {
  registration: "Registration open",
  expansion: "Day 1 · Expansion",
  battle: "Battle phase",
  finale: "Final 72 hours",
  results: "Season complete",
};

const TIME_LABEL: Record<DominionView["phase"], string> = {
  registration: "Registration closes in",
  expansion: "Battle phase begins in",
  battle: "Final scoring begins in",
  finale: "Season ends in",
  results: "",
};

interface DominionActions {
  claiming: boolean;
  refusal: string | null;
  onRegister: (() => void) | null;
  onPractice?: () => void;
  onPlay?: () => void;
  onPrepare?: () => void;
}

const timeText = (label: string, remaining: number): string =>
  remaining > 0 ? `${label} ${formatCountdown(remaining)}` : "Updating event status…";

/** No place in this season any more: it has begun, or the owner closed registration early. */
const closedTo = (view: DominionView): boolean =>
  !view.registered && view.phase !== "results" && (view.phase !== "registration" || view.registrationOpen === false);

export const dominionTime = (view: DominionView, now: number): HTMLElement | null => {
  if (view.nextAt === null || view.phase === "results") return null;
  if (view.phase === "registration" && (view.registered || closedTo(view))) {
    return countdown("Event starts in", view.nextAt, now);
  }
  return countdown(TIME_LABEL[view.phase], view.nextAt, now);
};

const countdown = (label: string, nextAt: number, now: number): HTMLElement => {
  const line = el("p", "events-card__countdown dominion-time", timeText(label, nextAt - now));
  line.dataset["dominionNext"] = String(nextAt);
  line.dataset["dominionLabel"] = label;
  return line;
};

export const tickDominion = (root: HTMLElement, now: number): void => {
  for (const line of root.querySelectorAll<HTMLElement>("[data-dominion-next]")) {
    line.textContent = timeText(line.dataset["dominionLabel"] ?? "", Number(line.dataset["dominionNext"]) - now);
  }
};

export const dominionStatusText = (view: DominionView): string =>
  closedTo(view) ? "Registration closed"
    : view.phase === "registration" && view.registered ? "You're registered" : PHASE_TEXT[view.phase];

export const dominionRegisterButton = (view: DominionView, actions: DominionActions): HTMLButtonElement | null => {
  if (view.phase !== "registration" || view.registered || closedTo(view) || !actions.onRegister) return null;
  const button = el("button", "btn btn--primary dominion-register", actions.claiming ? "Registering…" : "Register");
  button.type = "button";
  button.disabled = actions.claiming;
  button.addEventListener("click", actions.onRegister);
  return button;
};

export const dominionPracticeButton = (view: DominionView, actions: DominionActions): HTMLButtonElement | null => {
  if (view.practice !== true || !actions.onPractice) return null;
  const button = el("button", "btn btn--primary dominion-play", "Play vs bots");
  button.type = "button";
  button.addEventListener("click", actions.onPractice);
  return button;
};

export const dominionWorldButton = (view: DominionView, actions: DominionActions): HTMLButtonElement | null => {
  if (!actions.onPlay || view.unplayed || !view.registered || view.world === null || view.phase === "registration") return null;
  const label = view.phase === "results" ? "View standings" : "Enter world";
  const button = el("button", "btn btn--primary dominion-world-entry", label);
  button.type = "button";
  button.addEventListener("click", actions.onPlay);
  return button;
};

export const dominionPrepareButton = (view: DominionView, actions: DominionActions): HTMLButtonElement | null => {
  if (!actions.onPrepare || !view.registered || view.phase !== "registration") return null;
  const button = el("button", "btn btn--primary dominion-prepare", "Prepare yard");
  button.type = "button";
  button.addEventListener("click", actions.onPrepare);
  return button;
};

export function enterDominionPractice(close: () => void): void {
  void import("@/ui/dominion/Dominion").then(({ openDominionPractice }) => {
    close();
    openDominionPractice();
  });
}

export function enterDominionWorld(close: () => void, view: DominionView): void {
  if (view.world === null || !view.registered || view.phase === "registration") return;
  const results = view.phase === "results"
    ? new Map(view.players.flatMap(p => p.username ? [[p.alias, p.username] as const] : []))
    : undefined;
  const session = { startsAt: view.startsAt, world: view.world, ...(results && { results }) };
  void import("@/ui/dominion/Dominion").then(({ openDominionWorld }) => {
    close();
    openDominionWorld(session);
  });
}

export function prepareDominionYard(close: () => void, startsAt: number): void {
  void import("../dominion/Dominion").then(({ openPreparation }) => {
    close();
    openPreparation(startsAt);
  });
}

export const dominionRefusal = (message: string | null): HTMLElement | null => {
  if (!message) return null;
  const line = el("p", "events-refusal", message);
  line.setAttribute("role", "alert");
  return line;
};

const ruleSection = (title: string, text: string): HTMLElement => {
  const section = el("section", "dominion-rules__section");
  section.append(el("h5", "dominion-rules__heading", title), el("p", "dominion-rules__text", text));
  return section;
};

const KEY_RULES: readonly [GameIconName, string, string][] = [
  ["speedup", "10×", "Hatching speed"],
  ["overdrive", "5×", "Resource production"],
  ["swords", "100", "Attacks per day"],
  ["empire", "72 hours", "Final scoring window"],
];

const dominionRules = (): HTMLElement => {
  const rules = el("section", "dominion-rules");
  const yard = el("div", "dominion-rules__yard");
  yard.append(
    gameIcon("townhall", { size: 32, decorative: true, className: "dominion-rules__yard-icon" }),
    ruleSection("Your starting yard",
      "Your separate event yard has a Level 10 Town Hall, max-level buildings and blocks, full fortification and full resource storage. Every monster and Lab ability is unlocked. Your housing starts empty."),
  );

  const stats = el("ul", "dominion-rules__stats");
  stats.setAttribute("aria-label", "Event boosts and limits");
  for (const [icon, value, label] of KEY_RULES) {
    const stat = el("li", "dominion-rules__stat");
    const words = el("span", "dominion-rules__stat-words");
    words.append(el("strong", "dominion-rules__number", value), el("span", "dominion-rules__label", label));
    stat.append(gameIcon(icon, { size: 24, decorative: true }), words);
    stats.append(stat);
  }

  const details = el("div", "dominion-rules__details");
  details.append(
    ruleSection("Before the draw",
      "Register here, then choose Prepare yard to arrange buildings and select your starting champion. Everyone starts with the same layout. Hatching, production and bunker loading begin on Day 1."),
    ruleSection("Day 1 · Claim territory",
      "Scout through the Fog of War. Every unclaimed land tile holds a Wild Monster camp you can capture. The map wraps in every direction. You can’t move your main yard."),
    ruleSection("Attacking players",
      "PvP opens on Day 2. Raid players and take their outposts. Manual and Repeat attacks against players and tribes share 100 attacks each day. Unused attacks expire. Deployed monsters are spent. Time your waves and Catapult shots. Defend your resources with bunkers and start repairs after raids."),
    ruleSection("Champions",
      "Pick a Level 6 champion, including Krampus. Level 5 Krallen fights alongside them. Switch once per day. All abilities and food bonuses are maxed. No feeding is needed. Full recovery takes one hour."),
    ruleSection("Resources and building",
      "Main yards and outposts produce resources at 5× speed. Spend resources on Regular, Mega or Ultra Kits at their usual levels. Construction, upgrades and fortification finish instantly."),
    ruleSection("Outposts",
      "Each outpost adds 10M storage per resource and extends your attack range and army capacity. Keep or edit the captured layout. Outposts retain 8-hour damage protection and 12-hour takeover protection."),
    ruleSection("How to win",
      "No alliances or Shiny spending. Your world ranks you by your average Empire Points over the final 72 hours. Scores are recorded hourly. Finishing first earns the Dominion Champion title in the shared event. Practice awards no prizes."),
  );
  rules.append(el("h4", "dominion-rules__title", "Season rules"), yard, stats, details);
  return rules;
};

export const dominionCard = (view: DominionView, now: number, actions: DominionActions): HTMLElement => {
  const card = el("article", "events-card events-card--dominion");
  card.append(
    el("h3", "events-card__title", DOMINION_TITLE),
    el("p", "dominion-description", "14-day free-for-all on Map Room 2"),
  );
  if (view.phase !== "registration" || view.registered || closedTo(view)) {
    card.append(el("p", "dominion-status", dominionStatusText(view)));
  }
  const play = dominionWorldButton(view, actions);
  const prepare = dominionPrepareButton(view, actions);
  if (play) card.append(play);
  if (prepare) card.append(prepare);

  if (closedTo(view)) {
    card.append(el("p", "dominion-description", "Registration is closed for this season. You can join the next one."));
  } else if (view.phase === "registration") {
    if (view.registered) card.append(el("p", "dominion-description", "Your world and alias appear when the event starts."));
  } else if (!view.registered) {
    card.append(el("p", "dominion-description", "Registration is closed for this season."));
  } else if (view.world !== null) {
    const reveal = view.phase === "results";
    card.append(el("h4", "dominion-world", `World ${view.world} roster`));
    if (view.players.length > 0) {
      const list = el("ul", "dominion-roster");
      list.setAttribute("aria-label", "World roster");
      for (const player of view.players) {
        const row = el("li", "dominion-roster__player");
        row.append(el("span", "dominion-roster__alias", player.alias));
        if (player.you) row.append(el("span", "dominion-roster__you", "You"));
        if (reveal && player.username) row.append(el("span", "dominion-roster__name", player.username));
        list.append(row);
      }
      card.append(list);
    }
  } else {
    card.append(el("p", "dominion-description", view.phase === "results" ? "No world was assigned." : "Your world assignment is pending."));
  }

  if (view.phase !== "results" && !closedTo(view)) {
    card.append(el("p", "dominion-description", DOMINION_IDENTITY_TEXT));
  }
  const time = dominionTime(view, now);
  const button = dominionRegisterButton(view, actions);
  const practice = dominionPracticeButton(view, actions);
  if (practice) {
    if (play || prepare || button) practice.classList.replace("btn--primary", "btn--ghost");
    card.append(practice);
  }
  if (button && time) {
    const row = el("div", "dominion-signup");
    row.append(time, button);
    card.append(row);
  } else {
    if (time) card.append(time);
    if (button) card.append(button);
  }
  const refusal = dominionRefusal(actions.refusal);
  if (refusal) card.append(refusal);
  card.append(dominionRules());
  return card;
};
