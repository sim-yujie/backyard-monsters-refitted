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

export function attackShortcut(view: PracticeView) {
  const active = view.attack;
  if (active) return { site: active.yard, label: active.events.length || active.tick ? "Finish battle" : "Return to battle" };
  const eligible = (site: PracticeCell) => attackRefusal(view, site) === null;
  if (view.day > 1) {
    const rival = view.cells.find(s => s.kind === "main" && eligible(s));
    if (rival) return { site: rival, label: "Rival in range" };
  }
  const camps = view.cells.filter(s => s.kind === "wild" && eligible(s));
  const trainer = camps.find(s => s.name.includes("Training camp"));
  if (trainer) return { site: trainer, label: "Training camp" };
  // Prefer a cheap capture when the trainer is already destroyed or taken.
  const camp = camps.reduce<PracticeCell | undefined>((best, next) =>
    !best || next.captureCost < best.captureCost ? next : best, undefined);
  return camp && { site: camp, label: "Camp in range" };
}
