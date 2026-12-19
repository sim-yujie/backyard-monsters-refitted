import { formatAmount } from "@/ui/format";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import "@/ui/styles/replay.css";

/**
 * Small pieces the replay panels share (window roll-out batch 3, owner 18 Dec
 * 2026: "Replace text with graphic where possible"): a painted icon with its
 * number, the words kept for a hover and a screen reader.
 */

/** "[swords] 12": an icon and a number; `words` is what it means ("12 attacking"). */
export const iconStat = (icon: GameIconName, value: number | string, words: string, className = ""): HTMLElement => {
  const stat = document.createElement("span");
  stat.className = className ? `replay-stat ${className}` : "replay-stat";
  stat.title = words;
  stat.setAttribute("aria-label", words);
  const figure = document.createElement("span");
  figure.className = "replay-stat__figure";
  figure.textContent = typeof value === "number" ? formatAmount(value) : value;
  stat.append(gameIcon(icon, { size: 24, decorative: true }), figure);
  return stat;
};

/** The battle as it plays, for a replay's dock: monsters attacking and lost (the top strip has the damage). */
export const battleStats = (attacking: number, lost: number): HTMLElement[] => [
  iconStat("swords", attacking, `${formatAmount(attacking)} attacking`),
  iconStat("lost", lost, `${formatAmount(lost)} lost`),
];
