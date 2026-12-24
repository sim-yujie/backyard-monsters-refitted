import type { RaidResult } from "@/api/raid";
import { GIFT_TITLE, GIFT_TRIBE } from "@/game/gift/christmasGift";
import { TROJAN_TRIBE } from "@/game/trojan/trojanHorse";
import { TROJAN_TITLE } from "@/game/trojan/trojanText";

/**
 * The closing letters of the two traps (beta 13, owner 24 Dec 2026: "feels a
 * bit abrupt after it ends"): every word of them, in one place. They take the
 * plain result's place after a Trojan Horse's or a Christmas present's fight
 * (`raidResultPopup`), with the same facts under them.
 *
 * The horse's sender is always "the wild monsters", never a tribe
 * (`docs/design/trojan-horse.md` §6); the present's is the tribe it came from.
 */
export interface TrapLetter {
  /** The window's title sign: the opening letter's own. */
  readonly title: string;
  readonly dear: string;
  readonly lines: string;
  readonly signed: string;
  /** Whether the yard held, over its health bar. */
  readonly verdict: string;
}

/** Who a present with no known sender is from, as the opening letter falls back to. */
const NO_SENDER = "Kozu";
const NO_NAME = "Monster Tamer";

const HELD = "Yard defended!";
const NOT_HELD = "Defence failed";

/** Whether a landed fight was sprung from the horse or the present, and ends with a letter. */
export const isTrapResult = (result: Pick<RaidResult, "tribe">): boolean =>
  result.tribe === TROJAN_TRIBE || result.tribe === GIFT_TRIBE;

export const trapLetter = (
  result: Pick<RaidResult, "tribe" | "defended" | "stolen" | "from">,
  playerName: string,
): TrapLetter => {
  const { defended } = result;
  const words = { dear: `Dear ${playerName || NO_NAME},`, verdict: defended ? HELD : NOT_HELD };
  if (result.tribe === GIFT_TRIBE) {
    return {
      ...words,
      title: GIFT_TITLE,
      lines: defended
        ? "You broke our giant Pokey! We worked on it all year."
        : "We hope you liked our present. Your yard did not.",
      signed: `Merry Christmas from the ${result.from ?? NO_SENDER} tribe`,
    };
  }
  // Thanked for loot only when some was taken.
  const looted = Object.values(result.stolen).some((amount) => amount > 0);
  return {
    ...words,
    title: TROJAN_TITLE,
    lines: defended
      ? "That was supposed to work. We want our horse back."
      : `Never open a gift horse.${looted ? " Thank you for the loot." : ""}`,
    signed: "The wild monsters",
  };
};
