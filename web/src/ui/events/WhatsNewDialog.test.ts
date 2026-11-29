// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { ChangelogRelease } from "@/data/changelog";
import { isWhatsNewOpen, openWhatsNew } from "./WhatsNewDialog";

const release: ChangelogRelease = {
  version: "2.0.0-beta.4",
  title: "Beta 4",
  cards: [{ image: "/halloween.png", title: "Halloween is here!", text: "Spooky." }],
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("isWhatsNewOpen", () => {
  it("is true while the cards are up and false once they close, so Bob's tips wait for them", () => {
    expect(isWhatsNewOpen()).toBe(false);
    const popup = openWhatsNew({ container: document.body, releases: [release] });
    expect(popup).not.toBeNull();
    expect(isWhatsNewOpen()).toBe(true);

    document.querySelector<HTMLButtonElement>(".whats-new__done")!.click();
    expect(isWhatsNewOpen()).toBe(false);
  });

  it("stays false when there is no release to show", () => {
    expect(openWhatsNew({ container: document.body, releases: [] })).toBeNull();
    expect(isWhatsNewOpen()).toBe(false);
  });
});

describe("focus on open", () => {
  it("is never put on Let's play! or anything in the list, so Safari does not open the cards at the bottom", () => {
    openWhatsNew({ container: document.body, releases: [release] });
    const done = document.querySelector<HTMLButtonElement>(".whats-new__done")!;
    const list = document.querySelector<HTMLElement>(".whats-new-popup .panel__body")!;
    expect(document.activeElement).not.toBe(done);
    expect(list.contains(document.activeElement)).toBe(false);
  });
});

describe("the support line", () => {
  it("sits at the foot, just above Let's play!, with the Patreon and Ko-fi links", () => {
    openWhatsNew({ container: document.body, releases: [release] });
    const done = document.querySelector<HTMLButtonElement>(".whats-new__done")!;
    const line = done.previousElementSibling;
    expect(line?.classList.contains("support-line")).toBe(true);
    expect(line?.querySelectorAll("a.support__link")).toHaveLength(2);
  });
});

describe("the Full details button", () => {
  it("links the release's Patreon post in a new tab, under its cards", () => {
    const withMore: ChangelogRelease = {
      ...release,
      moreUrl: "https://www.patreon.com/posts/1",
      moreLabel: "Full details on Patreon",
    };
    openWhatsNew({ container: document.body, releases: [withMore, release] });
    const more = document.querySelectorAll<HTMLAnchorElement>("a.whats-new__more");
    expect(more).toHaveLength(1);
    expect(more[0]!.textContent).toBe("Full details on Patreon");
    expect(more[0]!.href).toBe("https://www.patreon.com/posts/1");
    expect(more[0]!.target).toBe("_blank");
    expect(more[0]!.rel).toContain("noopener");
    expect(more[0]!.previousElementSibling?.classList.contains("whats-new__cards")).toBe(true);
  });

  it("is left out when the release has no page", () => {
    openWhatsNew({ container: document.body, releases: [release] });
    expect(document.querySelector(".whats-new__more")).toBeNull();
  });
});
