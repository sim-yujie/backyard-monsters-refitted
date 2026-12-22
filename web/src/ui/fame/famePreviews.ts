import type { FameBoard, FameBoardRow, FameGive } from "@/api/fame";
import type { Profile } from "@/api/profile";
import { openLeaderboard } from "@/ui/leaderboard/LeaderboardDialog";
import { ProfileDialog } from "@/ui/profile/ProfileDialog";
import { openGiveFame } from "./GiveFameWindow";

/**
 * Fame's windows at their busiest, for the layout check and the window sheet
 * (web/e2e/layout/windows.ts): a dev build or the check's own only (main.ts).
 * Nothing here reaches the server. Each returns its close.
 */

type Close = () => void;

const LONG_NAME = "CaptainSprocketTheThird";
const never = (): Promise<never> => new Promise(() => undefined);

/** "Give fame" on its reasons, or on its "are you sure". */
export const previewGiveFame = (modal: HTMLElement, step: "reasons" | "sure" = "reasons"): Close => {
  const popup = openGiveFame({ container: modal, to: { userid: 1, username: LONG_NAME }, send: never, onGiven: () => undefined });
  if (step === "sure") popup.element.querySelector<HTMLButtonElement>(".fame-give__reason:last-child")?.click();
  return () => popup.close();
};

/** Someone else's profile with a long bio, a photo to report and the fame button, open or greyed. */
export const previewFameProfile = (modal: HTMLElement, give: FameGive = { can: true }): Close => {
  const profile: Profile = {
    userid: 1,
    username: LONG_NAME,
    pic: null,
    bio: "Trades pebbles for putty, twigs for anything. Ask me about trap layouts and I will answer, slowly, once the yard is quiet again.",
    photoVersion: 1,
    stats: { level: 64, townHall: 10, empirePoints: 512_345_678, achievements: { earned: 12, total: 22 }, friends: 87, joined: "2026-03-04T00:00:00.000Z", alliance: "The Rusty Gate Society", fame: 1_042 },
    title: { id: "backyard-friend", name: "Backyard Friend", rarity: "rare" },
    giveFame: give,
    own: false,
    reported: false,
    photoState: null,
  };
  const dialog = new ProfileDialog({
    container: modal,
    userid: 1,
    api: { fetchProfile: () => Promise.resolve(profile), saveBio: never, uploadPhoto: never, removePhoto: never, reportPhoto: never },
  });
  void dialog.load();
  return () => modal.querySelector<HTMLButtonElement>('.profile-popup button[aria-label^="Close"]')?.click();
};

/** A full month's list with the player's own row below it. */
export const busyFameBoard = (): FameBoard => {
  const names = [LONG_NAME, "MossyBolt", "TinkerTam", "Pebblewick", "Gloopster", "Nettle", "Bramblefoot", "OttoMudd"];
  const row = (rank: number, userId: number): FameBoardRow => ({
    rank,
    userId,
    name: `${names[rank % names.length]}${rank > 8 ? rank : ""}`,
    pic: null,
    photo: null,
    fame: Math.max(1, 120 - rank),
  });
  return {
    error: 0,
    startsAt: Date.UTC(2026, 8, 1) / 1000,
    endsAt: Date.UTC(2026, 9, 1) / 1000,
    top: Array.from({ length: 100 }, (_, index) => row(index + 1, 9_000 + index)),
    you: row(142, 2503),
  };
};

/** The Leaderboard on "Most helpful". */
export const previewFameBoard = (modal: HTMLElement): Close => {
  const popup = openLeaderboard({
    container: modal,
    userId: 2503,
    tab: "fame",
    load: () => Promise.resolve({ top: [], you: null, total: 0, builtAt: 0 }),
    loadFame: () => Promise.resolve(busyFameBoard()),
  });
  return () => popup.close();
};
