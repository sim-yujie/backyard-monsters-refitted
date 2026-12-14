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
 * OWNER (Review Desk frostmaw-lines2, 13 Dec 2026): take A of every moment,
 * a line as each Wasteland battle starts ("Welcome to my backyard"), and two
 * player answers after each Wasteland battle, as Moloch's answer button: a
 * trash talk and a polite one ({@link FROSTMAW_ANSWERS}). The trash talk
 * makes the next Wasteland yard angry (towers +1 level, loot +25%, decided
 * and kept on the server, desk frostmaw-lines3); the polite one changes
 * nothing.
 *
 * OWNER (13 Dec 2026, Patch 11.4 review): the two answers come only after a
 * battle that cleared its yard (a yard, a Keep, the Throne, the whole map).
 * After a loss he still says his line, with one OK button and no anger
 * ({@link FROSTMAW_LOST_REPLY}). No hint line under the answers: the trash
 * talk's button carries a warning sign and a glowing red edge instead.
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
  /** A Wasteland battle's end that cleared a yard (not a Keep or the Throne). Every time. */
  | "yardWon"
  /** A Wasteland battle's end that left its yard standing. Every time. */
  | "yardLost"
  /**
   * A friend's help that took a called yard to 89%, where helpers stop (owner,
   * 13 Dec 2026: only the caller clears it). Every time. One OK, no answers.
   */
  | "yardWeakened"
  /** A Wasteland battle's end that cleared a Keep (ring 4 of 5). Every time (six on a map). */
  | "keepCleared"
  /** A Wasteland battle's end that cleared the Ice Throne. Once a map. */
  | "throneCleared"
  /** A Wasteland battle's end that cleared the last of the map's 43 yards. Once a map. */
  | "mapCleared"
  /** A Wasteland battle's start, as the yard opens for the attack (as Moloch's Descent taunt). Every time. */
  | "wastelandStart";

/** The moments after a Wasteland battle. */
export type WastelandEndMoment = "yardWon" | "yardLost" | "yardWeakened" | "keepCleared" | "throneCleared" | "mapCleared";

/** The moments after a Wasteland battle that cleared its yard: where the player answers him ({@link FROSTMAW_ANSWERS}). */
export type WastelandClearMoment = Exclude<WastelandEndMoment, "yardLost" | "yardWeakened">;

/** Whether the player answers him at this end: only after a clear (owner, 13 Dec 2026). */
export const isClearMoment = (moment: WastelandEndMoment): moment is WastelandClearMoment =>
  moment !== "yardLost" && moment !== "yardWeakened";

/** What Frostmaw says at each moment: one or two short lines. */
export const FROSTMAW_LINES: Readonly<Record<FrostmawMoment, readonly string[]>> = {
  step1: ["This yard burns too warm.", "I will fix that."],
  step2: ["You saw us. Good.", "Keep your fires lit. It makes you easy to find."],
  step3: ["Those were only my small ones.", "The big ones are still hungry."],
  step4: ["Still standing?", "Then next time I bring a friend."],
  step5: ["Now you know my name.", "Winter is not over yet."],
  yardWon: ["One camp. I have plenty more."],
  yardLost: ["Run home and warm up.", "Come back with more monsters."],
  // The caller's name in place of "Your friend" when it is known ({@link yardWeakenedLines}).
  yardWeakened: ["Weakened, not beaten.", "Your friend still has to face me."],
  keepCleared: ["You broke a Keep.", "The Throne will not be so easy."],
  throneCleared: ["Fine. Keep the chair.", "Winter comes back every year."],
  mapCleared: ["Every camp in my Wasteland, flattened.", "Enjoy the quiet. It won't last."],
  wastelandStart: ["Welcome to my backyard.", "Mind the ice."],
};

/**
 * His words to a helper who weakened a friend's yard, with the caller's
 * player name (owner, 13 Dec 2026: "Change 'your friend' to the actual
 * username"); with no name, {@link FROSTMAW_LINES}' "Your friend".
 */
export const yardWeakenedLines = (name?: string | null): readonly string[] => {
  const who = typeof name === "string" ? name.trim() : "";
  return who === "" ? FROSTMAW_LINES.yardWeakened : [FROSTMAW_LINES.yardWeakened[0]!, `${who} still has to face me.`];
};

/** The player's two answers after a Wasteland battle: at most about 25 characters each. */
export interface FrostmawAnswers {
  /** Trash talk: he gets angry, and the next Wasteland yard is harder and richer. */
  readonly trash: string;
  /** Polite: nothing changes. */
  readonly polite: string;
}

/**
 * What the player can answer after each Wasteland battle that cleared its
 * yard (owner, 13 Dec 2026), where Moloch's popup has the player's one answer
 * (`descentText.ts`). The polite answers are the draft's suggestions. A loss
 * has none: one OK ({@link FROSTMAW_LOST_REPLY}).
 */
export const FROSTMAW_ANSWERS: Readonly<Record<WastelandClearMoment, FrostmawAnswers>> = {
  yardWon: { trash: "Plenty more to smash!", polite: "Next camp!" },
  keepCleared: { trash: "Your Throne is next!", polite: "Well fought." },
  throneCleared: { trash: "It's my chair now!", polite: "Good fight, Frostmaw." },
  mapCleared: { trash: "Your ice is mine now!", polite: "See you next winter!" },
};

/** The player's one answer to his line as a Wasteland battle starts (the draft's). */
export const FROSTMAW_START_REPLY = "Watch me!";

/** The one button after a battle that left its yard standing: no answer, no anger (owner, 13 Dec 2026). */
export const FROSTMAW_LOST_REPLY = "OK";

/** On the battle's start when he is angry (the player's trash talk after their last battle). */
export const FROSTMAW_ANGRY_NOTE = "Frostmaw is angry: towers +1 level, loot +25%.";

/** The name over his lines once he is revealed (the chain's step 5 on). */
export const FROSTMAW_SPEAKER = "Frostmaw";

/** The name over his lines while he is still hidden (steps 1 to 4). */
export const HIDDEN_SPEAKER = "???";

/** The moments that come before the reveal: his silhouette and "???", never his name or face. */
export const HIDDEN_MOMENTS: ReadonlySet<FrostmawMoment> = new Set(["step1", "step2", "step3", "step4"]);
