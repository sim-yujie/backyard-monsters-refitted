// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import type { DominionView } from "@/api/events";
import { dominionCard } from "./dominionCard";

const view: DominionView = {
  startsAt: 1000, endsAt: 9000, nextAt: 1000, phase: "registration", registered: false, registrationOpen: true, world: null, players: [],
};
const actions = { claiming: false, refusal: null, onRegister: vi.fn() };
const text = (over: Partial<DominionView>) => dominionCard({ ...view, ...over }, 500, actions);

it("offers Register only while registration is open", () => {
  expect(text({}).querySelector(".dominion-register")).not.toBeNull();
  const closed = text({ registrationOpen: false });
  expect(closed.querySelector(".dominion-register")).toBeNull();
  expect(closed.textContent).toContain("Registration closed");
  expect(closed.textContent).toContain("Event starts in");
});

it("tells an unregistered player that a running season is closed", () => {
  const card = text({ phase: "battle", registrationOpen: false });
  expect(card.querySelector(".dominion-status")?.textContent).toBe("Registration closed");
  expect(card.textContent).toContain("Registration is closed for this season.");
  expect(card.querySelector(".dominion-roster, .dominion-world-entry, .dominion-register")).toBeNull();
});

it("keeps a registered player's place when registration closes early", () => {
  expect(text({ registered: true, registrationOpen: false }).querySelector(".dominion-status")?.textContent).toBe("You're registered");
});
