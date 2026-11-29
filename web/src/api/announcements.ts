import { apiUrl, get, getAuthToken, post } from "./http";
import type { ApiEnvelope, CoinGain } from "./types";

/**
 * The owner's in-game announcements (server `controllers/announcements/routes.ts`):
 *
 *   GET  /api/:apiVersion/bm/announcements              the current ones, newest first
 *   POST /api/:apiVersion/bm/announcements/:id/dismiss  "Got it", kept per account
 *   POST /api/:apiVersion/bm/announcements/:id/claim    the gift's Shiny and Glimmers, once per account
 *   GET  /api/:apiVersion/announcements/images/:id      a picture, for an `<img src>`
 */

/** One current announcement as the game gets it. */
export interface Announcement {
  readonly id: number;
  readonly title: string;
  /** Plain text with line breaks; `http(s)://` addresses become links. */
  readonly body: string;
  readonly imageIds: readonly number[];
  /** When it became current, ISO. */
  readonly shownFrom: string;
  readonly endsAt: string | null;
  /** Whether it is done with for this player: "Got it" pressed, and any gift claimed. */
  readonly dismissed: boolean;
  /** The gift this player may claim; absent or 0 is none. */
  readonly shiny?: number;
  /** The Glimmers in the gift; absent or 0 is none. */
  readonly glimmers?: number;
  /** Whether this player claimed the gift. */
  readonly claimed?: boolean;
}

export interface AnnouncementList extends ApiEnvelope {
  readonly announcements: Announcement[];
}

export const fetchAnnouncements = (): Promise<AnnouncementList> =>
  get<AnnouncementList>("/api/:apiVersion/bm/announcements");

/** The queue reuses the list on later visits; our own writes make it stale. */
let listRevision = 0;
let visitList: { token: string | null; marker: string; revision: number; list: Promise<Announcement[]> } | undefined;

export const announcementsForVisit = (marker: string | undefined): Promise<Announcement[]> => {
  const token = getAuthToken();
  // An older server cannot say whether the list changed: ask on every visit as before.
  if (marker === undefined) {
    visitList = undefined;
    return fetchAnnouncements().then((answer) => answer.announcements);
  }
  if (visitList?.token === token && visitList.marker === marker && visitList.revision === listRevision) return visitList.list;
  const entry = { token, marker, revision: listRevision, list: fetchAnnouncements().then((answer) => answer.announcements) };
  visitList = entry;
  void entry.list.catch(() => { if (visitList === entry) visitList = undefined; });
  return entry.list;
};

export const dismissAnnouncement = async (id: number): Promise<ApiEnvelope> => {
  try {
    return await post<ApiEnvelope>(`/api/:apiVersion/bm/announcements/${id}/dismiss`);
  } finally {
    // A lost answer may still have committed the dismissal.
    listRevision += 1;
  }
};

export interface GiftClaim extends ApiEnvelope {
  readonly shiny: number;
  /** The Glimmers it gave; absent from an older server. */
  readonly glimmers?: number;
  /** True when an earlier press gave it. */
  readonly already: boolean;
  /** The Glimmers balance after it, when the gift had Glimmers. */
  readonly eventcoins?: number;
  /** What this press paid in Glimmers, for the "+100" notice. */
  readonly coinsGained?: readonly CoinGain[];
}

export const claimAnnouncementGift = async (id: number): Promise<GiftClaim> => {
  try {
    return await post<GiftClaim>(`/api/:apiVersion/bm/announcements/${id}/claim`);
  } finally {
    // A lost answer may still have paid the gift.
    listRevision += 1;
  }
};

/** A published announcement's picture. */
export const announcementImageUrl = (id: number): string =>
  apiUrl(`/api/:apiVersion/announcements/images/${id}`);
