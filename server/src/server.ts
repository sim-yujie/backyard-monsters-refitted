import { startDominionClock } from "./services/dominion/clock.js";
import { startDominionRefresh } from "./services/dominion/season.js";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";
import { startTitleRarity } from "./services/titles/rarity.js";
import { settleWinnersOnRefresh } from "./services/titles/winners/settleWinners.js";
import { startScheduleRefresh } from "./services/events/eventSchedule/scheduleCache.js";
import { freezeIfDue, syncCatalogue } from "./services/events/eventSchedule/scheduleSave.js";
import { startMaintenanceRefresh } from "./services/admin/maintenance.js";
import { startBotCheckSwitchRefresh } from "./services/user/botCheckSettings.js";
import { getCurrentDateTime } from "./utils/getCurrentDateTime.js";
import { ensureWelcomeLaunch } from "./services/events/mr2Welcome.js";
import { ensureRookieLaunch } from "./services/events/rookiePass.js";
import { recordServerStart } from "./services/admin/serverStarts.js";
import Koa, { type Next } from "koa";
import ormConfig from "./mikro-orm.config.js";
import router from "./app.routes.js";

import { RedisClient } from "bun";
import { MikroORM, RequestContext } from "@mikro-orm/core";
import { EntityManager, PostgreSqlDriver } from "@mikro-orm/postgresql";
import { LOG_BASE, LOG_DIR, logger } from "./utils/logger.js";
import { errorRequestScope } from "./utils/errorCapture.js";
import { ascii_node } from "./utils/ascii_art.js";
import { ErrorInterceptor } from "./middleware/clientSafeError.js";
import { onAppError } from "./middleware/appErrors.js";
import { bodyParsers } from "./middleware/bodyLimits.js";
import { jsonBodyCompat } from "./middleware/jsonBody.js";
import { realActionTracker } from "./middleware/realAction.js";
import { playTracker } from "./middleware/playTracker.js";
import { processLanguagesFile } from "./middleware/processLanguageFile.js";
import { logMissingAssets, requestLogging } from "./middleware/requestLogging.js";
import { corsCacheControl } from "./middleware/corsCacheControlSetup.js";
import { makeStaticFiles } from "./middleware/staticFiles.js";
import { Env } from "./enums/Env.js";
import { initAnticheat } from "./scripts/anticheat/anticheat.js";
import { initialize as initVersionManifest } from "./config/VersionManifestConfig.js";
import { startChatServer } from "./chat/chatServer.js";
import { pageBuildContext } from "./middleware/pageBuild.js";
import { closeConnectionsWhileStopping, keepCaddyConnections, stopGracefullyOnSigterm } from "./utils/gracefulShutdown.js";
import { dispose as disposeLogs } from "@logtape/logtape";
import { setYardWrites, YARD_WRITES_CHANNEL } from "./services/yard/live/yardWrites.js";
import { startLiveMap } from "./services/maproom/live/startLiveMap.js";
import { startSightNotices } from "./services/maproom/sight/sightNotices.js";
import { stopDeskNotices } from "./chat/deskGateway.js";
import { publishDiscordLinked, publishMailNudge } from "./chat/chatControl.js";
import { setMailNudge } from "./services/mail/mailNudge.js";
import { exitOnRedisReconnect } from "./utils/redisReconnectGuard.js";
import { economyConfig, economyModeWasUnrecognised } from "./config/EconomyConfig.js";
import { combatConfig, combatModeWasUnrecognised } from "./config/CombatConfig.js";
import { ownerSaveConfig, ownerSaveModeWasUnrecognised } from "./config/OwnerSaveConfig.js";
import { startAttackFinaliser } from "./services/base/finaliseAttack.js";
import { startReplayWorkerWatch } from "./services/base/combat/replayWorkerWatch.js";
import { warmReplayPool } from "./services/base/combat/replayRunner.js";
import { startInfernoPlayerFinaliser } from "./services/inferno/infernoPlayerFinalise.js";
import { startRetentionSweep } from "./services/privacy/retention.js";
import { startTutorialStuckCheck } from "./services/onboarding/tutorialStuck.js";
import { flushPlayCounters, startPlayRecorder } from "./services/suspicious/playStore.js";
import { startSuspiciousScan } from "./services/suspicious/scan.js";
import { playerWatchTracker } from "./middleware/playerWatch.js";
import { flushMouseCounts, startMouseCounts } from "./services/watch/mouseCounts.js";
import { pageSorter } from "./services/watch/noNote.js";
import { setWatchFeedDeps } from "./services/watch/watchFeed.js";
import { startWatchState } from "./services/watch/watchState.js";
import { startDeskLook } from "./services/desk/deskLook.js";
import { startAllianceProgress } from "./services/alliance/progressFeed.js";
import { setQuestFactsReader, sqlQuestFacts } from "./services/quests/facts.js";
import { startGiftList } from "./services/raids/christmasGiftList.js";
import { deskNotices } from "./services/desk/deskNotices.js";
import { startCaseAsker } from "./services/cases/asker.js";
import { CONTROL_CHANNEL as DISCORD_BOT_CONTROL, startDiscordBot } from "./services/discordBot/bot.js";
import { listenTo } from "./services/discordBot/control.js";
import { claudeApiKey } from "./config/ServiceAccountConfig.js";
import { claudeClient } from "./services/serviceAccount/claudeTriage.js";
import { sendTelegram } from "./services/alerts/telegram.js";
import { startRadio } from "./services/radio/run.js";
import { lastSeenKey } from "./services/user/online.js";
import { startAlertSweep } from "./services/alerts/alertSweep.js";
import { startTelegramBridge } from "./services/telegramBridge/bridge.js";
import { loadBridgeSwitch } from "./services/telegramBridge/bridgeSwitch.js";
import { postAsGameTeam } from "./chat/chatGameTeamPost.js";
import { startDailySummary } from "./services/alerts/dailySummary.js";
import { startAutoFund } from "./services/serverFund/autoFund.js";
import { trackResponseTimes } from "./services/health/responseTimes.js";
import { turnstileSecretKey } from "./services/auth/turnstile.js";
import { playTurnstileSecret } from "./services/user/playTurnstile.js";
import { requiresDiscordVerification } from "./config/AccountConfig.js";
import { clientIp } from "./middleware/clientIp.js";
import { trustedProxies } from "./config/ProxyConfig.js";
import { startupRefusals } from "./config/StartupSafety.js";
import { redisActivityRecorder, setActivityRecorder } from "./services/stats/activity.js";
import { frostmawDevClock } from "./config/FrostmawDevClock.js";
import { getDailySummary, startDailyStats } from "./services/stats/dailyStats.js";
import { yardClockConfig } from "./config/YardClockConfig.js";
import { startClockWatch } from "./services/yard/clockWatch.js";
import { flushServerErrors, startServerErrorFlush } from "./services/errors/errorStore.js";
import { cspReportBuffer, startCspReportFlush } from "./services/errors/cspReports.js";
import { cspReportRoute } from "./middleware/cspReport.js";
import { discordInteractionsRoute } from "./middleware/discordInteractions.js";

// `ctx.ip` comes from the clientIp middleware, which believes CF-Connecting-IP
// only from a trusted proxy (issue #214), so Koa's own proxy trust stays off.
export const app = new Koa();

export const PORT = process.env.PORT || 3001;
export const BASE_URL = process.env.BASE_URL;

export const postgres = {} as {
  orm: MikroORM<PostgreSqlDriver>;
  em: EntityManager<PostgreSqlDriver>;
};

export const redis = new RedisClient(process.env.REDIS_URL);

exitOnRedisReconnect(redis, "Redis", () => logger.info(`Connected to Redis server`));

redis.onclose = (err) => logger.error(`Redis disconnected: ${err.message}`);

// Initialize MikroORM, Redis, and start the Koa server
(async () => {
  // Refuses development settings on a production server (issue #319).
  const refusals = startupRefusals(process.env);
  if (refusals.length) {
    for (const refusal of refusals) logger.fatal(`Refusing to start: ${refusal}`);
    process.exit(1);
  }
  // Frostmaw's fast clock (`config/FrostmawDevClock.ts`): said in the log at once, ignored loudly in production.
  frostmawDevClock();

  postgres.orm = await MikroORM.init<PostgreSqlDriver>(ormConfig);
  postgres.em = postgres.orm.em;

  if (process.env.ENV !== Env.PROD) {
    try {
      await postgres.orm.migrator.up();
      logger.info("Database migrations applied");
    } catch (err) {
      logger.error(`Database migration failure: ${err}`);
    }
  }

  await redis.connect();

  // Map Room 2 alliance sight (server lag fix, 15 Dec 2026): the database's
  // notices of every write to what an alliance's sight is built from, heard on
  // a connection of its own (`services/maproom/sight/sightNotices.ts`).
  // `SIGHT_NOTICES=off` turns it off (the explicit marks still apply).
  const sightNotices =
    process.env.SIGHT_NOTICES === "off"
      ? undefined
      : startSightNotices({
          host: ormConfig.host,
          port: ormConfig.port,
          user: ormConfig.user,
          password: typeof ormConfig.password === "string" ? ormConfig.password : undefined,
          database: ormConfig.dbName,
        });

  // The maintenance switch (`services/admin/maintenance.ts`), read before the
  // first request or chat connection so a restart during maintenance never
  // lets anyone in; then every few seconds.
  await startMaintenanceRefresh(() => postgres.em.fork());
  // The bot checks' dashboard switches (`services/user/botCheckSettings.ts`).
  await startBotCheckSwitchRefresh(() => postgres.em.fork());
  // Monster Dominion's dashboard season (`services/dominion/season.ts`).
  await startDominionRefresh(() => postgres.em.fork());

  const chatServer = startChatServer();
  // The live map (beta 9): zone versions bumped by every write a map cell shows, published once a
  // second (`services/maproom/live/liveZones.ts`), and the online flag's check every 15 s.
  startLiveMap();
  // Visits under way hear what is written to the yard they show (`services/yard/live/yardWrites.ts`).
  if (yardClockConfig.push) setYardWrites((message) => redis.publish(YARD_WRITES_CHANNEL, message));

  // While a release stops this server, every answer closes its connection (B10-24, `gracefulShutdown.ts`).
  app.use(closeConnectionsWhileStopping);
  app.use(clientIp());
  // A server error logged during a request keeps who sent it (`utils/errorCapture.ts`).
  app.use((ctx, next) => errorRequestScope(ctx, next));
  app.use(corsCacheControl);
  // The game page's safety-rule reports (patch 11.7): read here, 16 KB at most, before the body parser.
  app.use(cspReportRoute());
  // Codes entered in our Discord server: Discord signs the body as sent, so this reads it itself too.
  app.use(discordInteractionsRoute({ em: () => postgres.em.fork(), redis: { send: (command, args) => redis.send(command, args) }, tell: publishDiscordLinked }));
  // 2 MB, and 8 MB only on the routes that carry pictures (`bodyLimits.ts`).
  app.use(bodyParsers());

  // Flattens a native JSON body to the flat, string-field shape every schema
  // and service downstream expects. A form body never reaches it (issue #28).
  app.use(jsonBodyCompat);

  app.use((_, next: Next) => RequestContext.create(postgres.orm.em, next));

  // Logs
  app.use(logMissingAssets);
  // The page's build id (`pb`) into the log context, before the request logger writes its record (beta 10).
  app.use(pageBuildContext);
  if (process.env.ENV !== Env.LOCAL) app.use(requestLogging);

  // Serve static files
  app.use(processLanguagesFile);

  // The game's art in public/ and the web page's own pictures (`middleware/staticFiles.ts`).
  app.use(makeStaticFiles());

  process.on("unhandledRejection", (reason, promise) => {
    logger.error(`Unhandled Rejection at: ${promise} reason: ${reason}`);
  });

  // How fast requests are answered, for the owner's dashboard (`services/health/`).
  app.use(trackResponseTimes);
  // The Suspicious play tab's counters (`services/suspicious/recorder.ts`): every request and real action, in memory.
  app.use(playTracker());
  // Player watch's feed and the mouse signal's counts (`middleware/playerWatch.ts`): one Map lookup when nobody is watched.
  app.use(playerWatchTracker());

  app.use(ErrorInterceptor);
  // What Koa sees outside the routes, a client that closed mid-download above all (#274).
  app.on("error", onAppError);

  // A player's real game actions, which keep them online (#271, `services/user/realActions.ts`).
  app.use(realActionTracker());

  // Routes
  app.use(router.routes());
  app.use(router.allowedMethods());

  await initVersionManifest();
  await initAnticheat();

  // The stored events schedule (every event's dates and numbers, the weekend
  // boosts, Monster Madness and the wave events), read now and every minute
  // and seeded on the first start (`services/events/eventSchedule/scheduleCache.ts`);
  // the owner's Events page changes it.
  // On start it also adds events newly built in code; every refresh copies
  // runs that have started for good ("copied at start", `scheduleSave.ts`).
  // Then the winner titles of any run that is over are settled, once
  // (`services/titles/winners/settleWinners.ts`).
  startScheduleRefresh(() => postgres.em.fork(), {
    onStart: syncCatalogue,
    afterLoad: async (em, now) => {
      await freezeIfDue(em, now);
      await settleWinnersOnRefresh(em as SqlEntityManager, now);
    },
  });

  // "New to Map Room 2": players already on Map Room 2 get their 10 days from
  // the first start of a server with this feature (`services/events/mr2Welcome.ts`).
  void ensureWelcomeLaunch(postgres.em.fork(), getCurrentDateTime());
  void ensureRookieLaunch(postgres.em.fork(), getCurrentDateTime());

  // The Christmas present (beta 13): its players saved once, on the first start
  // with this release, then only read (`services/raids/christmasGiftList.ts`).
  const stopGiftList = startGiftList(() => postgres.em.fork(), getCurrentDateTime);

  // This start, for the Flagged list: entries in the 3 hours after a start
  // (a release or any restart) come from pages opened before it and are
  // marked "after an update" (`services/admin/serverStarts.ts`).
  void recordServerStart(postgres.em.fork());

  // Battle replay workers that keep failing to load (Bun 1.4.2's transpiler,
  // 22 Nov 2026) alert the owner and restart the server
  // (`services/base/combat/replayWorkerWatch.ts`).
  startReplayWorkerWatch();
  // The warm battle workers (patch 9.1, `replayPool.ts`): started now, so the
  // first battle does not pay for loading the engine.
  warmReplayPool();

  // Finishes attacks whose window closed without a save (issue #138).
  // `ATTACK_FINALISER_SWEEP=off` leaves the sweep to another server sharing
  // the same database, such as a second development server.
  // The background sweeps' stops, run first when a release stops the server
  // (`gracefulShutdown.ts`), so none starts new database work meanwhile.
  const sweeps: (readonly [string, () => unknown])[] = [["Christmas present list", stopGiftList]];
  sweeps.push(["Monster Dominion", startDominionClock(() => postgres.em.fork(),
    error => logger.error(`Monster Dominion clock failed: ${error}`))]);
  if (process.env.ATTACK_FINALISER_SWEEP !== "off") {
    sweeps.push(["attack finaliser", startAttackFinaliser()]);
    // Inferno player attacks left without a save (`infernoPlayerFinalise.ts`).
    sweeps.push(["Inferno attack finaliser", startInfernoPlayerFinaliser()]);
  }

  // The yard clock compared with today's building timers, counts only (`services/yard/clockWatch.ts`).
  const stopClockWatch = yardClockConfig.compare ? startClockWatch({ log: logger }) : undefined;

  // Deletes mail, battle records and chat reports past their retention limits,
  // once a UTC day (`config/RetentionConfig.ts`, the Privacy Policy). Two
  // servers sharing a database run it once between them; `RETENTION_SWEEP=off`
  // turns it off on this one.
  if (process.env.RETENTION_SWEEP !== "off") sweeps.push(["retention sweep", startRetentionSweep(postgres.em)]);

  // The tutorial's stuck-step alarm (owner, 14 Dec 2026: the tutorial comes
  // first): four times a day, new players stuck at one step of Bob's guided
  // start raise a "Tutorial: stuck at <step>" row among the dashboard's errors
  // and a Telegram message (`services/onboarding/tutorialStuck.ts`). Two
  // servers sharing a database run it once between them. Off on a local
  // server (its test players would sound it) unless TUTORIAL_STUCK_CHECK=on;
  // TUTORIAL_STUCK_CHECK=off turns it off anywhere.
  const stuckCheck = process.env.TUTORIAL_STUCK_CHECK;
  if (stuckCheck === "on" || (stuckCheck !== "off" && process.env.ENV !== Env.LOCAL)) {
    sweeps.push(["tutorial stuck check", startTutorialStuckCheck(postgres.em)]);
  }

  // The dashboard's Suspicious play tab (`services/suspicious/`): the counters,
  // added to the database every minute, and the daily scan just after 00:00
  // UTC, which two servers sharing a database run once between them.
  // `SUSPICIOUS_PLAY=off` turns both off on this server; `SUSPICIOUS_SCAN=off`
  // only the daily scan.
  if (process.env.SUSPICIOUS_PLAY !== "off") {
    sweeps.push(["suspicious play counters", startPlayRecorder(() => postgres.em.fork(), process.env.SECRET_KEY ?? "")]);
    // The mouse signal's counts (owner 12 Dec 2026, record-only), written every minute as the counters are.
    sweeps.push(["mouse counts", startMouseCounts(() => postgres.em.fork())]);
    // When the first note-sending page was seen, so an old tab is told from a script at once (`watch/noNote.ts`).
    void pageSorter.load();
    if (process.env.SUSPICIOUS_SCAN !== "off") {
      const flush = async () => {
        await flushPlayCounters();
        await flushMouseCounts();
      };
      sweeps.push(["suspicious play scan", startSuspiciousScan({ em: () => postgres.em.fork(), flush })]);
    }
  }

  // Alliance weekly goals fed by quest events, and the daily territory tally
  // (`services/alliance/progressFeed.ts`); `ALLIANCE_PROGRESS=off` turns it off.
  if (process.env.ALLIANCE_PROGRESS !== "off") sweeps.push(["alliance progress", startAllianceProgress(postgres.em)]);

  // Title rarity for the player cards (beta 12, `services/titles/rarity.ts`):
  // every title's holders counted at start and once a day, kept in memory.
  sweeps.push(["title rarity", startTitleRarity(() => postgres.em.fork())]);

  // The daily quests offer only what can be done today: whether a friend can
  // take a gift and whether a player's yard is in reach are read from the
  // database before each day's pick and on the free swap (`services/quests/facts.ts`).
  setQuestFactsReader(sqlQuestFacts);

  // Player watch (owner 12 Dec 2026, `services/watch/`): which players are
  // watched and the mouse check's switch, kept in memory and read again when
  // the dashboard changes them (Redis `player-watch:control`); watched
  // players' feed lines are stored and pushed to the dashboards' sockets.
  setWatchFeedDeps({
    em: () => postgres.em.fork(),
    publish: (channel, message) => redis.publish(channel, message),
    secret: process.env.SECRET_KEY ?? "",
  });
  sweeps.push(["player watch", startWatchState(() => postgres.em.fork(), process.env.REDIS_URL)]);
  // Which player's page is open on the new dashboard (`services/desk/deskLook.ts`).
  sweeps.push(["dashboard look", startDeskLook(process.env.REDIS_URL, (channel, message) => redis.publish(channel, message))]);

  // The owner's dashboard (`docs/design/admin-dashboard-api.md`): who played
  // and what they did each UTC day, kept in Redis for 8 days; the server's
  // own errors, saved every half minute; and the daily stats table, filled
  // at boot and checked hourly. `DASHBOARD_STATS=off` leaves the table to
  // another server sharing the database.
  setActivityRecorder(redisActivityRecorder(redis), (err) => logger.warn(`Dashboard activity not recorded: ${err}`));
  // New mail tells the player's game over the chat gateway (`services/mail/mailNudge.ts`).
  setMailNudge(publishMailNudge);
  sweeps.push(["server error flush", startServerErrorFlush(postgres.em)]);
  sweeps.push(["CSP report flush", startCspReportFlush(postgres.em)]);
  if (process.env.DASHBOARD_STATS !== "off") {
    const stopStats = startDailyStats({
      em: postgres.em,
      redis,
      logDir: process.env.ENV === Env.LOCAL ? null : LOG_DIR,
      logBase: LOG_BASE,
    });
    sweeps.push(["daily stats", stopStats]);
  }

  // Telegram alerts to the owner (docs/alerts.md): full disk, missed backup,
  // error jumps, the database or Redis gone. Off unless TELEGRAM_BOT_TOKEN and
  // TELEGRAM_CHAT_ID are set.
  const stopAlerts = startAlertSweep({ redis, sql: (query) => postgres.em.fork().execute(query) });
  if (stopAlerts) sweeps.push(["alert sweep", stopAlerts]);
  const claude = () => {
    const key = claudeApiKey();
    return key ? claudeClient(key) : null;
  };
  // Claude's suggestions for bug reports from the game (docs/design/new-dashboard.md):
  // nothing is asked without ANTHROPIC_API_KEY or while the owner's dashboard switch is off.
  sweeps.push([
    "case helper",
    startCaseAsker({
      em: () => postgres.em.fork(),
      claude,
      listen: (heard) => {
        const notices = deskNotices({ notice: heard, listening: () => heard(null), lost: () => undefined }, "Case notices");
        return () => notices.stop();
      },
    }),
  ]);
  // The Discord bot (docs/design/discord-bot.md): nothing runs without its settings or while its switch is off.
  const stopDiscordBot = startDiscordBot({
    em: () => postgres.em.fork(),
    redis: { send: (command, args) => redis.send(command, args) },
    claude,
    telegram: (text) => sendTelegram(text),
    onControl: (listener) => listenTo(process.env.REDIS_URL, DISCORD_BOT_CONTROL, listener),
  });
  if (stopDiscordBot) sweeps.push(["Discord bot", stopDiscordBot]);
  // The Radio Tower's alerts on Discord (docs/design/radio-tower.md). Without RADIO_TOWER=on and Connect Discord it only throws away what still waited.
  const radio = startRadio({
    em: () => postgres.em.fork(),
    lastSeen: async (userids) => (await redis.mget(...userids.map(lastSeenKey))).map((at) => (at === null ? null : Number(at) || null)),
  });
  // Global chat <-> the owner's Telegram (owner 12 Dec 2026, beta 12; `services/telegramBridge/`).
  // Off unless TELEGRAM_CHAT_BRIDGE_TOKEN and TELEGRAM_CHAT_BRIDGE_CHAT_ID are set.
  await loadBridgeSwitch(postgres.em.fork());
  const stopBridge = startTelegramBridge({
    redis,
    subscriber: async () => {
      const sub = new RedisClient(process.env.REDIS_URL);
      await sub.connect();
      return sub;
    },
    postAsGm: (userid, text) => postAsGameTeam(userid, text),
  });
  if (stopBridge) sweeps.push(["Telegram chat bridge", stopBridge]);
  // And yesterday's numbers every morning, just after 00:00 UTC (08:00 SGT).
  const stopSummary = startDailySummary({
    redis,
    summary: (day) =>
      getDailySummary(day, {
        em: postgres.em.fork(),
        redis,
        logDir: process.env.ENV === Env.LOCAL ? null : LOG_DIR,
        logBase: LOG_BASE,
      }),
  });
  if (stopSummary) sweeps.push(["daily summary", stopSummary]);

  // This month's donations for the server fund, read from Patreon and Stripe
  // about once an hour (`services/serverFund/autoFund.ts`). Does nothing
  // without the SERVER_FUND_* keys.
  sweeps.push(["server fund", startAutoFund({ em: () => postgres.em.fork(), redis })]);

  // The Map Room 1 bot sweep (grow, repair, revenge) was removed in beta 9:
  // bots are decommissioned (owner, 12 + 13 Nov 2026). Their accounts stay,
  // and isBot still keeps them out (services/bots/isBot.ts).

  // Say which economy audit mode is live, once, at boot: `log` and `reject`
  // behave very differently for a player and the variable is read only here
  // (docs/design/economy-save-validation.md §3.2).
  if (economyModeWasUnrecognised) {
    logger.warn(
      "ECONOMY_SAVE_VALIDATION is set to {requested}, which is not a mode - falling back to {mode}",
      { requested: process.env.ECONOMY_SAVE_VALIDATION, mode: economyConfig.mode }
    );
  }

  logger.info(`Economy save validation: ${economyConfig.mode}`);

  if (combatModeWasUnrecognised) {
    logger.warn(
      "COMBAT_SAVE_VALIDATION is set to {requested}, which is not a mode - falling back to {mode}",
      { requested: process.env.COMBAT_SAVE_VALIDATION, mode: combatConfig.mode }
    );
  }

  logger.info(`Combat save validation: ${combatConfig.mode}`);

  if (ownerSaveModeWasUnrecognised) {
    logger.warn(
      "OWNER_SAVE_MODE is set to {requested}, which is not a mode - falling back to {mode}",
      { requested: process.env.OWNER_SAVE_MODE, mode: ownerSaveConfig.mode }
    );
  }

  logger.info(`Owner main-yard saves: ${ownerSaveConfig.mode}`);

  // The sign-up gates (issue #213), said once so a server missing its keys is obvious.
  if (turnstileSecretKey()) {
    logger.info("Sign-up bot check (Turnstile): on");
  } else {
    logger.warn(
      "Sign-up bot check (Turnstile): OFF - TURNSTILE_SECRET_KEY is not set, so sign-ups are not checked for bots"
    );
  }
  // The in-game invisible Turnstile check (record only): without its secret every report counts as "not configured".
  logger.info(
    `In-game Turnstile check (record only): ${playTurnstileSecret() ? "configured" : "not configured (TURNSTILE_INVISIBLE_SECRET_KEY is not set)"}`
  );

  logger.info(
    `Discord verification: ${
      requiresDiscordVerification()
        ? `required${process.env.ENV === Env.PROD ? "" : " (production only; not enforced here)"}`
        : "not required"
    }`
  );

  // Who may name a player's IP (issue #214). A server behind another proxy that
  // is not listed sees every player as that proxy's address.
  if (trustedProxies.rejected.length) {
    logger.warn("TRUSTED_PROXIES entries ignored, not an address or range: {rejected}", {
      rejected: trustedProxies.rejected.join(", "),
    });
  }

  logger.info(
    `Client IP: ${
      trustedProxies.entries.length
        ? `CF-Connecting-IP from ${trustedProxies.entries.join(", ")}, otherwise the connecting address`
        : "the connecting address (no trusted proxies)"
    }`
  );

  const httpServer = app.listen(PORT, () => {
    console.log(`
${ascii_node}
Server running on: ${BASE_URL}:${PORT}
    `);
  });
  // Caddy, not this server, closes an idle connection between them (B10-24, `gracefulShutdown.ts`).
  keepCaddyConnections(httpServer);

  // A release's restart lets open requests finish instead of cutting them off
  // (beta 10, `utils/gracefulShutdown.ts`); Caddy holds new ones meanwhile.
  stopGracefullyOnSigterm({
    http: httpServer,
    // The Radio Tower first: a message must not leave while the others stop.
    stoppers: [["Radio Tower", radio.stop], ["chat sockets", () => chatServer.stop(true)], ...sweeps],
    closers: [
      // Players still played until the last request ended.
      ["Radio Tower", radio.close],
      ["server error buffer", () => flushServerErrors(postgres.em.fork())],
      ["yard clock comparison", () => stopClockWatch?.()],
      ["CSP report buffer", () => cspReportBuffer.flush(postgres.em.fork())],
      ["sight notices", () => sightNotices?.stop()],
      ["dashboard notices", () => stopDeskNotices()],
      ["database", () => postgres.orm.close()],
      ["Redis", () => redis.close()],
      ["log files", () => disposeLogs()],
    ],
  });
})().catch((e) => {
  logger.error(`Startup failed: ${e}`);
  process.exit(1);
});
