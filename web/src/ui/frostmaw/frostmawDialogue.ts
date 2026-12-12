import { FROSTMAW_REPLY } from "@/game/raid/frostmawLines";
import type { FrostmawSaying } from "@/game/raid/frostmawVoice";
import { speakerDialogue } from "@/ui/inferno/DescentScreens";
import type { Popup } from "@/ui/Popup";
import { frostmawFace } from "./FrostmawSays";

/**
 * Frostmaw's word after a Frozen Wasteland battle (owner, 12 Dec 2026: "after
 * a battle is completed just like moloch's lines in the descent yards"):
 * Moloch's Descent popup (`speakerDialogue`), with Frostmaw's face, name and
 * one or two lines, and {@link FROSTMAW_REPLY} as its button. It opens over
 * the attack's end panel once the server has landed the attack
 * (`attack/plugins/end.ts`).
 */
export const frostmawDialogue = (host: HTMLElement, saying: FrostmawSaying, onClose: () => void = () => {}): Popup =>
  speakerDialogue(
    host,
    {
      name: saying.speaker,
      portrait: frostmawFace(saying.hidden),
      words: saying.lines,
      reply: FROSTMAW_REPLY,
      className: "inferno-popup--frostmaw",
    },
    onClose,
  );
