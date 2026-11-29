import type { YardKind } from "@/game/yard/buildingCosts";
import { ChampionTab } from "./ChampionTab";
import { HatchTab } from "./HatchTab";
import { LockerTab } from "./LockerTab";
import { HousingTab } from "./HousingTab";
import { LabTab } from "./LabTab";
import { TrainTab } from "./TrainTab";
import {
  MonsterBuilding,
  MonstersTabId,
  type MonstersTabDefinition,
} from "./monstersTab";

/**
 * The Monsters screen's tabs, in strip order (`monstersTab.ts` has the
 * contract). A work package that builds a tab replaces its placeholder's
 * `create` here — one line — and leaves `MonstersScreen.ts` alone.
 */

export const MONSTERS_TABS: readonly MonstersTabDefinition[] = [
  {
    id: MonstersTabId.UNLOCK,
    label: "Unlock",
    buildings: [MonsterBuilding.LOCKER],
    create: (context) => new LockerTab(context),
  },
  {
    id: MonstersTabId.HATCH,
    label: "Hatch",
    buildings: [MonsterBuilding.HATCHERY, MonsterBuilding.HCC],
    create: (context) => new HatchTab(context),
  },
  {
    id: MonstersTabId.HOUSING,
    label: "Housing",
    buildings: [MonsterBuilding.HOUSING],
    // WP2.7.
    create: (context) => new HousingTab(context),
  },
  {
    id: MonstersTabId.TRAIN,
    label: "Train",
    buildings: [MonsterBuilding.ACADEMY],
    // WP4.2.
    create: (context) => new TrainTab(context),
  },
  {
    id: MonstersTabId.LAB,
    label: "Lab",
    buildings: [MonsterBuilding.LAB],
    // WP4.4.
    create: (context) => new LabTab(context),
  },
  {
    id: MonstersTabId.CHAMPION,
    label: "Champion",
    // The cage first: with neither, the tab's Cage view says to build a cage,
    // and its Abilities view still spends crystals (B10-13).
    buildings: [MonsterBuilding.CHAMPION_CAGE, MonsterBuilding.CHAMPION_CHAMBER],
    opensWithout: true,
    create: (context) => new ChampionTab(context),
  },
];

/**
 * The tabs an outpost offers: Hatch and Housing. The Monster Locker, the
 * Academy, the Lab and the champions' buildings cannot be built in an
 * outpost (outpost props, research §1.2), and their routes refuse one
 * (`notInOutpost`).
 */
export const OUTPOST_MONSTERS_TABS: readonly MonstersTabDefinition[] = MONSTERS_TABS.filter(
  (tab) => tab.id === MonstersTabId.HATCH || tab.id === MonstersTabId.HOUSING,
);

/**
 * The tabs the Inferno yard offers (Inferno WP 2.4): Unlock (its Strongbox),
 * Hatch (its Incubators and its Incubator Control Centre, the Hatchery
 * Control Centre's type), Housing (its Compounds, the Housing Bunker type),
 * Train (its Infernal Academy) and, since beta 9, Lab (its Infernal Monster
 * Lab, the Monster Lab's type). The Inferno has no Champion Cage or Chamber
 * (`INFERNO_BUILDABLE_TYPES`). The words are Flash's Inferno ones: "Compound"
 * on the strip for its housing (`mhi_title`).
 */
export const INFERNO_MONSTERS_TABS: readonly MonstersTabDefinition[] = MONSTERS_TABS.filter(
  (tab) => tab.id !== MonstersTabId.CHAMPION,
).map((tab) => {
  if (tab.id === MonstersTabId.HATCH) return { ...tab, buildings: [MonsterBuilding.HATCHERY, MonsterBuilding.HCC] };
  if (tab.id === MonstersTabId.HOUSING) {
    return { ...tab, label: "Compound", buildings: [MonsterBuilding.HOUSING_BUNKER] };
  }
  return tab;
});

/** The tabs of the Monsters screen over a yard of `kind`. */
export const monstersTabsFor = (kind: YardKind): readonly MonstersTabDefinition[] =>
  kind === "outpost" ? OUTPOST_MONSTERS_TABS : kind === "inferno" ? INFERNO_MONSTERS_TABS : MONSTERS_TABS;
