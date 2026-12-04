import { SITE } from "../config";

export async function getWeeklyPlayerCount(): Promise<number | undefined> {
  try {
    const url = process.env.PLAYER_COUNT_URL || SITE.playerCountUrl;
    const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
    if (!response.ok) return;

    const { active7 } = (await response.json()) as { active7?: unknown };
    if (typeof active7 === "number" && Number.isSafeInteger(active7) && active7 >= 0) return active7;
  } catch {
    // The homepage can still render while game stats are unavailable.
  }
}
