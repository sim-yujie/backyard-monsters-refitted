import type { EntityManager } from "@mikro-orm/postgresql";

import { BANNERS, DEFAULT_BANNER, type BannerDef } from "../../game-data/banners.js";
import { earnedAchievements, earnedTitles } from "../titles/titles.js";
import { winsOf } from "../titles/winners/winnerStore.js";

/**
 * Player card banners (beta 12, `game-data/banners.ts`): which banners a
 * player owns, and the one their card shows.
 *
 * OWNED = every starter banner (no row: `backyard` is everyone's without a
 * backfill) ∪ the rows in `bym.player_banner`
 * (`20270108_CreatePlayerBanners.ts`), which {@link grantBanner} writes ∪ the
 * banners that go with a title, a winner title or an achievement the player
 * has. Those are asked each time and never stored: titles, wins and
 * achievements are already kept for good, so one earned before its banner
 * existed counts.
 *
 * SHOWN = `bym.player_profile.banner`, set only to an owned banner
 * ({@link equipBanner}); null, or a banner no longer in the catalogue, shows
 * the default. Profiles read it from the row they already read
 * ({@link shownBannerOf}).
 *
 * LOAD: the list is read only when the player opens their own Banners tab or
 * equips one: one primary-key lookup on `player_banner` and one on
 * `player_profile`, plus what the title picker beside it reads (the earned
 * titles, the wins, the achievements record). Equipping reads only what the
 * one banner needs. Nothing runs on a timer.
 */

/** One banner as the player's own Banners tab lists it. */
export interface BannerView {
  id: string;
  name: string;
  how: string;
  owned: boolean;
  /** Unix seconds it was given or its title was earned, where that is kept. */
  obtainedAt?: number;
}

export interface BannerList {
  banners: BannerView[];
  /** The banner the card shows (the default when none was picked). */
  equipped: string;
}

/** The catalogue every function reads; a test passes its own. */
type Catalogue = readonly BannerDef[];
const find = (catalogue: Catalogue, id: string): BannerDef | undefined => catalogue.find((banner) => banner.id === id);

/** A stored banner id as a card shows it: the default for none or one no longer in the catalogue. */
export const shownBannerOf = (stored: string | null | undefined, catalogue: Catalogue = BANNERS): string =>
  stored && find(catalogue, stored) ? stored : DEFAULT_BANNER;

/** The banners given to `userid` (id → unix seconds), catalogue ones only. */
const grantedBanners = async (em: EntityManager, userid: number, catalogue: Catalogue): Promise<Map<string, number>> => {
  const rows = await em.execute<{ banner_id: string; obtained_at: Date | string }[]>(
    `SELECT banner_id, obtained_at FROM bym.player_banner WHERE userid = ?`,
    [userid],
  );
  return new Map(
    rows
      .filter((row) => find(catalogue, row.banner_id))
      .map((row) => [row.banner_id, Math.floor(new Date(row.obtained_at).getTime() / 1000)]),
  );
};

/**
 * Every banner of `catalogue` `userid` owns: id → unix seconds, or undefined
 * where no time is kept (starters, achievements). Reads only the sources the
 * catalogue's banners need.
 */
const ownedBanners = async (em: EntityManager, userid: number, catalogue: Catalogue): Promise<Map<string, number | undefined>> => {
  const needs = (kind: BannerDef["obtain"]["kind"]): boolean => catalogue.some((banner) => banner.obtain.kind === kind);
  const [granted, titles, wins, achievements] = await Promise.all([
    needs("granted") ? grantedBanners(em, userid, catalogue) : null,
    needs("title") ? earnedTitles(em, userid) : null,
    needs("winner") ? winsOf(em, userid) : null,
    needs("achievement") ? earnedAchievements(em, userid) : null,
  ]);
  const owned = new Map<string, number | undefined>(granted ?? []);
  for (const { id, obtain } of catalogue) {
    if (obtain.kind === "starter") owned.set(id, undefined);
    else if (obtain.kind === "title" && titles?.has(obtain.title)) owned.set(id, titles.get(obtain.title));
    else if (obtain.kind === "winner" && wins?.has(obtain.title)) owned.set(id, wins.get(obtain.title)?.endedAt);
    else if (obtain.kind === "achievement" && achievements?.has(obtain.id)) owned.set(id, undefined);
  }
  return owned;
};

/** Whether `userid` owns `bannerId`. */
export const ownsBanner = async (
  em: EntityManager,
  userid: number,
  bannerId: string,
  catalogue: Catalogue = BANNERS,
): Promise<boolean> => {
  const banner = find(catalogue, bannerId);
  return banner !== undefined && (await ownedBanners(em, userid, [banner])).has(bannerId);
};

/** The player's own banner list: every banner in the catalogue's order, owned or not, and the equipped one. */
export const readBannerList = async (em: EntityManager, userid: number, catalogue: Catalogue = BANNERS): Promise<BannerList> => {
  const [owned, [row]] = await Promise.all([
    ownedBanners(em, userid, catalogue),
    em.execute<{ banner: string | null }[]>(`SELECT banner FROM bym.player_profile WHERE userid = ?`, [userid]),
  ]);
  const stored = row?.banner ?? null;
  const equippedDef = stored ? find(catalogue, stored) : undefined;
  return {
    banners: catalogue.map((banner) => {
      const at = owned.get(banner.id);
      return {
        id: banner.id,
        name: banner.name,
        how: banner.how,
        owned: owned.has(banner.id),
        ...(at !== undefined && { obtainedAt: at }),
      };
    }),
    equipped: equippedDef && owned.has(equippedDef.id) ? equippedDef.id : DEFAULT_BANNER,
  };
};

export type EquipBannerResult = { outcome: "equipped"; equipped: string } | { outcome: "unknown" | "notOwned" };

/** Shows `bannerId` on the player's card. Only an owned banner can be equipped. */
export const equipBanner = async (
  em: EntityManager,
  userid: number,
  bannerId: string,
  catalogue: Catalogue = BANNERS,
): Promise<EquipBannerResult> => {
  if (!find(catalogue, bannerId)) return { outcome: "unknown" };
  if (!(await ownsBanner(em, userid, bannerId, catalogue))) return { outcome: "notOwned" };
  await em.execute(
    `INSERT INTO bym.player_profile (userid, bio, photo_version, photo_hidden, upload_blocked, updated_at, banner)
     VALUES (?, '', 0, false, false, now(), ?)
     ON CONFLICT (userid) DO UPDATE SET banner = EXCLUDED.banner, updated_at = now()`,
    [userid, bannerId],
  );
  return { outcome: "equipped", equipped: bannerId };
};

/**
 * Gives `userid` a `granted` banner (an event prize, a reward). Any other
 * kind, an unknown banner or one already given changes nothing. Returns
 * whether it was new.
 */
export const grantBanner = async (
  em: EntityManager,
  userid: number,
  bannerId: string,
  now: Date = new Date(),
  catalogue: Catalogue = BANNERS,
): Promise<boolean> => {
  const banner = find(catalogue, bannerId);
  if (banner?.obtain.kind !== "granted") return false;
  const rows = await em.execute<{ banner_id: string }[]>(
    `INSERT INTO bym.player_banner (userid, banner_id, obtained_at) VALUES (?, ?, ?)
     ON CONFLICT DO NOTHING RETURNING banner_id`,
    [userid, bannerId, now],
  );
  return rows.length > 0;
};
