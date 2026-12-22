import type { LoginTip } from "@/game/loginPrompt/loginTips";

/** A tip's few words: why it came, what it suggests, and its button. */
export interface TipWords {
  readonly why: string;
  readonly ask: string;
  readonly button: string;
}

/**
 * Flash's words cut down: "Put your Monster Locker to work! Your Monster
 * Locker is sitting idle, you should start unlocking the Crabatron."
 */
export const tipWords = (tip: LoginTip, buildingName: string): TipWords => {
  const name = tip.monster?.name ?? buildingName;
  switch (tip.kind) {
    case "locker":
      return { why: "Your Locker is idle!", ask: `Unlock ${name}?`, button: "Open Locker" };
    case "academy":
      return { why: "Your Academy is idle!", ask: `Train ${name}?`, button: "Open Academy" };
    case "lab":
      return { why: "Your Lab is idle!", ask: `Power up ${name}?`, button: "Open Lab" };
    case "hatchery":
      return { why: "Your Hatchery is empty!", ask: `Hatch ${name}?`, button: "Open Hatchery" };
    case "upgrade":
      return { why: "A worker is free!", ask: `Upgrade ${name}?`, button: "See upgrade" };
  }
};
