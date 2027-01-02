import { logger } from "../utils/logger.js";
import { type ChatControlMessage } from "./chatControl.js";
import {
  ClientMessageType,
  ErrorCode,
  send,
  ServerMessageType,
  type ClientMessage,
} from "./chatProtocol.js";
import { authenticate } from "./chatIdentity.js";
import { armLoginDeadline, clearLoginDeadline, closeIfTooLargeBeforeLogin } from "./chatLimits.js";
import { addIgnore, removeIgnore, sendIgnoreList } from "./chatIgnoreList.js";
import {
  authorizeJoin,
  evict,
  getChannelHistory,
  joinChannel,
  leaveAllChannels,
  leaveChannel,
  postMessage,
} from "./chatRooms.js";
import { changePin, pinOnJoin, tellPinRights } from "./chatPins.js";
import { applyModeration } from "./chatModeration.js";
import { initMaintenanceWatch } from "./chatMaintenance.js";
import { applyDiscordLinked, applyMailNudge } from "./chatMail.js";
import { handlePresence } from "./chatPresence.js";
import { MODERATORS_REFRESH_MS, refreshChatModerators } from "./chatModerators.js";
import { refreshWatchWords, WATCH_WORDS_REFRESH_MS } from "./chatWatchWords.js";
import { clients, type SocketData } from "./chatState.js";
import { initTransport, subscribeControl, subscribeLive } from "./chatTransport.js";
import { closeLive, fanOutOwn, fanOutSight, fanOutZones, initLiveGateway, routeLive } from "./liveGateway.js";
import { liveGatewayDeps } from "./liveGatewayDeps.js";
import { closeYard, initYardGateway, routeYard, yardsWritten } from "./yardGateway.js";
import { readVisitedYard } from "../services/yard/live/readVisitedYard.js";
import { redeemYardTicket } from "../services/yard/live/yardTicket.js";
import { YARD_WRITES_CHANNEL } from "../services/yard/live/yardWrites.js";
import { closeDesk, fanOutLooked, initDeskGateway, routeDesk } from "./deskGateway.js";
import { deskGatewayDeps } from "./deskGatewayDeps.js";
import { LOOKED_CHANNEL } from "../services/desk/deskLook.js";
import { closeWatch, fanOutWatch, initWatchGateway, routeWatch } from "./watchGateway.js";
import { redeemWatchTicket } from "../services/watch/watchTicket.js";
import { WATCH_FEED_CHANNEL } from "../services/watch/watchState.js";
import { postgres, redis } from "../server.js";
import { loadBridgeSwitch } from "../services/telegramBridge/bridgeSwitch.js";
import { LIVE_OWN_CHANNEL, LIVE_SIGHT_CHANNEL, LIVE_ZONES_CHANNEL } from "../services/maproom/live/liveZones.js";
import { ChatControlType } from "../enums/Chat.js";

type ServerWebSocket<T> = import("bun").ServerWebSocket<T>;

/**
 * Brings the gateway up: opens the Redis subscriber and, once it connects,
 * subscribes to the control channel. Must be called once before any WebSocket
 * connections are accepted.
 */
export const initGateway = () => {
  void refreshChatModerators();
  setInterval(() => void refreshChatModerators(), MODERATORS_REFRESH_MS).unref?.();
  void refreshWatchWords();
  setInterval(() => void refreshWatchWords(), WATCH_WORDS_REFRESH_MS).unref?.();
  // The live map's socket side (beta 9): its own sign-in and frames on this same port.
  initLiveGateway(liveGatewayDeps());
  // Player watch's push to the dashboard (owner 12 Dec 2026): its own sign-in and frames on this same port.
  initWatchGateway({
    redeem: (ticket) => redeemWatchTicket((command, args) => redis.send(command, args), ticket),
    warn: (message) => logger.warn(message),
  });
  // A visit's live yard (`docs/design/yard-clock.md` §9): likewise.
  initYardGateway({ redeem: redeemYardTicket, read: readVisitedYard, warn: (message) => logger.warn(message) });
  // The new dashboard's live line (29 Dec 2026), likewise.
  initDeskGateway(deskGatewayDeps());
  initTransport(() => {
    subscribeControl(handleControlMessage);
    subscribeLive(LIVE_ZONES_CHANNEL, fanOutZones);
    subscribeLive(LIVE_SIGHT_CHANNEL, (payload) => void fanOutSight(payload));
    subscribeLive(LIVE_OWN_CHANNEL, fanOutOwn);
    subscribeLive(WATCH_FEED_CHANNEL, fanOutWatch);
    subscribeLive(YARD_WRITES_CHANNEL, yardsWritten);
    subscribeLive(LOOKED_CHANNEL, fanOutLooked);
  });
  initMaintenanceWatch();
};

/**
 * Handles a control message published by the API side.
 * Membership changes are written there, so this is how the gateway learns that a
 * player it is holding in an alliance channel (or a country room, after a
 * country change) no longer belongs in it.
 *
 * @param {string} payload - The serialised {@link ChatControlMessage}.
 */
const handleControlMessage = (payload: string) => {
  let message: ChatControlMessage;

  try {
    message = JSON.parse(payload);
  } catch {
    logger.error(`Chat control message was not valid JSON: ${payload}`);
    return;
  }

  if (applyModeration(message)) return;
  if (applyMailNudge(message)) return;
  if (applyDiscordLinked(message)) return;

  if (message.type === ChatControlType.Moderators) {
    void refreshChatModerators();
    return;
  }

  if (message.type === ChatControlType.WatchWords) {
    void refreshWatchWords();
    return;
  }

  if (message.type === ChatControlType.TelegramBridge) {
    void loadBridgeSwitch(postgres.em.fork());
    return;
  }

  if (message.type === ChatControlType.AllianceRank) {
    tellPinRights(message.userId).catch((err) => logger.error(`Chat: pin rights of user ${message.userId} not told: ${err}`));
    return;
  }

  if (message.type !== ChatControlType.AllianceEvict && message.type !== ChatControlType.CountryEvict) return;

  const client = clients.get(message.userId);

  if (!client) return;

  evict(client, message);
};

/**
 * Called when a new WebSocket connection is opened.
 * Initialises the socket's data to an unauthenticated state and gives it a
 * few seconds to log in.
 *
 * @param {ServerWebSocket<SocketData>} ws - The newly opened WebSocket connection.
 */
export const handleOpen = (ws: ServerWebSocket<SocketData>) => {
  ws.data = { userId: null, displayName: "", lastMsgAt: 0, loginDeadline: null };
  armLoginDeadline(ws);
};

/**
 * Parses the incoming JSON, routes to the appropriate handler based on
 * {@link ClientMessageType}, and enforces authentication for all message types
 * except `auth`.
 *
 * @param {ServerWebSocket<SocketData>} ws - The WebSocket connection that sent the message.
 * @param {string | Buffer} data - The raw message data received from the client.
 */
const dispatch = async (ws: ServerWebSocket<SocketData>, data: string | Buffer) => {
  let message: ClientMessage;

  try {
    message = JSON.parse(data.toString());
  } catch {
    send(ws, { type: ServerMessageType.Error, code: ErrorCode.InvalidJson });
    return;
  }

  if (message.type === ClientMessageType.Auth) {
    await authenticate(ws, message);
    if (ws.data.userId !== null) clearLoginDeadline(ws);
    return;
  }

  if (ws.data.userId === null) {
    send(ws, { type: ServerMessageType.Error, code: ErrorCode.NotAuthenticated });
    return;
  }

  const client = clients.get(ws.data.userId);

  if (!client) {
    send(ws, { type: ServerMessageType.Error, code: ErrorCode.NotAuthenticated });
    return;
  }

  switch (message.type) {
    case ClientMessageType.Join: {
      const resolved = await authorizeJoin(client.userId, message.channel);

      if (!resolved) {
        send(ws, { type: ServerMessageType.Error, code: ErrorCode.InvalidChannel, channel: message.channel });
        return;
      }

      joinChannel(client, resolved.key, resolved.info);

      const history = await getChannelHistory(resolved.key, resolved.info, client.userId);

      const pin = await pinOnJoin(resolved.info, client.userId);

      send(ws, { type: ServerMessageType.Joined, channel: resolved.key, history, ...pin });
      return;
    }

    case ClientMessageType.Leave:
      leaveChannel(client, message.channel);
      return;

    case ClientMessageType.Say:
      await postMessage(client, message.channel, message.message);
      return;

    case ClientMessageType.Pin:
    case ClientMessageType.Unpin:
      await changePin(client, message);
      return;

    case ClientMessageType.GetIgnore:
      await sendIgnoreList(client);
      return;

    case ClientMessageType.Ignore:
      await addIgnore(client, message.targetId);
      return;

    case ClientMessageType.Unignore:
      await removeIgnore(client, message.targetId);
      return;

    case ClientMessageType.Presence:
      await handlePresence(ws, client, message);
      return;

    case ClientMessageType.UpdateName:
    case ClientMessageType.Ping:
      return;
  }
};

/**
 * Called when a message is received from a WebSocket client.
 *
 * Bun does not await this handler, so anything that escapes it becomes an unhandled
 * rejection and takes the whole process down with every connection on it. This is the
 * boundary that keeps one player's failed query from disconnecting everyone.
 *
 * @param {ServerWebSocket<SocketData>} ws - The WebSocket connection that sent the message.
 * @param {string | Buffer} data - The raw message data received from the client.
 */
export const handleMessage = async (ws: ServerWebSocket<SocketData>, data: string | Buffer) => {
  try {
    if (await routeDesk(ws, data)) return;
  } catch (err) {
    logger.error(`Dashboard frame failed: ${err}`);
    return;
  }

  try {
    // Player watch's frames (`watchGateway.ts`), as the live map's below.
    if (await routeWatch(ws, data)) return;
  } catch (err) {
    logger.error(`Watch frame failed: ${err}`);
    return;
  }

  try {
    if (await routeYard(ws, data)) return;
  } catch (err) {
    logger.error(`Live yard frame failed: ${err}`);
    return;
  }

  try {
    // The live map's frames (`liveGateway.ts`), before chat's sign-in gate: its socket never signs in to chat.
    if (await routeLive(ws, data)) return;
  } catch (err) {
    logger.error(`Live map frame failed for user ${ws.data.live?.userId}: ${err}`);
    return;
  }

  if (closeIfTooLargeBeforeLogin(ws, data)) return;

  try {
    await dispatch(ws, data);
  } catch (err) {
    logger.error(`Chat message handling failed for user ${ws.data.userId}: ${err}`);

    send(ws, { type: ServerMessageType.Error, code: ErrorCode.ServerError });
  }
};

/**
 * Called when a WebSocket connection is closed.
 * Removes the client from every channel and from the active clients map.
 *
 * @param {ServerWebSocket<SocketData>} ws - The WebSocket connection that was closed.
 */
export const handleClose = (ws: ServerWebSocket<SocketData>): void => {
  clearLoginDeadline(ws);
  if (closeLive(ws)) return;
  if (closeWatch(ws)) return;
  if (closeYard(ws)) return;
  if (closeDesk(ws)) return;

  const userId = ws.data.userId;
  if (userId === null) return;

  const client = clients.get(userId);
  if (!client || client.ws !== ws) return;

  leaveAllChannels(client);
  clients.delete(userId);
};
