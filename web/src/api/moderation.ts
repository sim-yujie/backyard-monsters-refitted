import { DISCORD_URL } from "@/config";
import { ApiError, get, post } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * A word from the game team (server `services/admin/moderation.ts`): a
 * warning or a chat pause shows as a pop-up in the yard until the player
 * closes it, and a ban is told at sign-in, in the player's own time.
 *
 * - `GET  /api/:apiVersion/bm/moderation/notice`: the oldest one not closed.
 * - `POST /api/:apiVersion/bm/moderation/notice/:id/seen`: closed.
 */

export interface ModerationNotice {
  readonly id: number;
  /** `warn`: a warning; `mute`: chat is paused until `until`. */
  readonly kind: "warn" | "mute";
  /** The game team's words. */
  readonly text: string;
  readonly until: string | null;
  readonly at: string;
}

interface NoticeResponse extends ApiEnvelope {
  notice?: ModerationNotice | null;
}

export const fetchModerationNotice = async (): Promise<ModerationNotice | null> =>
  (await get<NoticeResponse>("/api/:apiVersion/bm/moderation/notice")).notice ?? null;

export const seeModerationNotice = (id: number): Promise<ApiEnvelope> =>
  post(`/api/:apiVersion/bm/moderation/notice/${id}/seen`);

/** A time in the player's own clock: "Tue 10 Nov, 14:05". */
export const localWhen = (at: number | string): string =>
  new Date(at).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

/** What a banned player is told: until when (or for good) and why. */
export const banWords = (until: number | string | null, reason: string | null | undefined): string => {
  const when = until === null ? "for good" : `until ${localWhen(until)}`;
  const why = reason?.trim();
  return `Your account is banned ${when}.${why ? ` Reason: ${why}` : ""}`;
};

/**
 * What a player suspended in a ban wave reads (patch 11.5, owner 13 Dec
 * 2026; server `services/admin/moderation.ts` SUSPENDED_TEXT): no reason,
 * only how to appeal. The sign-in screen makes the address a link
 * ({@link appealPieces}).
 */
export const SUSPENDED_WORDS = `This account is suspended. To appeal, write to the game team on Discord: ${DISCORD_URL}`;

/**
 * A refusal's words split around the Discord address, so the sign-in screen
 * can show it as a link; one text piece when it holds none.
 */
export const appealPieces = (text: string): { text: string; href?: string }[] => {
  const at = text.indexOf(DISCORD_URL);
  if (at < 0) return [{ text }];
  return [
    ...(at > 0 ? [{ text: text.slice(0, at) }] : []),
    { text: DISCORD_URL, href: DISCORD_URL },
    ...(at + DISCORD_URL.length < text.length ? [{ text: text.slice(at + DISCORD_URL.length) }] : []),
  ];
};

/** Fills a refusal line (the sign-in screen's error): its words, with the Discord address as a link. */
export const showRefusal = (element: HTMLElement, text: string): void => {
  element.replaceChildren(
    ...appealPieces(text).map((piece) => {
      if (!piece.href) return document.createTextNode(piece.text);
      const link = document.createElement("a");
      link.href = piece.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = piece.text;
      return link;
    }),
  );
};

/**
 * The sign-in refusal for a ban from the game team, worded in the player's
 * own time (a ban wave's suspension: {@link SUSPENDED_WORDS}); null for any
 * other failure.
 */
export const banRefusal = (caught: unknown): string | null => {
  if (!(caught instanceof ApiError)) return null;
  const data = caught.details?.data as { reason?: unknown; until?: unknown; banReason?: unknown; suspended?: unknown } | undefined;
  if (data?.reason !== "banned") return null;
  if (data.suspended === true) return SUSPENDED_WORDS;
  const until = typeof data.until === "string" ? data.until : null;
  return banWords(until, typeof data.banReason === "string" ? data.banReason : null);
};
