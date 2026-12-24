import type { RaidResult } from "@/api/raid";
import { GIFT_TITLE, GIFT_TRIBE } from "@/game/gift/christmasGift";
import { TROJAN_TRIBE } from "@/game/trojan/trojanHorse";
import { TROJAN_TITLE } from "@/game/trojan/trojanText";

/**
 * The closing letters of the two traps (beta 13, owner 24 Dec 2026: "feels a
 * bit abrupt after it ends"): every word of them, in one place. They take the
 * plain result's place after a Trojan Horse's or a Christmas present's fight
 * (`raidResultPopup`), with the same facts under them. The four letters' lines are the owner's own.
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
  result: Pick<RaidResult, "tribe" | "defended" | "from">,
  playerName: string,
): TrapLetter => {
  const { defended } = result;
  const words = { dear: `Dear ${playerName || NO_NAME},`, verdict: defended ? HELD : NOT_HELD };
  if (result.tribe === GIFT_TRIBE) {
    return {
      ...words,
      title: GIFT_TITLE,
      lines: defended
        ? "Noooo. Not our giant Pokey! We've worked on it all year long."
        : "We hope you liked our present. Your yard certainly did not.",
      signed: `Merry Christmas from the ${result.from ?? NO_SENDER} tribe`,
    };
  }
  return {
    ...words,
    title: TROJAN_TITLE,
    lines: defended
      ? "Noooo. That was supposed to work. This won't be the last you hear from us."
      : "Never attack us again. We hope you learnt your lesson.",
    signed: "The wild monsters",
  };
};
