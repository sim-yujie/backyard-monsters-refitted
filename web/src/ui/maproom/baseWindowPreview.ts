import type { AutoAttackPlanResponse, PlanShortfall } from "@/api/autoAttack";
import type { MapCell, PlayerCell, TakeoverQuoteResponse, WildMonsterCell } from "@/api/types";
import { attackRefusal } from "@/game/attack/attackEntry";
import type { AttackRoster } from "@/game/attack/attackTarget";
import { AutoAttackControl } from "./AutoAttackControl";
import { BaseWindow } from "./BaseWindow";
import { TakeoverControl } from "./TakeoverControl";

/**
 * The layout check's way to the map's base window (owner, 1 Dec 2026,
 * web/e2e/layout): the sandbox yard is not on Map Room 2, so this opens the
 * real window over the yard with a fixed base at its busiest, and every
 * server question answered here:
 *
 * - `camp`: a damaged camp whose Repeat plan is refused, two champions,
 *   eight kinds, four bombs, five kinds short, the putty fee short too.
 * - `destroyed`: a camp at 100% the player cannot afford to take over
 *   (Take over greyed with the reason, Attack greyed).
 * - `player`: another player's protected outpost in an alliance, with
 *   Message, Truce, Add friend and Invite.
 *
 * Installed as `window.__baseWindowPreview(state)` in a dev build or one built
 * with VITE_LAYOUT_CHECK=1, never in a release build.
 */

export const BASE_WINDOW_PREVIEW_STATES = ["camp", "destroyed", "player"] as const;
export type BaseWindowPreviewState = (typeof BASE_WINDOW_PREVIEW_STATES)[number];

const CELL = { col: 241, row: 210 };
const NOW = (): number => Math.floor(Date.now() / 1000);

const camp = (overrides: Partial<WildMonsterCell> = {}): WildMonsterCell => ({
  uid: 0,
  b: 1,
  i: 168,
  bid: "preview-camp",
  n: "Legionnaire",
  l: 33,
  dm: 45,
  d: 0,
  ...overrides,
});

const player = (): PlayerCell => ({
  uid: 4242,
  b: 3,
  i: 150,
  bid: "preview-outpost",
  aid: 7,
  n: "Bramblefootington",
  l: 41,
  v: 2_345_678,
  dm: 12,
  d: 0,
  lo: 0,
  p: 1,
  pe: NOW() + 5 * 3600,
  mine: 0,
  pic_square: null,
  pi: 0,
  fr: 0,
});

const ARMED: AttackRoster = {
  monsters: { C1: 5 },
  levels: {},
  champions: [],
  flingerLevel: 4,
  catapultLevel: 0,
  resources: null,
  sources: [],
  siege: null,
};

const SHORT: PlanShortfall[] = [
  { kind: "monster", id: "C14", need: 120, have: 85 },
  { kind: "monster", id: "C12", need: 40, have: 12 },
  { kind: "monster", id: "C10", need: 60, have: 0 },
  { kind: "monster", id: "C3", need: 1_240, have: 1_000 },
  { kind: "monster", id: "C8", need: 90, have: 50 },
  { kind: "fee", need: 1_500_000, have: 900_000 },
];

const plan = (): AutoAttackPlanResponse => ({
  error: 0,
  baseid: "preview-camp",
  plan: {
    tribe: "Legionnaire",
    level: 33,
    recordedOn: { baseid: "preview-camp-before", x: 239, y: 209 },
    recordedAt: NOW() - 90_000,
    monsters: { C3: 1_240, C5: 180, C14: 120, C10: 60, C12: 40, C1: 300, C8: 90, C6: 24 },
    champions: [
      { t: 3, l: 6, pl: 1, hp: 21_000, max: 60_000 },
      { t: 5, l: 3, hp: 45_802, max: 45_802 },
    ],
    bombs: ["tw1", "tw1", "pb1", "pu0"],
    siege: false,
  },
  missing: SHORT,
  moves: [],
  movesKey: null,
  noRoom: null,
  yards: {},
  outOfRange: false,
  underAttack: false,
  damage: 45,
  fee: 1_500_000,
  // Repeat attack's cap (beta 12): the meter above the plate, low.
  repeats: { left: 3, cap: 100, nextBackAt: NOW() + 47 * 60 },
});

const quote = (): TakeoverQuoteResponse => ({
  error: 0,
  baseid: "preview-camp",
  kind: "camp",
  eligible: true,
  reason: null,
  resources: 6_000_000,
  shiny: 974,
  affordable: { resources: false, shiny: false },
  now: NOW(),
});

const payloadOf = (state: BaseWindowPreviewState): MapCell => {
  switch (state) {
    case "camp":
      return camp();
    case "destroyed":
      return camp({ dm: 100, d: 1 });
    case "player":
      return player();
  }
};

/** Opens the window on `layer`; returns the function that takes it down. */
export const previewBaseWindow = (layer: HTMLElement, state: BaseWindowPreviewState = "camp"): (() => void) => {
  const repeat = new AutoAttackControl({ plan: () => Promise.resolve(plan()), onRepeat: () => undefined });
  const takeover = new TakeoverControl({
    quote: () => Promise.resolve(quote()),
    takeOver: () => Promise.reject(new Error("Preview only.")),
    onTaken: () => undefined,
    modal: () => layer,
  });
  const button = (words: string): HTMLElement => {
    const one = document.createElement("button");
    one.type = "button";
    one.className = "btn btn--outline mr2-cell__secondary";
    one.textContent = words;
    return one;
  };
  const window = new BaseWindow({
    onClose: () => undefined,
    onBookmark: () => undefined,
    canBookmark: () => true,
    onViewYard: () => undefined,
    // The game's own rule, with an army in range: only the 100% camp is refused.
    attackRefusal: (payload) => attackRefusal(payload, ARMED, NOW()),
    onAttack: () => undefined,
    reach: () => ({ text: "In range · 4 cells from your outpost", inRange: true }),
    ownFlinger: () => ({ level: 4, reach: 10 }),
    onRangeToggle: () => undefined,
    onMessage: () => undefined,
    onTruce: () => undefined,
    onInviteToOutpost: () => undefined,
    canInviteToOutpost: () => true,
    allianceOf: (id) => ({ id, name: "Knights of the Long Table", image: 12 }),
    myAlliance: () => null,
    extraAction: [repeat, takeover],
    addFriend: () => button("Add friend"),
  }).mount(layer);
  window.show(CELL, payloadOf(state));
  return () => window.close();
};
