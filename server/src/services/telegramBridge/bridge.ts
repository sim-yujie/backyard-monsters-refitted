import { GLOBAL_CHAT_CHANNEL } from "../../config/ChatConfig.js";
import { telegramBridgeSetup, type TelegramBridgeConfig, type TelegramBridgeSetup } from "../../config/TelegramBridgeConfig.js";
import { unwrapExcept } from "../../chat/chatExcept.js";
import { logger } from "../../utils/logger.js";
import { makeBotApi, maskToken, type BotApi, type BridgeFetch } from "./botApi.js";
import { bridgeSwitchOn } from "./bridgeSwitch.js";
import { ForwardedMessages, handleUpdate, type GmPostResult } from "./inbound.js";
import { realClock, TelegramOutbox, type Clock, type ForwardLine } from "./outbox.js";
import { runPoller, type OffsetStore } from "./poller.js";

/**
 * The global chat's Telegram bridge (owner, 12 Dec 2026, beta 12): every
 * line said in global chat goes to the owner's Telegram, and what the owner
 * writes back is posted in global chat as their GM account.
 *
 * - Game → Telegram: the bridge listens to the global room's own Redis
 *   channel, so it hears exactly what players see (a line the chat filter
 *   hid never comes; a cut line comes cut) from every chat server, and
 *   sends it through {@link TelegramOutbox} (at most one message a second).
 * - Telegram → game: Telegram's long poll (`poller.ts`), the owner's chat
 *   only (`inbound.ts`), posted through the chat server's own path.
 *
 * One server at a time runs it: the one holding the Redis lease
 * {@link LEASE_KEY} (renewed every {@link RENEW_MS}, lapsing after
 * {@link LEASE_MS} if that server dies). Telegram allows one long poll per
 * bot, and the owner wants each line once. A server without the lease tries
 * again every {@link RETRY_LEAD_MS}.
 *
 * Off unless configured (`config/TelegramBridgeConfig.ts`); the dashboard
 * switch (`bridgeSwitch.ts`) stops both ways while it is off. Telegram
 * being down never reaches the chat server: every failure is logged (the
 * first, then every tenth) and tried again later.
 */

export const LEASE_KEY = "telegram-bridge:lease";
export const LEASE_MS = 30_000;
export const RENEW_MS = 10_000;
export const RETRY_LEAD_MS = 15_000;
/** Lines the bridge itself posted: not sent back to the owner. */
const OWN_LINES_KEPT = 200;

export interface BridgeRedis extends OffsetStore {
  send(command: string, args: string[]): Promise<unknown>;
}

export interface BridgeSubscriber {
  subscribe(channel: string, listener: (message: string) => void): Promise<unknown>;
  close(): void;
}

export interface BridgeDeps {
  readonly redis: BridgeRedis;
  /** A new Redis connection for the global room's channel (subscriber mode needs its own). */
  readonly subscriber: () => Promise<BridgeSubscriber>;
  /** Posts a line in global chat as the GM account (`chat/chatGameTeamPost.ts`). */
  readonly postAsGm: (gmUserid: number, text: string) => Promise<GmPostResult>;
  readonly setup?: TelegramBridgeSetup;
  readonly fetch?: BridgeFetch;
  readonly api?: BotApi;
  readonly clock?: Clock;
  readonly enabled?: () => boolean;
}

export interface BridgeStatus {
  configured: boolean;
  /** Why it is off, when it is not configured. */
  off: string | null;
  /** This server runs the bridge (holds the lease). */
  running: boolean;
  lastPollOkAt: number | null;
  lastSentAt: number | null;
  lastError: { at: number; reason: string } | null;
  linesForwarded: number;
  repliesPosted: number;
}

const status: BridgeStatus = {
  configured: false,
  off: null,
  running: false,
  lastPollOkAt: null,
  lastSentAt: null,
  lastError: null,
  linesForwarded: 0,
  repliesPosted: 0,
};

/** This server's view of the bridge, for the dashboard. */
export const telegramBridgeStatus = (): Readonly<BridgeStatus> => ({ ...status });

/** Reads one published global chat payload as a line for the owner, or null for anything else. */
export const forwardLineOf = (payload: string): (ForwardLine & { id?: string }) | null => {
  let message: Record<string, unknown>;
  try {
    message = JSON.parse(unwrapExcept(payload).body);
  } catch {
    return null;
  }
  if (message?.type !== "message" || typeof message.body !== "string" || typeof message.userId !== "number") return null;
  if (!message.body.trim()) return null;
  return {
    userId: message.userId,
    displayName: typeof message.displayName === "string" ? message.displayName : String(message.userId),
    body: message.body,
    ...(message.gm === true && { gm: true }),
    ...(message.mod === true && { mod: true }),
    ...(typeof message.id === "string" && { id: message.id }),
  };
};

/**
 * Starts the bridge. Returns its stop (a release's shutdown), or null when
 * it is not configured.
 */
export const startTelegramBridge = (deps: BridgeDeps): (() => Promise<void>) | null => {
  const setup = deps.setup ?? telegramBridgeSetup();
  status.configured = setup.config !== null;
  status.off = setup.off;
  if (!setup.config) {
    logger.info(`Telegram chat bridge: off (${setup.off})`);
    return null;
  }
  const config: TelegramBridgeConfig = setup.config;
  const clock = deps.clock ?? realClock;
  const enabled = deps.enabled ?? bridgeSwitchOn;
  const api = deps.api ?? makeBotApi({ token: config.token, apiUrl: config.apiUrl, ...(deps.fetch && { fetch: deps.fetch }) });
  const me = crypto.randomUUID();

  const fail = (where: string) => (reason: string, failures: number) => {
    const masked = maskToken(reason, config.token);
    status.lastError = { at: clock.now(), reason: `${where}: ${masked}` };
    if (failures === 1 || failures % 10 === 0) logger.warn(`Telegram chat bridge: ${where} failed (${failures} in a row): ${masked}`);
  };

  const forwarded = new ForwardedMessages(config.gmUserid);
  const ownLines = new Set<string>();

  let outbox: TelegramOutbox | null = null;
  let subscriber: BridgeSubscriber | null = null;
  let poll: AbortController | null = null;
  let timer: unknown = null;
  let stopped = false;
  let leading = false;

  // A GM line heard while the bridge is posting one may be that very line, heard
  // before its id came back: it waits for the id, then goes on unless it is ours.
  let posting = 0;
  const heldGmLines: (ForwardLine & { id?: string })[] = [];
  const forward = (line: ForwardLine & { id?: string }) => {
    if (line.id && ownLines.has(line.id)) return;
    if (posting > 0 && line.userId === config.gmUserid) {
      heldGmLines.push(line);
      return;
    }
    outbox?.push(line);
  };

  const postAsGm = async (text: string): Promise<GmPostResult> => {
    posting += 1;
    let result: GmPostResult;
    try {
      result = await deps.postAsGm(config.gmUserid, text);
    } catch (err) {
      result = { posted: false, reason: `the chat server failed (${String(err).slice(0, 100)})` };
    } finally {
      posting -= 1;
    }
    if (result.posted) {
      status.repliesPosted += 1;
      if (result.id) {
        ownLines.add(result.id);
        if (ownLines.size > OWN_LINES_KEPT) ownLines.delete(ownLines.values().next().value!);
      }
    }
    if (posting === 0) for (const line of heldGmLines.splice(0)) forward(line);
    return result;
  };

  const lead = async () => {
    leading = true;
    status.running = true;
    logger.info("Telegram chat bridge: running on this server");
    outbox = new TelegramOutbox({
      api,
      chatId: config.chatId,
      clock,
      enabled,
      onSent: (messageId, lines) => {
        status.lastSentAt = clock.now();
        status.linesForwarded += lines.length;
        forwarded.remember(messageId, lines);
      },
      onFailure: fail("sending chat lines"),
    });
    try {
      subscriber = await deps.subscriber();
      await subscriber.subscribe(GLOBAL_CHAT_CHANNEL, (payload) => {
        const line = forwardLineOf(payload);
        if (line) forward(line);
      });
    } catch (err) {
      fail("listening to global chat")(String(err), 1);
    }
    poll = new AbortController();
    void runPoller({
      api,
      store: deps.redis,
      signal: poll.signal,
      handle: (update) =>
        handleUpdate(update, {
          chatId: config.chatId,
          postAsGm,
          enabled,
          now: () => clock.now(),
          speakerFor: (message) => forwarded.speakerFor(message),
          warn: (message) => logger.warn(message),
          reply: async (text, replyTo) => {
            const sent = await api.sendMessage(config.chatId, text, replyTo);
            if (!sent.ok) fail("answering the owner")(sent.reason, 1);
          },
          react: async (messageId) => {
            const sent = await api.react(config.chatId, messageId, "👍");
            if (!sent.ok) fail("marking a reply as posted")(sent.reason, 1);
          },
        }),
      onOk: () => {
        status.lastPollOkAt = clock.now();
      },
      onFailure: fail("reading the owner's messages"),
    }).catch((err) => fail("reading the owner's messages")(String(err), 1));
  };

  const stepDown = () => {
    if (!leading) return;
    leading = false;
    status.running = false;
    poll?.abort();
    poll = null;
    outbox?.stop();
    outbox = null;
    try {
      subscriber?.close();
    } catch {
      // Already closed.
    }
    subscriber = null;
  };

  const tick = async () => {
    timer = null;
    if (stopped) return;
    try {
      if (leading) {
        // Renew only our own lease; another server's means ours lapsed.
        const holder = await deps.redis.send("GET", [LEASE_KEY]);
        if (holder === me) {
          await deps.redis.send("PEXPIRE", [LEASE_KEY, String(LEASE_MS)]);
        } else {
          logger.warn("Telegram chat bridge: lease lost; stopping here");
          stepDown();
        }
      } else {
        const got = await deps.redis.send("SET", [LEASE_KEY, me, "NX", "PX", String(LEASE_MS)]);
        if (got !== null && got !== undefined && !stopped) await lead();
      }
    } catch (err) {
      fail("the Redis lease")(String(err), 1);
    }
    if (!stopped) timer = clock.setTimeout(() => void tick(), leading ? RENEW_MS : RETRY_LEAD_MS);
  };

  void tick();

  return async () => {
    stopped = true;
    if (timer !== null) clock.clearTimeout(timer);
    const wasLeading = leading;
    stepDown();
    if (wasLeading) {
      // Hand over at once (a release's new server), but only our own lease.
      const holder = await deps.redis.send("GET", [LEASE_KEY]).catch(() => null);
      if (holder === me) await deps.redis.send("DEL", [LEASE_KEY]).catch(() => null);
    }
  };
};
