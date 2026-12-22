import type { ActivityEntry, PracticeView } from "@/api/dominionTypes";

/** Attacks on the player, and outposts they lost, that they have not looked at yet. */

const key = (view: PracticeView, practice: boolean) => `bymr.dominion.seen.${practice ? "practice" : view.startsAt}`;

const read = (name: string): number => {
  try {
    return Number(window.localStorage.getItem(name)) || 0;
  } catch {
    return 0;
  }
};

export const unseenAttacks = (view: PracticeView, practice: boolean): ActivityEntry[] => {
  const seen = read(key(view, practice));
  // Practice time restarts with a reset, so a mark ahead of the clock is stale.
  return view.log.filter(entry => entry.kind && (seen > view.now || entry.at > seen));
};

export const markAttacksSeen = (view: PracticeView, practice: boolean): void => {
  try {
    window.localStorage.setItem(key(view, practice), String(view.now));
  } catch {
    // The badge stays until storage works again.
  }
};

const yardWords = ({ yard }: ActivityEntry): string =>
  !yard ? "your yard" : yard.kind === "main" ? "your Dominion Yard" : `your outpost at ${yard.x}, ${yard.y}`;

export const attackWords = (entry: ActivityEntry): string =>
  entry.kind === "lost" ? `${entry.by ?? "Another player"} took ${yardWords(entry)}.`
    : `${entry.by ?? "Another player"} attacked ${yardWords(entry)}.`;

export const attacksText = (entries: readonly ActivityEntry[]): string => {
  if (entries.length === 1) return attackWords(entries[0]!);
  const lost = entries.filter(({ kind }) => kind === "lost").length;
  const hits = entries.length - lost;
  const parts = [
    ...(hits ? [`attacked ${hits === 1 ? "once" : `${hits} times`}`] : []),
    ...(lost ? [`${hits ? "" : "you "}lost ${lost} ${lost === 1 ? "outpost" : "outposts"}`] : []),
  ];
  return hits ? `You were ${parts.join(" and ")}.` : `${parts[0]!.charAt(0).toUpperCase()}${parts[0]!.slice(1)}.`;
};
