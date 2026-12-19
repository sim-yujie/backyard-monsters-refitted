import type { YardKind } from "@/game/yard/buildingCosts";
import { BunkerTab } from "./BunkerTab";
import { ChampionTab } from "./ChampionTab";
import { HatchTab } from "./HatchTab";
import { LockerTab } from "./LockerTab";
import { HousingTab } from "./HousingTab";
import { JuiceTab } from "./JuiceTab";
import { LabTab } from "./LabTab";
import { TrainTab } from "./TrainTab";
import {
  MonsterBuilding,
  MonstersTabId,
  type MonstersTabDefinition,
} from "./monstersTab";

/**
 * The job tabs of the monster buildings' windows (`monstersTab.ts` has the
 * contract, `BuildingWindow.ts` the frame): each building's window opens on
 * the job whose `buildings` list its type (owner, 15 Dec 2026: "Train is via
 * academy, lab is via lab. Champion is via the cage. Freeze is via the
 * chamber. So nothing is left out").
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
    // The HCC first: a link to Hatch opens its window when the yard has one.
    buildings: [MonsterBuilding.HCC, MonsterBuilding.HATCHERY],
    create: (context) => new HatchTab(context),
  },
  {
    id: MonstersTabId.HOUSING,
    label: "Housing",
    buildings: [MonsterBuilding.HOUSING],
    create: (context) => new HousingTab(context),
  },
  {
    id: MonstersTabId.JUICE,
    label: "Juice",
    buildings: [MonsterBuilding.JUICER],
    create: (context) => new JuiceTab(context),
  },
  {
    id: MonstersTabId.BUNKER,
    label: "Bunker",
    buildings: [MonsterBuilding.BUNKER],
    create: (context) => new BunkerTab(context),
  },
  {
    id: MonstersTabId.TRAIN,
    label: "Train",
    buildings: [MonsterBuilding.ACADEMY],
    create: (context) => new TrainTab(context),
  },
  {
    id: MonstersTabId.LAB,
    label: "Lab",
    buildings: [MonsterBuilding.LAB],
    create: (context) => new LabTab(context),
  },
  {
    id: MonstersTabId.CHAMPION,
    label: "Champion",
    buildings: [MonsterBuilding.CHAMPION_CAGE],
    create: (context) => new ChampionTab(context, undefined, { views: ["cage", "abilities"] }),
  },
  {
    id: MonstersTabId.FREEZE,
    label: "Freeze",
    buildings: [MonsterBuilding.CHAMPION_CHAMBER],
    create: (context) => new ChampionTab(context, undefined, { views: ["chamber"] }),
  },
];

/**
 * The jobs an outpost has: Hatch, Housing, Juice and Bunker. The Monster
 * Locker, the Academy, the Lab and the champions' buildings cannot be built
 * in an outpost (outpost props, research §1.2), and their routes refuse one
 * (`notInOutpost`).
 */
export const OUTPOST_MONSTERS_TABS: readonly MonstersTabDefinition[] = MONSTERS_TABS.filter((tab) =>
  ([MonstersTabId.HATCH, MonstersTabId.HOUSING, MonstersTabId.JUICE, MonstersTabId.BUNKER] as string[]).includes(
    tab.id,
  ),
);

/**
 * The jobs the Inferno yard has (Inferno WP 2.4): Unlock (its Strongbox),
 * Hatch (its Incubators and its Incubator Control Centre, the Hatchery
 * Control Centre's type), Housing (its Compounds, the Housing Bunker type),
 * Juice (its Juicer, paying Magma), Train (its Infernal Academy) and, since
 * beta 9, Lab (its Infernal Monster Lab, the Monster Lab's type). The
 * Inferno has no Monster Bunker, Champion Cage or Chamber
 * (`INFERNO_BUILDABLE_TYPES`). The words are Flash's Inferno ones:
 * "Compound" for its housing (`mhi_title`).
 */
export const INFERNO_MONSTERS_TABS: readonly MonstersTabDefinition[] = MONSTERS_TABS.filter(
  (tab) => tab.id !== MonstersTabId.CHAMPION && tab.id !== MonstersTabId.FREEZE && tab.id !== MonstersTabId.BUNKER,
).map((tab) =>
  tab.id === MonstersTabId.HOUSING ? { ...tab, label: "Compound", buildings: [MonsterBuilding.HOUSING_BUNKER] } : tab,
);

/** The jobs over a yard of `kind`. */
export const monstersTabsFor = (kind: YardKind): readonly MonstersTabDefinition[] =>
  kind === "outpost" ? OUTPOST_MONSTERS_TABS : kind === "inferno" ? INFERNO_MONSTERS_TABS : MONSTERS_TABS;

/** The job a building of `type` opens on a yard of `kind`, or null for one with no window. */
export const jobFor = (kind: YardKind, type: number): MonstersTabDefinition | null =>
  monstersTabsFor(kind).find((tab) => tab.buildings.includes(type)) ?? null;
