import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context, Middleware } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { actOnPhoto, listPhotoCases, parsePhotoAction } from "../../services/admin/photoReports.js";
import type { WordFilter } from "../../services/chat/badWords.js";
import { tellNewPhoto } from "../../services/alerts/alertFacts.js";
import type { NewPhotoAlert } from "../../services/alerts/moderationAlerts.js";
import { processPhoto } from "../../services/profile/photo.js";
import { checkBio, PROFILE_REFUSAL_WORDS, type ProfileRefusal } from "../../services/profile/profileRules.js";
import { readPhoto, readProfile, removeOwnPhoto, reportPhoto, saveBio, savePhoto } from "../../services/profile/profiles.js";
import { readTitleList, showTitle } from "../../services/titles/titles.js";
import { isFameReason } from "../../game-data/fame.js";
import { giveFame, type FameRefusal } from "../../services/fame/fame.js";
import { equipBanner, readBannerList } from "../../services/banners/banners.js";
import { parseShowcase, saveShowcase, type ShowcaseRefusal } from "../../services/showcase/showcase.js";
import { logger } from "../../utils/logger.js";

/**
 * Player profiles' routes (beta 7, `services/profile/`).
 *
 * The game's, signed in:
 *
 *   GET  /api/:apiVersion/bm/profile/:userid         a player's profile (their own adds the photo rules)
 *   POST /api/:apiVersion/bm/profile/bio             { bio }: the bio, word-filtered
 *   POST /api/:apiVersion/bm/profile/photo           { photo }: a JPEG data URL; stored re-encoded at 128x128
 *   POST /api/:apiVersion/bm/profile/photo/remove    takes the own photo down
 *   POST /api/:apiVersion/bm/profile/:userid/report  "Report inappropriate image"
 *   POST /api/:apiVersion/bm/profile/:userid/fame    { reason }: this week's fame, for good (beta 13, `services/fame/`)
 *   GET  /api/:apiVersion/profile/photos/:userid     the photo (an `<img>` sends no sign-in); `?v=` is the upload number
 *   GET  /api/:apiVersion/bm/titles                  the player's own titles, earned or not, and the shown one (beta 12)
 *   POST /api/:apiVersion/bm/titles/show             { title }: an earned title's id to show, or null for none
 *   GET  /api/:apiVersion/bm/banners                 the player's own card banners, owned or not, and the equipped one (beta 12)
 *   POST /api/:apiVersion/bm/banners/equip           { banner }: an owned banner's id to show on their card
 *   POST /api/:apiVersion/bm/showcase                { achievements }: up to three earned achievements' numbers to pin; [] for none
 *
 * The dashboard's, behind the owner-only check like every `/admin` route:
 *
 *   GET  /api/:apiVersion/admin/photoreports?status=open|closed&offset=
 *   POST /api/:apiVersion/admin/photoreports/:userid/act   { action: keep | remove | block | unblock }
 *
 * The middleware comes in as arguments so a test can mount these on a bare
 * router: this file does not boot the server. The photo upload carries a
 * picture, so it does not go through `logRequest`.
 */

export interface ProfileRouteDeps {
  readonly em: () => EntityManager;
  /** The game's sign-in check (`verifyUserAuth`) and account checks. */
  readonly signedIn: readonly Middleware[];
  readonly adminOnly: Middleware;
  readonly limiters: {
    readonly read: Middleware;
    readonly write: Middleware;
    readonly upload: Middleware;
    readonly report: Middleware;
    readonly image: Middleware;
    readonly showcase: Middleware;
  };
  readonly filter: () => WordFilter;
  /** Says a brand-new account's photo upload on Telegram; tests pass a recorder. */
  readonly alertNewPhoto?: (upload: NewPhotoAlert) => Promise<unknown>;
  readonly now?: () => Date;
}

const ok = (ctx: Context, body: Record<string, unknown>): void => {
  ctx.status = Status.OK;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: 0, ...body };
};

const refuse = (ctx: Context, status: number, reason: ProfileRefusal, extra: Record<string, unknown> = {}): void => {
  ctx.status = status;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: PROFILE_REFUSAL_WORDS[reason], reason, ...extra };
};

/** A title the player cannot show: 400 (never 403, which the game reads as signed out). */
export const TITLE_REFUSAL_WORDS = {
  unknown: "That title does not exist.",
  notEarned: "You have not earned that title yet.",
} as const;

/** A banner the player cannot equip: 400. */
export const BANNER_REFUSAL_WORDS = {
  unknown: "That banner does not exist.",
  notOwned: "You do not own that banner yet.",
} as const;

/** A showcase the player cannot pin: 400. */
export const SHOWCASE_REFUSAL_WORDS: Readonly<Record<ShowcaseRefusal, string>> = {
  badRequest: "Pick up to 3 achievements.",
  tooMany: "Pick up to 3 achievements.",
  repeated: "Pick each achievement once.",
  unknown: "That achievement does not exist.",
  notEarned: "You have not earned that achievement yet.",
};

/** Why fame was not given: 409 (404 for no such player). A block is never named. */
export const FAME_REFUSAL_WORDS: Readonly<Record<FameRefusal | "badReason", string>> = {
  self: "You can't give fame to yourself.",
  notFound: "That player was not found.",
  unavailable: "You can't give fame to this player.",
  lowLevel: "You need level 20 to give fame.",
  samePlace: "You play from the same place as this player.",
  recently: "You gave this player fame in the last 4 weeks.",
  usedThisWeek: "You already gave your fame this week.",
  badReason: "Pick a reason.",
};

const refuseBanner = (ctx: Context, reason: keyof typeof BANNER_REFUSAL_WORDS): void => {
  ctx.status = Status.BAD_REQUEST;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: BANNER_REFUSAL_WORDS[reason], reason };
};

const refuseShowcase = (ctx: Context, reason: ShowcaseRefusal): void => {
  ctx.status = Status.BAD_REQUEST;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: SHOWCASE_REFUSAL_WORDS[reason], reason };
};

const refuseTitle = (ctx: Context, reason: keyof typeof TITLE_REFUSAL_WORDS): void => {
  ctx.status = Status.BAD_REQUEST;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: TITLE_REFUSAL_WORDS[reason], reason };
};

/** The user id in the path, or null after answering 404. */
const useridOf = (ctx: Context): number | null => {
  const id = Number(ctx.params.userid);
  if (!Number.isSafeInteger(id) || id < 1) {
    refuse(ctx, Status.NOT_FOUND, "notFound");
    return null;
  }
  return id;
};

const intOf = (raw: unknown): number | undefined => {
  const value = Number(raw);
  return raw !== undefined && raw !== "" && Number.isSafeInteger(value) ? value : undefined;
};

export const mountProfileRoutes = (router: Router, deps: ProfileRouteDeps): void => {
  const api = "/api/:apiVersion";
  const now = deps.now ?? (() => new Date());
  const { limiters } = deps;

  router.get(`${api}/bm/profile/:userid`, apiVersion, ...deps.signedIn, limiters.read, async (ctx) => {
    const userid = useridOf(ctx);
    if (userid === null) return;
    const profile = await readProfile(deps.em(), ctx.authUser.userid, userid, now());
    if (!profile) return refuse(ctx, Status.NOT_FOUND, "notFound");
    ok(ctx, { profile });
  });

  router.post(`${api}/bm/profile/bio`, apiVersion, ...deps.signedIn, limiters.write, async (ctx) => {
    const checked = checkBio((ctx.request.body as { bio?: unknown } | undefined)?.bio, deps.filter());
    if (!checked.ok) return refuse(ctx, Status.BAD_REQUEST, checked.reason);
    await saveBio(deps.em(), ctx.authUser.userid, checked.bio);
    ok(ctx, { bio: checked.bio });
  });

  router.post(`${api}/bm/profile/photo`, apiVersion, ...deps.signedIn, limiters.upload, async (ctx) => {
    const processed = processPhoto((ctx.request.body as { photo?: unknown } | undefined)?.photo);
    if (!processed.ok) {
      return refuse(ctx, Status.BAD_REQUEST, processed.reason);
    }
    const em = deps.em();
    const saved = await savePhoto(em, ctx.authUser.userid, processed.bytes, now());
    if (saved.outcome === "refused") {
      // 409, never 403: the game reads 401/403 as signed out.
      return refuse(ctx, Status.CONFLICT, saved.reason, {
        ...(saved.nextAt && { nextAt: saved.nextAt.toISOString() }),
      });
    }
    logger.info(`Profiles: ${ctx.authUser.userid} uploaded photo ${saved.version} (${processed.bytes.length} bytes)`);
    // A brand-new account's photo is said on Telegram (name and link, never the photo).
    void tellNewPhoto(deps.em(), ctx.authUser.userid, now(), deps.alertNewPhoto);
    ok(ctx, { profile: await readProfile(em, ctx.authUser.userid, ctx.authUser.userid, now()) });
  });

  router.post(`${api}/bm/profile/photo/remove`, apiVersion, ...deps.signedIn, limiters.write, async (ctx) => {
    const em = deps.em();
    await removeOwnPhoto(em, ctx.authUser.userid);
    ok(ctx, { profile: await readProfile(em, ctx.authUser.userid, ctx.authUser.userid, now()) });
  });

  router.post(`${api}/bm/profile/:userid/report`, apiVersion, ...deps.signedIn, limiters.report, async (ctx) => {
    const userid = useridOf(ctx);
    if (userid === null) return;
    const done = await reportPhoto(deps.em(), ctx.authUser.userid, userid, now());
    if (done.outcome === "notFound") return refuse(ctx, Status.NOT_FOUND, "notFound");
    if (done.outcome === "self") return refuse(ctx, Status.BAD_REQUEST, "self");
    if (done.outcome === "noPhoto") return refuse(ctx, Status.CONFLICT, "noPhoto");
    ok(ctx, { reported: true, already: done.outcome === "already" });
  });

  // Fame (beta 13). The answer is the receiver's total and what the giver can
  // do next; only the receiver's own bell says who gave it and why.
  router.post(`${api}/bm/profile/:userid/fame`, apiVersion, ...deps.signedIn, limiters.write, async (ctx) => {
    const userid = useridOf(ctx);
    if (userid === null) return;
    ctx.set("Cache-Control", "no-store");
    const reason = (ctx.request.body as { reason?: unknown } | undefined)?.reason;
    if (!isFameReason(reason)) {
      ctx.status = Status.BAD_REQUEST;
      ctx.body = { error: FAME_REFUSAL_WORDS.badReason, reason: "badReason" };
      return;
    }
    const done = await giveFame(deps.em(), ctx.authUser.userid, userid, reason, now());
    if (done.outcome === "refused") {
      const why = done.give.reason;
      ctx.status = why === "notFound" ? Status.NOT_FOUND : Status.CONFLICT;
      ctx.body = { error: FAME_REFUSAL_WORDS[why], reason: why, giveFame: done.give };
      return;
    }
    ok(ctx, { fame: done.total, giveFame: done.give });
  });

  router.get(`${api}/profile/photos/:userid`, apiVersion, limiters.image, async (ctx) => {
    const userid = useridOf(ctx);
    if (userid === null) return;
    const photo = await readPhoto(deps.em(), userid);
    if (!photo) return refuse(ctx, Status.NOT_FOUND, "noPhoto");
    ctx.status = Status.OK;
    ctx.type = "image/jpeg";
    // The address carries the upload number (`?v=`), so a new photo is a new
    // address. Private: a shared cache must not keep one the owner takes down.
    ctx.set("Cache-Control", "private, max-age=86400");
    ctx.set("X-Content-Type-Options", "nosniff");
    ctx.set("Content-Security-Policy", "default-src 'none'");
    ctx.body = photo;
  });

  // Player titles (beta 12, `services/titles/titles.ts`): reading the list
  // works the player's titles out and stores new ones (the backfill).
  router.get(`${api}/bm/titles`, apiVersion, ...deps.signedIn, limiters.read, async (ctx) => {
    ok(ctx, { ...(await readTitleList(deps.em(), ctx.authUser.userid, now())) });
  });

  router.post(`${api}/bm/titles/show`, apiVersion, ...deps.signedIn, limiters.write, async (ctx) => {
    const raw = (ctx.request.body as { title?: unknown } | undefined)?.title;
    if (raw !== null && raw !== undefined && raw !== "" && typeof raw !== "string") {
      return refuseTitle(ctx, "unknown");
    }
    const wanted = typeof raw === "string" && raw !== "" ? raw : null;
    const done = await showTitle(deps.em(), ctx.authUser.userid, wanted, now());
    if (done.outcome !== "shown") return refuseTitle(ctx, done.outcome);
    ok(ctx, { shown: done.shown });
  });

  // Player card banners (beta 12, `services/banners/banners.ts`).
  router.get(`${api}/bm/banners`, apiVersion, ...deps.signedIn, limiters.read, async (ctx) => {
    ok(ctx, { ...(await readBannerList(deps.em(), ctx.authUser.userid)) });
  });

  router.post(`${api}/bm/banners/equip`, apiVersion, ...deps.signedIn, limiters.write, async (ctx) => {
    const raw = (ctx.request.body as { banner?: unknown } | undefined)?.banner;
    if (typeof raw !== "string" || raw === "" || raw.length > 32) return refuseBanner(ctx, "unknown");
    const done = await equipBanner(deps.em(), ctx.authUser.userid, raw);
    if (done.outcome !== "equipped") return refuseBanner(ctx, done.outcome);
    ok(ctx, { equipped: done.equipped });
  });

  // The achievement showcase (beta 13, `services/showcase/showcase.ts`): what is pinned comes with the profile.
  router.post(`${api}/bm/showcase`, apiVersion, ...deps.signedIn, limiters.showcase, async (ctx) => {
    const parsed = parseShowcase((ctx.request.body as { achievements?: unknown } | undefined)?.achievements);
    if (!parsed.ok) return refuseShowcase(ctx, parsed.reason);
    const done = await saveShowcase(deps.em(), ctx.authUser.userid, parsed.ids, now());
    if (done.outcome !== "saved") return refuseShowcase(ctx, done.reason);
    ok(ctx, { showcase: done.showcase });
  });

  const admin = `${api}/admin`;

  router.get(`${admin}/photoreports`, apiVersion, deps.adminOnly, async (ctx) => {
    ok(ctx, {
      ...(await listPhotoCases(deps.em(), {
        status: ctx.query.status === "closed" ? "closed" : "open",
        offset: intOf(ctx.query.offset),
        limit: intOf(ctx.query.limit),
        userid: intOf(ctx.query.userid),
      })),
    });
  });

  router.post(`${admin}/photoreports/:userid/act`, apiVersion, deps.adminOnly, async (ctx) => {
    const userid = useridOf(ctx);
    if (userid === null) return;
    const action = parsePhotoAction(ctx.request.body);
    if (!action.ok) {
      ctx.status = Status.BAD_REQUEST;
      ctx.body = { error: action.message, reason: "badRequest" };
      return;
    }
    const done = await actOnPhoto(deps.em(), userid, action.value, ctx.authUser.userid, now());
    if (done.outcome !== "done") return refuse(ctx, Status.NOT_FOUND, "notFound");
    logger.info(`Dashboard: ${ctx.authUser.userid} ${action.value} photo of ${userid}`);
    ok(ctx, { case: done.case });
  });
};
