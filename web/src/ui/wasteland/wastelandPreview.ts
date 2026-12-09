import type { WastelandState, WastelandYard } from "@/api/wasteland";
import { WASTELAND_LOOKS, WastelandScreen, type WastelandLook } from "./WastelandScreen";

/**
 * The Frozen Wasteland's map at its busiest, with no server (DEV builds only,
 * `main.ts` `__wastelandPreview`): for the layout check (`web/e2e/layout`) and
 * pictures. Day 7 of a run: the outer ring cleared on two arms, a damaged yard
 * with a call for help, a friend's call, and a yard picked so its card shows.
 */

const DAY = 86_400;
const RING_SIZES = [18, 6, 12, 6, 1] as const;
const PER_ARM = [3, 1, 2, 1] as const;

/** Each ring's payout per flattened yard, outermost first (owner, 9 Dec 2026). */
const PAYOUT_EACH = [3_000_000, 5_000_000, 4_000_000, 6_000_000, 8_000_000];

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
        toughness: [1, 3, 2, 4, 5][ring]!,
        status: "waiting",
        fedBy,
      });
    });
  }
  return list;
};

/** Day 7: arms I and II's outer leaves cleared and arm I's gate too; a damaged, called yard; the rest as the calendar says. */
export const previewState = (now = Math.floor(Date.now() / 1000)): WastelandState => {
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
    endsAt: start + 14 * DAY,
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
    throne: { cleared: false, claimed: false, claimable: false },
    helperShiny: 5,
  } as WastelandState;
};

/** Opens the screen in `look` (default `a`) on the busy map, `307` picked; returns its close. */
export const previewWasteland = (host: HTMLElement, look: string = "a"): (() => void) => {
  const chosen: WastelandLook = (WASTELAND_LOOKS as readonly string[]).includes(look) ? (look as WastelandLook) : "a";
  const state = previewState();
  const screen = new WastelandScreen(
    host,
    {
      attack: () => undefined,
      callForHelp: async () => state,
      openFriend: async () => null,
      openOwn: async () => state,
      claimKrampus: () => undefined,
    },
    chosen,
  );
  screen.setState(state);
  screen.select("307");
  return () => screen.close();
};
