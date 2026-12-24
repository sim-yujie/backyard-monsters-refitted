// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttackRow } from "@/api/messages";
import { SceneName } from "@/app/sceneName";
import { consumeMapFocus } from "@/game/maproom/mapFocus";
import { takeYardFocus } from "@/game/maproom/yardFocus";
import { consumeYardIntent } from "@/game/yard/yardIntent";
import { ATTACKS_TEXT, goForRevenge, openAttacks } from "./AttacksWindow";

vi.mock("@/ui/profile/ProfileDialog", () => ({ openProfile: vi.fn() }));
vi.mock("@/app/scenes/MapGateScene", () => ({ sceneForMap: () => "maproom2" }));

const attack = (extra: Partial<AttackRow> = {}): AttackRow => ({
  id: "a", type: "yardattacked", time: 1_000, subject: "Bram attacked your yard", text: "", stats: { damage: 40, loot: { r1: 500 } }, cell: null,
  attacker: { userid: 7, name: "Bram", pic: null, photo: null, level: 9 }, replay: null, revenge: null, ...extra,
});
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
const open = async (attacks: () => Promise<AttackRow[]>, watch = vi.fn()) => {
  const goTo = vi.fn();
  openAttacks({ goTo, api: { attacks }, watch, container: document.body, now: () => 2_000 });
  await settle();
  return { goTo, watch };
};
const buttons = (): string[] => [...document.querySelectorAll(".attacks__button")].map((one) => one.textContent ?? "");

afterEach(() => document.body.replaceChildren());

describe("See all attacks", () => {
  it("offers Replay and Revenge only where the server says they work", async () => {
    await open(async () => [attack({ replay: 5, revenge: { map: "mr2", cell: [3, 4] } }), attack({ id: "b", attacker: null })]);
    const rows = [...document.querySelectorAll(".attacks__row")];
    expect(buttons()).toEqual(["Replay", "Revenge"]);
    expect(rows[1]!.querySelector("button")).toBeNull();
    expect(rows[0]!.textContent).toContain("40%");
  });

  it("says why a replay cannot play, in the button's place", async () => {
    await open(async () => [attack({ replay: 5 })], vi.fn(async () => ({ refusal: "This attack is no longer kept" })));
    document.querySelector<HTMLElement>(".attacks__button")!.click();
    await settle();
    expect(buttons()).toEqual([]);
    expect(document.querySelector(".attacks__note")!.textContent).toBe("This attack is no longer kept");
  });

  it("has words for none, and Try again for a failure", async () => {
    await open(async () => []);
    expect(document.body.textContent).toContain(ATTACKS_TEXT.none);
    document.body.replaceChildren();
    await open(async () => Promise.reject(new Error("off")));
    expect(document.body.textContent).toContain("Try again");
  });

  it("opens each map on the attacker", () => {
    const goTo = vi.fn();
    goForRevenge({ map: "mr2", cell: [3, 4] }, goTo);
    expect(consumeMapFocus()).toEqual({ cell: { col: 3, row: 4 }, open: true });
    goForRevenge({ map: "mr1", baseid: "55" }, goTo);
    expect(takeYardFocus()).toBe("55");
    goForRevenge({ map: "inferno", baseid: "66" }, goTo);
    expect(takeYardFocus()).toBe("66");
    expect(consumeYardIntent()).toEqual({ kind: "infernoMap" });
    expect(goTo.mock.calls.map(([scene]) => scene)).toEqual(["maproom2", SceneName.MAP_ROOM_1, SceneName.YARD]);
  });
});
