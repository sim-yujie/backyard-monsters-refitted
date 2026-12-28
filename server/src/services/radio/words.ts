import { WAITING_MOST } from "../../config/RadioTowerConfig.js";

/** A Discord message's longest text (Create Message: "up to 2000 characters"). */
const DISCORD_MAX = 2000;

/**
 * Every word the Radio Tower sends (docs/design/radio-tower.md). Names go
 * through {@link safe}: nothing a player types can become a mention, a link
 * or formatting. A private message is told by its sender alone.
 */

/** `text` as Discord shows it letter for letter: every sign escaped, on one line. */
export const safe = (text: string): string =>
  text
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/[!-/:-@[-`{-~]/g, "\\$&")
    .trim();

/** What an alert keeps, by kind (`radio_alert.detail`). */
export interface AttackDetail {
  readonly what: "yard" | "inferno" | "outpost" | "taken";
  /** The in-game notice's own words. */
  readonly subject: string;
  readonly message: string;
}
export interface MailDetail {
  readonly from: string;
}
export type Place = "main" | "inferno" | { readonly x: number; readonly y: number };
export interface BuildingDetail {
  readonly job: "build" | "upgrade" | "fortify";
  readonly name: string;
  readonly level: number;
  readonly place: Place;
}
/** Friends, monsters, Protection and events: `name`s are put in where {@link lineOf} says. */
export type NewsDetail =
  | { readonly news: "request" | "accepted" | "gift" | "helpSpeedup" | "helpRepair" | "fame" | "baiterInvite" | "baiterTest"; readonly name: string }
  | { readonly news: "unlock" | "hatch" | "hungry" | "weaponResearch" | "weapon"; readonly name: string }
  | { readonly news: "train" | "research"; readonly name: string; readonly level: number }
  | { readonly news: "protection"; readonly until: number }
  | { readonly news: "eventStart"; readonly name: string }
  /** `until`: when it is over, and no longer news. */
  | { readonly news: "eventEnd"; readonly name: string; readonly until: number };

export interface AlertRow {
  readonly id: number;
  readonly kind: string;
  readonly at: number;
  readonly due_at: number;
  /** From here on it is too old to send. */
  readonly expires_at: number;
  readonly detail: unknown;
}

const list = (parts: readonly string[]): string =>
  parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
const times = (n: number): string => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** A notice is one or two sentences; anything longer is cut. */
const clip = (text: string, most = 400): string => (text.length > most ? `${text.slice(0, most)}…` : text);

/** News of one kind beyond this many lines is counted instead. */
const LINES = 3;

/** So many of one kind that older ones were not kept. */
const atLeast = (details: readonly unknown[]): boolean => details.length >= WAITING_MOST;

const attackLines = (details: readonly AttackDetail[]): string[] => {
  const attacks = details.filter((one) => one.what !== "taken");
  const taken = details.filter((one) => one.what === "taken");
  const lines: string[] = [];
  if (attacks.length <= LINES) lines.push(...attacks.map((one) => `**${safe(one.subject)}.** ${safe(clip(one.message))}`));
  else {
    const at = (what: AttackDetail["what"], words: string): string[] => {
      const n = attacks.filter((one) => one.what === what).length;
      return n > 0 ? [`${words} ${times(n)}`] : [];
    };
    lines.push(
      `**You were attacked ${atLeast(details) ? "at least " : ""}${attacks.length} times:** ${list([...at("yard", "your yard"), ...at("inferno", "your Inferno yard"), ...at("outpost", "your outposts")])}.`
    );
  }
  if (taken.length <= LINES) lines.push(...taken.map((one) => `**${safe(one.subject)}.**`));
  else lines.push(`**You lost ${taken.length} outposts.**`);
  return lines;
};

const mailLines = (details: readonly MailDetail[]): string[] => {
  const names = [...new Set(details.map((one) => one.from))];
  if (names.length === 0) return [];
  const shown = names.slice(0, LINES).map(safe);
  if (names.length > LINES) shown.push(count(names.length - LINES, "other player"));
  return [`${details.length === 1 ? "New message" : "New messages"} from ${list(shown)}.`];
};

const placeWords = (place: Place): string =>
  place === "main" ? "" : place === "inferno" ? " in your Inferno yard" : ` on your outpost at (${place.x}, ${place.y})`;

const buildingLines = (details: readonly BuildingDetail[]): string[] => {
  if (details.length <= LINES) {
    return details.map(({ job, name, level, place }) => {
      const where = placeWords(place);
      if (job === "build") return `${safe(name)}${where} is built.`;
      return job === "upgrade" ? `${safe(name)}${where} is now level ${level}.` : `${safe(name)}${where} is fortified to level ${level}.`;
    });
  }
  const of = (job: BuildingDetail["job"], one: string): string[] => {
    const n = details.filter((detail) => detail.job === job).length;
    return n > 0 ? [count(n, one)] : [];
  };
  const outposts = details.filter(({ place }) => typeof place === "object").length;
  const where = outposts === details.length ? ", all on outposts" : outposts > 0 ? `, ${outposts} of them on outposts` : "";
  return [`${atLeast(details) ? "At least " : ""}${list([...of("upgrade", "upgrade"), ...of("build", "building"), ...of("fortify", "fortification")])} finished${where}.`];
};

/** One piece of the other news. */
export const lineOf = (detail: NewsDetail): string => {
  const name = "name" in detail ? safe(detail.name) : "";
  switch (detail.news) {
    case "request":
      return `${name} wants to be your friend.`;
    case "accepted":
      return `${name} is now your friend.`;
    case "gift":
      return `${name} sent you a gift.`;
    case "helpSpeedup":
      return `${name} sped up a job in your yard.`;
    case "helpRepair":
      return `${name} helped repair your yard.`;
    case "fame":
      return `${name} gave you fame.`;
    case "baiterInvite":
      return `${name} asks you to test their yard.`;
    case "baiterTest":
      return `${name} tested your yard.`;
    case "unlock":
      return `${name} is unlocked.`;
    case "train":
      return `${name} is trained to level ${detail.level}.`;
    case "research":
      return `${name} research reached rank ${detail.level}.`;
    case "weaponResearch":
      return `${name} research is done.`;
    case "weapon":
      return `${name} is ready.`;
    case "hatch":
      return `${name} has hatched.`;
    case "hungry":
      return `${name} is hungry.`;
    case "protection":
      return "Your Protection runs out in less than 1 hour.";
    case "eventStart":
      return `${name} has started.`;
    case "eventEnd":
      return `${name} ends in less than 1 day.`;
  }
};

const newsLines = (details: readonly NewsDetail[], more: string): string[] => {
  const lines = [...new Set(details.map(lineOf))];
  if (lines.length <= LINES + 1) return lines;
  return [...lines.slice(0, LINES), `And ${lines.length - LINES} more ${more}.`];
};

export interface MessageNotes {
  /** Held back by the player's quiet hours. */
  readonly quiet?: boolean;
  /** This is their last message today, or the last that is not kept for attacks. */
  readonly last?: { readonly kind: "all" | "others"; readonly daily: number } | null;
}

const footer = (gameUrl: string): string[] => ["", `Play: <${gameUrl}>`, "-# To change or turn off alerts, tap the Radio Tower in your yard."];

/** Everything that waited, as one message. */
export const messageText = (alerts: readonly AlertRow[], gameUrl: string, { quiet = false, last = null }: MessageNotes = {}): string => {
  const of = <T>(kind: string): T[] => alerts.filter((alert) => alert.kind === kind).map((alert) => alert.detail as T);
  const lines = [
    ...attackLines(of("attacks")),
    ...newsLines(of("protection"), "alerts"),
    ...mailLines(of("mail")),
    ...buildingLines(of("buildings")),
    ...newsLines(of("friends"), "from friends"),
    ...newsLines(of("monsters"), "about monsters"),
    ...newsLines(of("events"), "about events"),
  ];
  const end = [
    ...(last?.kind === "all" ? ["", `That was your last alert today (${last.daily} of ${last.daily}).`] : []),
    ...(last?.kind === "others" ? ["", "For the rest of today, only attacks are sent."] : []),
    ...footer(gameUrl),
  ];
  const head = quiet ? ["**From your quiet hours:**"] : [];
  // Never cut in the middle of a line: whole lines go, the last first.
  while (lines.length > 1 && [...head, ...lines, ...end].join("\n").length > DISCORD_MAX) lines.pop();
  return [...head, ...lines, ...end].join("\n");
};

/** The first message, which must arrive before any alert is sent. */
export const testText = (gameUrl: string): string =>
  ["**Your Radio Tower works.** Alerts will come here while you are away from the game.", ...footer(gameUrl)].join("\n");
