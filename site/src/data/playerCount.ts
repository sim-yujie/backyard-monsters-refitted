import { SITE } from "../config";

/**
 * How long the home page waits for the count. The page is made in the US and
 * the game server is in Singapore, so a first connection alone takes most of
 * a second: with 1 s the live page never had it (27 Dec 2026). The page is
 * kept for five minutes, so few visitors wait.
 */
const WAIT_MS = 4_000;

export async function getWeeklyPlayerCount(): Promise<number | undefined> {
  try {
    const url = process.env.PLAYER_COUNT_URL || SITE.playerCountUrl;
    const response = await fetch(url, { signal: AbortSignal.timeout(WAIT_MS) });
    if (!response.ok) return;

    const { active7 } = (await response.json()) as { active7?: unknown };
    if (typeof active7 === "number" && Number.isSafeInteger(active7) && active7 >= 0) return active7;
  } catch (error) {
    // The homepage can still render while game stats are unavailable.
    console.warn("Player count not read:", error instanceof Error ? error.name : "unknown");
  }
}
