// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { BANNER_ART, bannerArt, bannerSrc, DEFAULT_BANNER } from "@/game/banners";
import { CARD_TEXT, cardTitleLine, playerCard, rarityOf } from "./playerCard";

/** The player card (beta 12): banner, name, title in its rarity's colour, level and alliance. */
describe("the player card", () => {
  const player = {
    userid: 2503,
    name: "yardtester",
    title: { id: "deep-diver", name: "Fireproof", rarity: "rare" as const },
    banner: "backyard",
    level: 38,
    alliance: "Justice League",
  };

  it("draws the banner, the name, the title and the tags", () => {
    const card = playerCard(player, { size: "full" });
    expect(card.classList.contains("pcard--full")).toBe(true);
    expect(card.tagName).toBe("DIV");
    const banner = card.querySelector<HTMLImageElement>(".pcard__banner")!;
    expect(banner.dataset["banner"]).toBe("backyard");
    expect(banner.getAttribute("src")).toContain("ui/cards/banners/backyard.webp");
    expect(banner.alt).toBe("");
    expect(card.querySelector(".pcard__name-text")?.textContent).toBe("yardtester");
    expect(card.querySelector(".pcard-title")?.textContent).toBe("Fireproof");
    expect(card.querySelector(".pcard__lv")?.getAttribute("aria-label")).toBe("Level 38");
    expect(card.querySelector(".pcard__ally-name")?.textContent).toBe("Justice League");
  });

  it("a strip has no portrait and no tags", () => {
    const portrait = document.createElement("div");
    const card = playerCard(player, { size: "strip", portrait });
    expect(card.querySelector(".pcard__portrait")).toBeNull();
    expect(card.querySelector(".pcard__tags")).toBeNull();
    expect(card.querySelector(".pcard-title")).not.toBeNull();
  });

  it("the full card holds the portrait", () => {
    const portrait = document.createElement("div");
    portrait.className = "profile__picture";
    const card = playerCard(player, { size: "full", portrait });
    expect(card.querySelector(".pcard__portrait > .profile__picture")).toBe(portrait);
  });

  it("colours the title by rarity: steel, brass, gold; an older server's title reads common", () => {
    expect(cardTitleLine({ id: "a", name: "A", rarity: "common" }).classList.contains("pcard-title--common")).toBe(true);
    expect(cardTitleLine({ id: "b", name: "B", rarity: "rare" }).classList.contains("pcard-title--rare")).toBe(true);
    const gold = cardTitleLine({ id: "c", name: "C", rarity: "legendary" });
    expect(gold.classList.contains("pcard-title--legendary")).toBe(true);
    expect(gold.title).toBe("C (Legendary)");
    expect(cardTitleLine({ id: "warden", name: "Warden", rarity: "staff" }).classList.contains("pcard-title--staff")).toBe(true);
    expect(rarityOf({})).toBe("common");
    expect(cardTitleLine({ id: "d", name: "D" }).dataset["rarity"]).toBe("common");
  });

  it("a winner title has the crown, its place and event under it, and lights the card's edge", () => {
    const title = { id: "last-bastion", name: "Last Bastion", rarity: "winner" as const, win: { place: 1, event: "Wild Monster Invasion" } };
    for (const size of ["full", "large", "strip"] as const) {
      const card = playerCard({ ...player, title }, { size });
      expect(card.classList.contains("pcard--winner")).toBe(true);
      const line = card.querySelector<HTMLElement>(".pcard-title--winner")!;
      expect(line.textContent).toBe("Last Bastion");
      expect(line.querySelector(".pcard-title__crown")).not.toBeNull();
      expect(line.title).toBe("Last Bastion (#1 Wild Monster Invasion)");
      expect(line.nextElementSibling?.className).toBe("pcard-win");
      expect(line.nextElementSibling?.textContent).toBe("#1 Wild Monster Invasion");
    }
    const gold = playerCard({ ...player, title: { ...title, rarity: "legendary", win: undefined } as never }, { size: "full" });
    expect(gold.classList.contains("pcard--winner")).toBe(false);
    expect(gold.querySelector(".pcard-win, .pcard-title__crown")).toBeNull();
  });

  it("the pearl edge: under a winner title, or on a winners' card whatever the title, and only one", () => {
    const winners = BANNER_ART.filter((art) => art.winner);
    expect(winners).toHaveLength(4);
    const winnerTitle = { id: "last-bastion", name: "Last Bastion", rarity: "winner" as const, win: { place: 1, event: "Wild Monster Invasion" } };
    for (const size of ["full", "large", "strip"] as const) {
      for (const { id, winner } of BANNER_ART) {
        for (const title of [null, player.title, winnerTitle]) {
          const card = playerCard({ ...player, title, banner: id }, { size });
          expect({ id, title: title?.id, pearl: card.classList.contains("pcard--pearl") }).toEqual({
            id,
            title: title?.id,
            pearl: winner === true || title === winnerTitle,
          });
          // The words' third line is the winner title's alone.
          expect(card.classList.contains("pcard--winner")).toBe(title === winnerTitle);
        }
      }
    }
  });

  it("the own card is a button with a key, and says Pick a title without one", () => {
    const onOpen = vi.fn();
    const card = playerCard({ ...player, title: null }, { size: "full", own: true, onOpen });
    expect(card.tagName).toBe("BUTTON");
    expect(card.getAttribute("aria-label")).toBe(CARD_TEXT.open);
    expect(card.querySelector(".pcard__key")).not.toBeNull();
    expect(card.querySelector(".pcard__title--none")?.textContent).toBe(CARD_TEXT.pickTitle);
    card.click();
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("someone else's card that opens more shows the arrow, no key and no Pick a title", () => {
    const card = playerCard({ ...player, title: null }, { size: "strip", onOpen: () => undefined, openLabel: "yardtester's profile" });
    expect(card.tagName).toBe("BUTTON");
    expect(card.getAttribute("aria-label")).toBe("yardtester's profile");
    expect(card.querySelector(".pcard__key")).toBeNull();
    expect(card.querySelector(".pcard__more")).not.toBeNull();
    expect(card.querySelector(".pcard__title--none")).toBeNull();
  });
});

describe("the banner catalogue", () => {
  it("starts with the backyard, the default, and has a painting for every banner", () => {
    expect(DEFAULT_BANNER).toBe("backyard");
    expect(BANNER_ART[0]?.id).toBe(DEFAULT_BANNER);
    for (const { id, file: name } of BANNER_ART) {
      const file = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), `../../../public/ui/cards/banners/${name ?? id}.webp`));
      expect(file.subarray(8, 12).toString("latin1")).toBe("WEBP");
    }
  });

  it("a repainted banner keeps its id and wears its new file", () => {
    expect(bannerArt("swamp-tyrant").id).toBe("swamp-tyrant");
    expect(bannerSrc("swamp-tyrant")).toContain("ui/cards/banners/swamp-tyrant-mound.webp");
  });

  it("an unknown banner (a newer server's) wears the default's picture", () => {
    expect(bannerArt("frost-throne").id).toBe("backyard");
    expect(bannerSrc(null)).toContain("ui/cards/banners/backyard.webp");
  });
});
