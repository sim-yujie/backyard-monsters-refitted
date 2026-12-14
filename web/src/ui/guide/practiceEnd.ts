import { bobBust, type BobMood } from "./guideArt";

/**
 * Bob's line on the practice attack's end panel (tutorial-fix, 14 Dec 2026):
 * his bust and one line in a row of the panel itself, just above its button,
 * so it reads after the result and covers none of it at any screen size (his
 * floating bubble sat on the Victory and loot lines on a phone on its side).
 */
export const practiceEndBob = (text: string, mood: BobMood): HTMLElement => {
  const row = document.createElement("div");
  row.className = `attack-end__bob attack-end__bob--${mood}`;
  const portrait = document.createElement("img");
  portrait.className = "attack-end__bob-portrait";
  portrait.src = bobBust(mood);
  portrait.alt = "";
  portrait.setAttribute("aria-hidden", "true");
  const line = document.createElement("p");
  line.className = "attack-end__bob-text";
  line.textContent = text;
  row.append(portrait, line);
  return row;
};
