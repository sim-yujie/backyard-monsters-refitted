import type { BrukwarBoard, BrukwarBoardRow } from "@/api/brukwarBoard";
import { openBrukwarBoard } from "./BrukwarBoardDialog";

/**
 * Brukkarg War's leaderboard at its busiest (beta 12), for the layout check
 * and screenshots: a full top 100 with long names and the player's own row
 * below it ("You: #N"). Dev and layout-check builds only (`main.ts`).
 */
export const busyBrukwarBoard = (): BrukwarBoard => {
  const names = ["GooMaster_Supreme_2026", "Brukbuster", "zz_fortress", "Twiggy", "TheGoo", "PokeyQueen", "Kozu_Killer", "Dreadnaut99"];
  const row = (rank: number, userId: number): BrukwarBoardRow => {
    const yards = Math.max(0, 5 - Math.floor(rank / 12));
    const waves = Math.max(1, 25 - Math.floor(rank / 6));
    return { rank, userId, name: `${names[rank % names.length]}${rank > 8 ? rank : ""}`, pic: null, photo: null, score: waves + yards * 1_000, waves, yards };
  };
  const top = Array.from({ length: 100 }, (_, index) => row(index + 1, 9_000 + index));
  return { runId: "brukwar-preview", top, you: row(142, 2503), total: 318, endsAt: Math.floor(Date.now() / 1000) + 3 * 86_400, live: true };
};

/** Opens the busy board in `container`; returns its close. */
export const previewBrukwarBoard = (container: HTMLElement): (() => void) => {
  const popup = openBrukwarBoard({ container, load: () => Promise.resolve(busyBrukwarBoard()) });
  return () => popup.close();
};
