/**
 * EVERY LINE FROSTMAW SAYS (owner, 12 Dec 2026: "he never talks to players").
 * This file is the only place his words live: change a line here and every
 * screen that shows it changes with it. The owner picks and edits them on the
 * Review Desk (draft: review-desk/drafts/frostmaw-lines.md).
 *
 * Each moment is one short saying: one line, or two (each its own line on
 * screen). Where and when each shows is in `frostmawVoice.ts`
 * ({@link FrostmawMoment}'s notes below say it in short).
 *
 * Rules for a line: short, plain, in character (the Frost Shaman of a wild
 * monster tribe, never Krampus, who is his champion); no spoilers: before
 * step 5 he has no name ("???") and says nothing of Krampus by name, the
 * Wasteland or the rift; the chain's lines never mention the Wasteland at all
 * (it may still be switched off when a player reaches step 5).
 *
 * PLACEHOLDERS (12 Dec 2026): take A of each moment from the draft, until the
 * owner's edit comes back.
 */

/** A moment Frostmaw speaks at. */
export type FrostmawMoment =
  /** The chain's step 1, on the yard: as the storm scene ends (the shaman walked off). Once. Unnamed. */
  | "step1"
  /** Step 2, on the yard: as the scene with Krampus's shadow ends. Once. Unnamed. */
  | "step2"
  /** Step 3, the first frozen raid: its leaving words, on the popup after the result. Once. Unnamed. */
  | "step3"
  /** Step 4, the second frozen raid: the same popup. Once. Unnamed. */
  | "step4"
  /** Step 5, Krampus's raid: the same popup, after the reveal. Once. Named. */
  | "step5"
  /** The Frozen Wasteland's map room opened (own map, not back from an attack). Once a day. */
  | "enter"
  /** A Wasteland battle's end that cleared a yard (not a Keep or the Throne). Every time. */
  | "yardWon"
  /** A Wasteland battle's end that left its yard standing. Every time. */
  | "yardLost"
  /** A Wasteland battle's end that cleared a Keep (ring 4 of 5). Every time (six on a map). */
  | "keepCleared"
  /** A Wasteland battle's end that cleared the Ice Throne. Once a map. */
  | "throneCleared"
  /** A Wasteland battle's end that cleared the last of the map's 43 yards. Once a map. */
  | "mapCleared";

/** What Frostmaw says at each moment: one or two short lines. */
export const FROSTMAW_LINES: Readonly<Record<FrostmawMoment, readonly string[]>> = {
  step1: ["This yard burns too warm.", "I will fix that."],
  step2: ["You saw us. Good.", "Keep your fires lit. It makes you easy to find."],
  step3: ["Those were only my small ones.", "The big ones are still hungry."],
  step4: ["Still standing?", "Then next time I bring a friend."],
  step5: ["Now you know my name.", "Winter is not over yet."],
  enter: ["Welcome to my backyard.", "Mind the ice."],
  yardWon: ["One camp. I have plenty more."],
  yardLost: ["Run home and warm up.", "Come back with more monsters."],
  keepCleared: ["You broke a Keep.", "The Throne will not be so easy."],
  throneCleared: ["Fine. Keep the chair.", "Winter comes back every year."],
  mapCleared: ["Every camp in my Wasteland, flattened.", "Enjoy the quiet. It won't last."],
};

/**
 * The button under his words after a Wasteland battle, where Moloch's popup
 * has the player's answer (`descentText.ts`). One plain word until the owner
 * gives him answers of his own.
 */
export const FROSTMAW_REPLY = "OK";

/** The name over his lines once he is revealed (the chain's step 5 on). */
export const FROSTMAW_SPEAKER = "Frostmaw";

/** The name over his lines while he is still hidden (steps 1 to 4). */
export const HIDDEN_SPEAKER = "???";

/** The moments that come before the reveal: his silhouette and "???", never his name or face. */
export const HIDDEN_MOMENTS: ReadonlySet<FrostmawMoment> = new Set(["step1", "step2", "step3", "step4"]);
