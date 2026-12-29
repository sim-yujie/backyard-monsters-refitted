import bcrypt from "bcrypt";
import { randomBytes } from "crypto";
import JWT, { type SignOptions } from "jsonwebtoken";

import { User } from "../../database/models/user.model.js";
import { postgres, redis } from "../../server.js";
import { FilterFrontendKeys } from "../../utils/FrontendKey.js";
import type { KoaController } from "../../utils/KoaController.js";
import {
  emailPasswordErr,
  discordVerifyErr,
  userPermaBannedErr,
  userBannedErr,
  tokenAuthFailureErr,
  loginBackoffErr,
  maintenanceErr,
} from "../../errors/errors.js";
import { logger } from "../../utils/logger.js";
import { type JwtClaims, verifyJwtToken } from "../../middleware/auth.js";
import { Status } from "../../enums/StatusCodes.js";
import { UserLoginSchema } from "../../schemas/AuthSchemas.js";
import { Env } from "../../enums/Env.js";
import { fetchDiscordAvatar } from "../../services/discord/fetchDiscordAvatar.js";
import { requiresDiscordVerification } from "../../config/AccountConfig.js";
import { isBot } from "../../services/bots/isBot.js";
import { sessionTokenKey } from "../../services/auth/sessions.js";
import { maskEmail } from "../../utils/maskEmail.js";
import {
  clearLoginFailures,
  loginPausedFor,
  recordLoginFailure,
  rememberAddress,
} from "../../services/auth/loginBackoff.js";
import { banAtSignIn, banText, isSuspension } from "../../services/admin/moderation.js";
import { maintenanceNotice, maintenanceState, signInBlocked } from "../../services/admin/maintenance.js";
import { notePlayLogin } from "../../services/suspicious/recorder.js";
import { refuseScriptFlagSignIn } from "../../services/user/scriptFlag.js";

type SessionLifetime = NonNullable<SignOptions["expiresIn"]>;

/**
 * Compared against when no account has the email (issue #317), at the cost
 * players' hashes use, so a wrong email takes as long as a wrong password and
 * the timing does not say which emails have an account.
 */
const missingAccountHash = bcrypt.hash(randomBytes(16).toString("hex"), 10);

/**
 * Authenticates a user using a JWT token.
 *
 * This function verifies the provided JWT token and retrieves the associated user record
 * from the database. If the token is valid and the user exists, it returns the user record.
 * If the token is invalid or the user does not exist, it throws an authentication failure error.
 *
 * @param {Context} ctx - The Koa context object.
 * @returns {Promise<User>} - A promise that resolves to the authenticated user record.
 * @throws {Error} - Throws an error if the token is invalid or the user does not exist.
 */
const authenticateWithToken = async (token: string) => {
  const { user } = verifyJwtToken(token);

  const storedToken = await redis.get(sessionTokenKey(user.sessionType, user.email));
  if (storedToken !== token) {
    // A ban ends every session (`endAllSessions`), so a banned player's saved
    // token is gone: the game's resume is told about the ban, not "signed out".
    const known = await postgres.em.findOne(User, { email: user.email });
    if (known?.banned) await refuseBanned(known);
    throw tokenAuthFailureErr();
  }

  let userRecord = await postgres.em.findOne(User, { email: user.email });
  if (!userRecord) throw emailPasswordErr();

  return userRecord;
};

/**
 * Refuses a banned player, saying why and until when; a ban wave's
 * suspension says only that, and how to appeal. A ban for some days lifts
 * itself at the first sign-in after it ends (`services/admin/moderation.ts`);
 * the anticheat's have no end or reason.
 */
const refuseBanned = async (user: User): Promise<void> => {
  const ban = await banAtSignIn(postgres.em.fork(), user.userid);
  if (ban) {
    if (isSuspension(ban.reason)) throw userBannedErr({ ...ban, suspended: true }, banText(ban.until, ban.reason));
    throw ban.until || ban.reason ? userBannedErr(ban, banText(ban.until, ban.reason)) : userPermaBannedErr();
  }
  user.banned = false;
};

/**
 * Controller to handle user login.
 *
 * This controller authenticates a user based on either their email & password, or token.
 * The token is stored in Redis for each login request, to later be validated in the middleware.
 * Additionally, the controller checks if the user is banned or, on a production server with
 * REQUIRE_DISCORD_VERIFICATION set (`config/AccountConfig.ts`), has verified their Discord account.
 * The token signature is then constructed with the user's email and Discord ID, along with a flag
 * indicating if the user meets the Discord age check requirement.
 *
 * @param {Context} ctx - The Koa context object.
 * @returns {Promise<void>} - A promise that resolves when the controller is complete.
 * @throws {Error} - Throws an error if authentication fails or if the request body is invalid.
 */
export const login: KoaController = async (ctx) => {
  let { email, password, token, sessionType } = UserLoginSchema.parse(ctx.request.body);
  let user: User | null = null;

  if (token) {
    try {
      user = await authenticateWithToken(token);
    } catch (err) {
      if (!email || !password) throw err;
      logger.warn(`Token login failed: ${(err as Error).message}`);
    }
  }

  if (!user) {
    // Wrong passwords are counted per email and address, and per email; a run
    // of them pauses the email briefly, from that address or from addresses
    // it has not signed in from (security audit 2026-10-29, L2).
    const paused = email ? await loginPausedFor(email, ctx.ip) : 0;
    if (paused > 0) throw loginBackoffErr(paused);

    user = await postgres.em.findOne(User, { email });

    const isMatch = await bcrypt.compare(password ?? "", user?.password ?? (await missingAccountHash));
    if (!user || !isMatch) {
      if (email) await recordLoginFailure(email, ctx.ip);
      throw emailPasswordErr();
    }

    if (email) await clearLoginFailures(email, ctx.ip);
  }

  // A bot's account cannot be entered (issue #235); it reads as a wrong
  // password, so the refusal does not say the account is a bot.
  if (await isBot(user.userid)) throw emailPasswordErr();

  // Password and saved token alike (`refuseBanned`).
  if (user.banned) await refuseBanned(user);

  // The maintenance switch lets nobody but the owner in, with a password or a
  // saved token alike (`services/admin/maintenance.ts`).
  if (signInBlocked(user.userid)) throw maintenanceErr(maintenanceNotice(maintenanceState(), Date.now()));

  // A browser driven by a script cannot sign in to the live game; it is told
  // nothing but a generic error (`services/user/scriptFlag.ts`).
  await refuseScriptFlagSignIn(ctx, user.userid);

  // Generate and set the token
  const sessionLifeTime = process.env.SESSION_LIFETIME || "30d";
  let discordId: string | null | undefined = process.env.ENV === Env.PROD ? null : undefined;

  // Check if the user has verified their Discord account, when the server asks for it.
  // Only then does the Discord ID go into the token and its picture onto the account:
  // "Connect Discord" (`services/discordLink/`) promises neither.
  if (process.env.ENV === Env.PROD && requiresDiscordVerification()) {
    if (!user.discord_verified) throw discordVerifyErr();
    discordId = user.discord_id;

    if (discordId) fetchDiscordAvatar(user.userid, discordId);
  }

  const newToken = JWT.sign(
    {
      user: {
        email: user.email,
        discordId,
        sessionType,
      },
    } satisfies JwtClaims,
    process.env.SECRET_KEY!,
    {
      expiresIn: sessionLifeTime as SessionLifetime,
    }
  );

  await redis.set(sessionTokenKey(sessionType, user.email), newToken);
  // A known address gets past the account-wide sign-in pause; the game's token
  // sign-in on each start keeps the player's own fresh.
  await rememberAddress(user.email, ctx.ip);
  postgres.em.persist(user);
  await postgres.em.flush();

  const filteredUser = FilterFrontendKeys(user);
  const userAgent = ctx.get("user-agent") || "none";

  // Who signs in where and when, for the Suspicious play tab's shared-network check (`services/suspicious/recorder.ts`).
  notePlayLogin(user.userid, ctx.ip, userAgent === "none" ? undefined : userAgent);

  logger.info("User {username} logged in | ID: {userid} | IP: {ip}", {
    event: "login",
    username: filteredUser.username,
    userid: filteredUser.userid,
    email: maskEmail(user.email),
    ip: ctx.ip,
    userAgent,
  });

  ctx.status = Status.OK;
  ctx.body = {
    error: 0,
    userId: filteredUser.userid,
    ...filteredUser,
    version: 128,
    token: newToken,
    mapversion: 2,
    mailversion: 1,
    soundversion: 1,
    languageversion: 8,
    sendinvite: 1,
    app_id: "",
    tpid: "",
    currency_url: "",
    language: "en",
    settings: {},
    // The player's Style, which follows the account to every device (report 141, web `game/accountStyle.ts`).
    lookStyle: user.look_style ?? null,
    // TODO: add remaining keys that the client expects
  };
};
