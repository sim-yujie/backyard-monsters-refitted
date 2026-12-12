import { classicLook, setClassicLook } from "@/game/classicLook";
import type { FrostmawMoment } from "@/game/raid/frostmawLines";
import { frostmawSaying } from "@/game/raid/frostmawVoice";
import { frostmawDialogue } from "./frostmawDialogue";

/**
 * DEV and the layout check: Frostmaw's word after a Frozen Wasteland battle
 * (`frostmawDialogue`), his longest line by default, in the look asked for.
 * Returns its close, which puts the look back.
 */
export const previewFrostmawDialogue = (
  host: HTMLElement,
  moment: FrostmawMoment = "mapCleared",
  look?: "modern" | "classic",
): (() => void) => {
  const root = document.documentElement;
  const was = { classic: classicLook(), skin: root.dataset["skin"] };
  if (look) {
    setClassicLook(look === "classic");
    root.dataset["skin"] = look === "classic" ? "flash" : "scrap";
  }
  const popup = frostmawDialogue(host, frostmawSaying(moment));
  return () => {
    popup.close();
    if (!look) return;
    setClassicLook(was.classic);
    if (was.skin === undefined) delete root.dataset["skin"];
    else root.dataset["skin"] = was.skin;
  };
};
