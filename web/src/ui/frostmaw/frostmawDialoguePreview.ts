import { classicLook, setClassicLook } from "@/game/classicLook";
import type { WastelandEndMoment } from "@/game/raid/frostmawLines";
import { frostmawSaying } from "@/game/raid/frostmawVoice";
import { frostmawDialogue, frostmawStartDialogue } from "./frostmawDialogue";

/** A moment the preview shows: an end of battle, or the start ("wastelandStart", "angryStart" for an angry yard). */
export type FrostmawPreviewMoment = WastelandEndMoment | "wastelandStart" | "angryStart";

/**
 * DEV and the layout check: Frostmaw's word after a Frozen Wasteland battle
 * (`frostmawDialogue`, his two answers), his longest line by default, or his
 * line as the battle starts (`frostmawStartDialogue`), in the look asked for.
 * Returns its close, which puts the look back.
 */
export const previewFrostmawDialogue = (
  host: HTMLElement,
  moment: FrostmawPreviewMoment = "mapCleared",
  look?: "modern" | "classic",
): (() => void) => {
  const root = document.documentElement;
  const was = { classic: classicLook(), skin: root.dataset["skin"] };
  if (look) {
    setClassicLook(look === "classic");
    root.dataset["skin"] = look === "classic" ? "flash" : "scrap";
  }
  const popup =
    moment === "wastelandStart" || moment === "angryStart"
      ? frostmawStartDialogue(host, frostmawSaying("wastelandStart"), moment === "angryStart")
      : frostmawDialogue(host, frostmawSaying(moment));
  return () => {
    popup.close();
    if (!look) return;
    setClassicLook(was.classic);
    if (was.skin === undefined) delete root.dataset["skin"];
    else root.dataset["skin"] = was.skin;
  };
};
