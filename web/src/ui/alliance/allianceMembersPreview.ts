import type { AllianceApi, AllianceMember, MyAlliance } from "@/api/alliance";
import type { AllianceProgressApi } from "@/api/allianceProgress";
import { inAlliance, setInAlliance } from "@/game/alliance/allianceButton";
import { allianceTradeOn, setAllianceTradeOn } from "@/game/alliance/tradeSwitch";
import type { SeenStep } from "@/api/seen";
import { AllianceWindow } from "./AllianceWindow";

/**
 * The layout check's way to the alliance Members tab as its Leader (web/e2e/layout;
 * owner, 9 Dec 2026: "Helped today" and "Outposts" columns): the real window
 * on its Members tab, filled with a fixed, busy alliance of 30 members, with
 * no server and nothing sent. A fresh sandbox account is in no alliance and
 * not on Map Room 2, so no real way in reaches this tab. Installed as
 * `window.__allianceMembers()` in a dev build or one built with
 * VITE_LAYOUT_CHECK=1, never in a release build. Returns its close.
 */

const ok = <T extends object>(value: T) => Promise.resolve({ ok: true as const, ...value });

const NAMES = [
  "yardtester", "otterlord", "chloe_zaps", "Lucky_Yard", "SillyMole", "anna1996", "leo95", "stonyraider",
  "Critter61", "Fuzzy_Shiner", "redzafreeti", "noodle75", "StinkyToad", "Longest_Name_Allowed_Here", "goo_baron",
  "PebbleQueen", "twigsnapper99", "MoltenMike", "frostbite_kid", "crabby_carl", "Quiet_Quinn", "Bolt_Bandit",
  "mushroom_mo", "DaveTheBrave", "zappy_zoe", "TitanTina", "pumpkin_pat", "Sir_Loots_A_Lot", "Kraken_Kev", "last_one_in",
];
const SEEN: readonly (SeenStep | null)[] = ["online", "today", "week", "weeks", "month", null];

const member = (index: number): AllianceMember => {
  const helped = index % 3 !== 2;
  const quests = helped ? (index % 4) + (index % 5 === 0 ? 0 : 1) : 0;
  const share = helped && index % 2 === 1 ? ((index * 17) % 95) + 5 : 0;
  return {
    user_id: 900 + index,
    display_name: NAMES[index] ?? `member_${index}`,
    pic_square: null,
    photo: null,
    level: 20 + ((index * 7) % 41),
    points: 1_000_000 - index * 1_000,
    online: index % 6 === 0,
    seen: index === 0 ? null : (SEEN[index % SEEN.length] ?? null),
    role: index === 0 ? "leader" : index < 4 ? "officer" : "member",
    activity: {
      helped_today: helped && (quests > 0 || share > 0),
      quests_today: quests,
      goal_share_today: share,
      outposts: (index * 5) % 13,
    },
  };
};

const MEMBERS: readonly AllianceMember[] = Array.from({ length: NAMES.length }, (_, index) => member(index));

const ALLIANCE: MyAlliance = {
  alliance_id: 1,
  name: "Justice League",
  image: 4,
  description: "Just a simple alliance",
  leader_name: "yardtester",
  number_of_members: MEMBERS.length,
  online_members: 5,
  type: "conquest",
  member_limit: 30,
  officer_limit: 4,
  points: 2401,
  points_spent: 0,
  type_options: [],
  role: "leader",
  permissions: [
    "invite", "answerRequest", "kickMember", "kickOfficer", "setRank", "handOver", "editAd", "pickShield",
    "rename", "switchType", "disband", "suggestedMembers", "viewMemberActivity",
  ],
  must_rename: false,
  rename_available_at: null,
  can_take_over: false,
  trade_on: false,
};

const API: AllianceApi = {
  mine: () => ok({ alliance: ALLIANCE, rejoinAt: null }),
  members: () => ok({ members: MEMBERS }),
  search: () => ok({ alliances: [], pageSize: 10, totalResults: 0 }),
  create: () => ok({ alliance: null }),
  edit: () => ok({}),
  changeType: () => ok({}),
  rename: (name: string) => ok({ name }),
  takeOver: () => ok({}),
  report: () => ok({}),
  leave: () => ok({}),
  requestJoin: () => ok({ joined: false }),
  invite: () => ok({ inviteId: 1 }),
  answerInvite: () => ok({}),
  kick: () => ok({}),
  handOver: () => ok({}),
  setRank: () => ok({}),
  messages: () => ok({ messages: [] }),
  suggested: () => ok({ members: [] }),
};

const PROGRESS: AllianceProgressApi = {
  lightStar: () => ok({}),
  suggestStar: () => ok({}),
  setGoal: () => ok({}),
  removeGoal: () => ok({}),
  territory: () => ok({ rows: [] }),
  news: () => ok({ news: [] }),
};

/** Opens the Members tab as the Leader in `layer`; the returned close shuts it and puts the game's alliance state back. */
export const previewAllianceMembers = (layer: HTMLElement): (() => void) => {
  const wasMember = inAlliance();
  const wasTrade = allianceTradeOn();
  // However it shuts (its own Close, or the returned close), the game's state comes back.
  const restore = (): void => {
    setInAlliance(wasMember);
    setAllianceTradeOn(wasTrade);
  };
  const view = new AllianceWindow({
    api: API,
    progressApi: PROGRESS,
    myId: () => MEMBERS[0]?.user_id ?? null,
    players: { search: () => Promise.resolve([]) },
    chat: { setAllianceRoom: () => undefined },
    tab: "members",
    onClose: restore,
  }).mount(layer);
  return () => view.close();
};
