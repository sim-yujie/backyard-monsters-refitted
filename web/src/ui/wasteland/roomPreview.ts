import type { WastelandState, WastelandYard } from "@/api/wasteland";

/**
 * The Frozen Wasteland's map at its busiest, with no server (DEV builds only,
 * `App.ts` `__wastelandRoomPreview`): for the layout check (`web/e2e/layout`)
 * and pictures. Day 7 of a run: the outer ring cleared on two arms, a damaged
 * yard with a call for help, a friend's call.
 */

const DAY = 86_400;
const RING_SIZES = [18, 6, 12, 6, 1] as const;
const PER_ARM = [3, 1, 2, 1] as const;

/** Each ring's payout per flattened yard, outermost first (owner, 9 Dec 2026). */
const PAYOUT_EACH = [3_000_000, 4_000_000, 5_000_000, 6_000_000, 8_000_000];

/** Each arm's two frost towers (the server's `WASTELAND_ARM_PAIRS`, owner 11 Dec 2026). */
const ARM_PAIRS: readonly (readonly number[])[] = [[160, 161], [161, 162], [162, 163], [163, 164], [164, 160], [164, 161]];

/** The 43 yards as the server lists them (`services/wasteland`), with who feeds whom. */
export const previewYards = (): WastelandYard[] => {
  const ids: string[][] = [];
  let next = 301;
  for (let ring = 0; ring < 5; ring++) ids.push(Array.from({ length: RING_SIZES[ring]! }, () => String(next++)));
  const list: WastelandYard[] = [];
  for (let ring = 0; ring < 5; ring++) {
    ids[ring]!.forEach((baseid, offset) => {
      const per = PER_ARM[ring] ?? 1;
      const arm = ring === 4 ? null : Math.floor(offset / per);
      const fedBy =
        ring === 0 ? [] : ring === 1 ? ids[0]!.slice(arm! * 3, arm! * 3 + 3) : ring === 2 ? [ids[1]![arm!]!] : ring === 3 ? ids[2]!.slice(arm! * 2, arm! * 2 + 2) : ids[3]!;
      list.push({
        baseid,
        ring,
        arm,
        place: ring === 4 ? 0 : offset % per,
        kind: ring === 4 ? "throne" : ring % 2 === 1 ? "junction" : "leaf",
        toughness: ring + 1,
        status: "waiting",
        fedBy,
        // Two per arm: Spire + Beacon, Beacon + Lance, Lance + Mortar, Mortar + Hush, Hush + Spire, Hush + Beacon;
        // the throne all five (server `wastelandArms.ts`).
        frostTowers: arm === null ? [160, 161, 162, 163, 164] : ARM_PAIRS[arm]!,
      });
    });
  }
  return list;
};

/**
 * Day 7: arms I and II's outer leaves cleared and arm I's gate too; a damaged,
 * called yard two friends helped on; the rest as the calendar says.
 * `helpedNew`: their helps not seen yet, so the "who helped" note pops.
 * `thanksNew`: the player's own helps on two friends' yards not thanked yet,
 * so the thank-you note pops (patch 11.10).
 */
export const previewState = (now = Math.floor(Date.now() / 1000), helpedNew = false, thanksNew = false): WastelandState => {
  const start = now - 6 * DAY - 3600;
  const cleared = new Set(["301", "302", "303", "304", "305", "306", "319"]);
  const yards = previewYards().map((yard): WastelandYard => {
    if (cleared.has(yard.baseid)) return { ...yard, status: "cleared" };
    const open = yard.ring <= 2 && yard.fedBy.every((id) => cleared.has(id));
    if (yard.baseid === "307") return { ...yard, status: "open", damage: 42 };
    if (yard.baseid === "308") return { ...yard, status: "open", damage: 65 };
    if (open) return { ...yard, status: "open" };
    return { ...yard, status: yard.ring <= 2 ? "locked" : "waiting" };
  });
  return {
    error: 0,
    on: true,
    riftOpen: true,
    now,
    startsAt: start,
    // Four days left: the closing notice shows (owner, 28 Dec 2026).
    endsAt: start + 10 * DAY + 7200,
    rings: ["Outer leaves", "Outer junctions", "Inner leaves", "Inner junctions", "Ice Throne"].map((name, ring) => ({
      ring,
      name,
      opensAt: start + (4 + ring) * DAY,
      // The owner's payouts (server `wastelandNumbers.ts`): each of Twigs, Pebbles, Putty, and Goo at 40%.
      loot: { each: PAYOUT_EACH[ring]!, goo: PAYOUT_EACH[ring]! * 0.4 },
    })),
    yards,
    call: { baseid: "307", at: now - 600 },
    owner: null,
    friendCalls: [{ userid: 2, username: "agenttester", baseid: "313", at: now - 300 }],
    // Who helped (patch 11.9): two friends paid on the called yard, two on others; `helpedNew` for the note (once).
    helped: [
      { username: "FriendTest1", userid: 1, fame: helpedNew, baseid: "307", damage: 34, at: now - 240, seen: !helpedNew },
      { username: "agenttester", userid: 2, fame: helpedNew, baseid: "307", damage: 21, at: now - 900, seen: !helpedNew },
      { username: "CaptainSprocketTheThird", userid: 3, fame: helpedNew, baseid: "301", damage: 48, at: now - 1200, seen: !helpedNew },
      { username: "Pebblewick", userid: 4, fame: helpedNew, baseid: "302", damage: 26, at: now - 1500, seen: !helpedNew },
    ],
    // The player's own helps, thanked once (patch 11.10), on the own map.
    thanks: thanksNew
      ? [
          { username: "FriendTest1", baseid: "308", damage: 34, at: now - 120, seen: false },
          { username: "agenttester", baseid: "320", damage: 27, at: now - 600, seen: false },
        ]
      : [],
    throne: { cleared: false, claimed: false, claimable: false },
    helperShiny: 5,
    helperMinDamage: 20,
  } as WastelandState;
};

/**
 * The everyday Wasteland (solo, no end) on its own day 4: the same yards, no
 * calls and no helps. `day1`: the portal just opened, every outer yard fresh
 * and the other rings still to come.
 */
export const previewEveryday = (now = Math.floor(Date.now() / 1000), day1 = false): WastelandState => {
  const { helped: _helped, thanks: _thanks, ...busiest } = previewState(now);
  const start = day1 ? now : now - 3 * DAY - 3600;
  return {
    ...busiest,
    startsAt: start,
    endsAt: null,
    rings: busiest.rings.map((ring) => ({ ...ring, opensAt: start + ring.ring * DAY })),
    yards: day1 ? previewYards().map((yard) => (yard.ring === 0 ? { ...yard, status: "open" } : yard)) : busiest.yards.map((yard) => (yard.ring === 3 ? { ...yard, status: "locked" } : yard)),
    call: null,
    friendCalls: [],
    helperShiny: 0,
    everyday: true,
  };
};
