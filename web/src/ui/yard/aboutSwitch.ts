/** The two views of a champion's or a monster's plate. */
export type AboutView = "stats" | "story";

/**
 * The Stats | Story switch (owner, 13 Dec 2026, beta 12) with the shown view
 * under it: the Champion Cage's (`ChampionPanel.ts`) and the Monster Locker's
 * (`LockerTab.ts`), one look (champion.css `.champion__about`).
 */
export const aboutSwitch = (
  name: string,
  shown: AboutView,
  content: readonly Node[],
  onPick: (pick: AboutView) => void,
): HTMLElement => {
  const block = document.createElement("div");
  block.className = "champion__about";
  block.dataset["about"] = shown;
  const tabs = document.createElement("div");
  tabs.className = "champion__about-tabs";
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", `${name}: stats or story`);
  const picks = [
    ["stats", "Stats"],
    ["story", "Story"],
  ] as const;
  for (const [pick, label] of picks) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "champion__about-tab";
    tab.dataset["about"] = pick;
    tab.dataset["focusKey"] = `about-${pick}`;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(pick === shown));
    tab.textContent = label;
    tab.addEventListener("click", () => {
      if (pick !== shown) onPick(pick);
    });
    tabs.append(tab);
  }
  const panel = document.createElement("div");
  panel.className = "champion__about-panel";
  panel.setAttribute("role", "tabpanel");
  panel.setAttribute("aria-label", shown === "story" ? `${name}'s story` : "Stats");
  panel.append(...content);
  block.append(tabs, panel);
  return block;
};

/** The story on its cream page. */
export const storyPage = (story: string): HTMLElement => {
  const text = document.createElement("p");
  text.className = "champion__story";
  text.textContent = story;
  return text;
};
