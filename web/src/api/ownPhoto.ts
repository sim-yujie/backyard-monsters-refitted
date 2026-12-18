/**
 * The signed-in player's own profile photo, for the account badge in the top
 * right (beta 7 fix, 13 Nov 2026: an uploaded photo never reached the badge,
 * which kept showing the critter).
 *
 * The photo is fetched once per page and kept here, so a HUD made again on
 * each screen does not ask again. The Profile window records every own
 * profile it shows (load, upload, remove), and each watcher hears the new
 * address at once.
 *
 * It keeps the player's own CARD the same way (beta 12, `ui/card/`): the
 * title and banner the HUD chip shows, which "Your card" changes
 * ({@link recordOwnCard}) and every watcher redraws from.
 */

import { fetchProfile, photoUrl, type Profile } from "./profile";
import type { ShownTitle } from "./titles";

/** What the player's own card shows that they can change. */
export interface OwnCard {
  readonly title: ShownTitle | null;
  /** The banner's id. */
  readonly banner: string;
}

type CardListener = (card: OwnCard) => void;

let card: { readonly userid: number; readonly card: OwnCard } | null = null;
const cardListeners = new Set<CardListener>();

const cardOf = (profile: Profile): OwnCard => ({ title: profile.title ?? null, banner: profile.banner ?? "backyard" });

type Listener = (url: string | null) => void;

let known: { readonly userid: number; readonly url: string | null } | null = null;
let loading: number | null = null;
const listeners = new Set<Listener>();

/** The photo's address on `profile`, or null when there is none to show. */
export const photoOf = (profile: Profile): string | null =>
  profile.photoVersion === null ? null : photoUrl(profile.userid, profile.photoVersion);

/** Records the player's own profile and tells every watcher. */
export const recordOwnProfile = (profile: Profile): void => {
  known = { userid: profile.userid, url: photoOf(profile) };
  for (const listener of listeners) listener(known.url);
  card = { userid: profile.userid, card: cardOf(profile) };
  for (const listener of cardListeners) listener(card.card);
};

/** A change "Your card" made (a new title or banner): every watcher redraws. */
export const recordOwnCard = (change: Partial<OwnCard>): void => {
  if (!card) return;
  card = { userid: card.userid, card: { ...card.card, ...change } };
  for (const listener of cardListeners) listener(card.card);
};

/** The own card as last known; null before the profile was read. */
export const ownCard = (): OwnCard | null => card?.card ?? null;

/** Fetches the own profile once (the badge and the chip share the read). */
const loadOwn = (userid: number): void => {
  if (loading === userid) return;
  loading = userid;
  void fetchProfile(userid)
    .then((profile) => {
      if (profile.own) recordOwnProfile(profile);
    })
    .catch(() => undefined)
    .finally(() => {
      if (loading === userid) loading = null;
    });
};

/**
 * Calls `listener` with `userid`'s own card now if it is known, else once it
 * is fetched, and again whenever it changes. Returns the way to stop.
 */
export const watchOwnCard = (userid: number, listener: CardListener): (() => void) => {
  cardListeners.add(listener);
  if (card?.userid === userid) listener(card.card);
  else loadOwn(userid);
  return () => cardListeners.delete(listener);
};

/**
 * Calls `listener` with `userid`'s photo address (null for none) now if it is
 * known, else once it is fetched, and again whenever it changes. Returns the
 * way to stop.
 */
export const watchOwnPhoto = (userid: number, listener: Listener): (() => void) => {
  listeners.add(listener);
  if (known?.userid === userid) listener(known.url);
  else loadOwn(userid);
  return () => listeners.delete(listener);
};

/** Forgets the photo, for a test. */
export const resetOwnPhoto = (): void => {
  known = null;
  loading = null;
  listeners.clear();
  card = null;
  cardListeners.clear();
};
