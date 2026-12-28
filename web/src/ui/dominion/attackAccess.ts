import type { PracticeCell, PracticeView } from "@/api/dominionTypes";

/** Same rules on the map and in Look inside. Only the server can reserve a battle. */
export function attackRefusal(state: PracticeView, site?: PracticeCell | null): string | null {
  if (!site || site.mine) return "Choose another yard.";
  if (state.preparing) return "Available when the event begins.";
  if (state.now >= state.endsAt) return "The season is over.";
  // A disconnected player's own reservation has already used an attack.
  if (state.attack) return state.attack.cell === site.id ? null : "Finish your current battle first.";
  if (site.kind !== "wild" && state.day === 1) return "Attacks on other players open on Day 2.";
  if (!site.inRange) return "Outside your Flinger's range.";
  const wait = (site.waitUntil ?? 0) - state.now;
  if (wait > 0) return `Your last attack on this player landed no monsters. Try again in ${Math.ceil(wait / 60)} min.`;
  if ((site.battleEndsAt ?? 0) > state.now) return "This yard is under attack.";
  if (site.shieldUntil > state.now) return "This yard is protected.";
  if (site.damage >= 100) return "This yard is destroyed.";
  if (state.attacksLeft <= 0) return "No attacks left today.";
  return null;
}

/** The way back to a battle left unfinished. Map Room 2 has no other shortcuts, so neither does the event's map. */
export function attackShortcut(view: PracticeView) {
  const active = view.attack;
  return active && { site: active.yard, label: active.events.length || active.tick ? "Finish battle" : "Return to battle" };
}
