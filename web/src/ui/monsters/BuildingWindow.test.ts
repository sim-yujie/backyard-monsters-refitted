// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { YardUiBinding } from "@/game/yard/YardStore";
import { buildingWindowLook, jobTabFor } from "./BuildingWindow";
import { MonsterBuilding, MonstersTabId } from "./monstersTab";

const binding = (kind: "main" | "outpost" | "inferno"): YardUiBinding =>
  ({ store: { kind } }) as unknown as YardUiBinding;

describe("A monster building's own window (prototype ?mpanel=)", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("is off without the switch, and only a, b or c turn it on", () => {
    expect(buildingWindowLook()).toBeNull();
    for (const look of ["a", "b", "c"] as const) {
      window.history.replaceState(null, "", `/?mpanel=${look}`);
      expect(buildingWindowLook()).toBe(look);
    }
    window.history.replaceState(null, "", "/?mpanel=z");
    expect(buildingWindowLook()).toBeNull();
  });

  it("gives the Locker Unlock and the Hatchery and HCC Hatch; other buildings none yet", () => {
    expect(jobTabFor(binding("main"), MonsterBuilding.LOCKER)?.id).toBe(MonstersTabId.UNLOCK);
    expect(jobTabFor(binding("main"), MonsterBuilding.HATCHERY)?.id).toBe(MonstersTabId.HATCH);
    expect(jobTabFor(binding("main"), MonsterBuilding.HCC)?.id).toBe(MonstersTabId.HATCH);
    expect(jobTabFor(binding("main"), MonsterBuilding.HOUSING)).toBeNull();
    expect(jobTabFor(binding("main"), 14)).toBeNull();
  });

  it("keeps to the yard's own tabs: an outpost has no Locker tab", () => {
    expect(jobTabFor(binding("outpost"), MonsterBuilding.LOCKER)).toBeNull();
    expect(jobTabFor(binding("outpost"), MonsterBuilding.HATCHERY)?.id).toBe(MonstersTabId.HATCH);
  });
});
