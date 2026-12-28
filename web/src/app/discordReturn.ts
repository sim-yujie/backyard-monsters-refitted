/**
 * Coming back from Discord's approval page ("Connect Discord",
 * `ui/discord/DiscordLinkDialog.ts`). Discord opens the game page at
 * {@link DISCORD_RETURN_PATH} with a one-use code. `main.ts` takes it off the
 * address before anything else runs, so no reload, bookmark or error report
 * holds it, and keeps it for this tab until the yard is open
 * (`game/yard/plugins/discordLink.ts`): on a phone the page may open in
 * another browser window where the player signs in first.
 */

/** `<WEB_URL>/discord` on the server (`DiscordLinkConfig.ts`), a rewrite in `web/vercel.json`. */
export const DISCORD_RETURN_PATH = "/discord";

export type DiscordReturn = { readonly kind: "approved"; readonly code: string; readonly state: string } | { readonly kind: "cancelled" | "failed"; readonly state?: string | undefined };

const KEY = "bymr.discordReturn";
/** The server forgets the try after ten minutes too. */
const KEEP_MS = 10 * 60_000;

/** The return in an address, or null when it is not one. */
export const discordReturnIn = (location: Pick<Location, "pathname" | "search">): DiscordReturn | null => {
  if (location.pathname.replace(/\/+$/, "") !== DISCORD_RETURN_PATH) return null;
  const asked = new URLSearchParams(location.search);
  const code = asked.get("code");
  const state = asked.get("state") ?? undefined;
  if (code && state) return { kind: "approved", code, state };
  const error = asked.get("error");
  if (error === "access_denied") return { kind: "cancelled", state };
  // The bare address, typed or bookmarked, is only the game.
  return error ? { kind: "failed", state } : null;
};

/** Takes the return off the address bar and keeps it for the yard. */
export const keepDiscordReturn = (): void => {
  if (window.location.pathname.replace(/\/+$/, "") !== DISCORD_RETURN_PATH) return;
  const back = discordReturnIn(window.location);
  try {
    history.replaceState(null, "", "/");
    if (back) sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), back }));
  } catch {
    // No storage: the player taps Connect again.
  }
};

/** The kept return, once: a second look finds none. */
export const takeDiscordReturn = (now = Date.now()): DiscordReturn | null => {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const kept = JSON.parse(raw) as { at: number; back: DiscordReturn };
    return now - kept.at < KEEP_MS ? kept.back : { kind: "failed", state: kept.back.state };
  } catch {
    return null;
  }
};
