import { postgres } from "../server.js";
import { ChannelType } from "../enums/Chat.js";
import {
  dropPinsBy,
  mayPin,
  pinAllianceMessage,
  readAlliancePin,
  unpinAllianceMessage,
  type PinState,
} from "../services/alliance/alliancePin.js";
import { logger } from "../utils/logger.js";
import { allianceChannelKey } from "./chatChannels.js";
import { takePinChange } from "./chatLimits.js";
import { ClientMessageType, ErrorCode, send, ServerMessageType, type ServerMessage } from "./chatProtocol.js";
import { clients, type ChannelInfo, type ChatClient } from "./chatState.js";
import { publishToChannel } from "./chatTransport.js";

/**
 * The pinned message of an alliance's chat, on the chat connection (beta 14):
 * sent with the room as a player joins it, and to everyone in it as it changes.
 * Who may pin and what is pinned is the database's word
 * (`services/alliance/alliancePin.ts`); a client only asks.
 */

const publishPin = (allianceId: number, state: PinState) => {
  const channel = allianceChannelKey(allianceId);
  const message: ServerMessage = { type: ServerMessageType.Pinned, channel, ...state };
  publishToChannel(channel, JSON.stringify(message));
};

/** What a join of the Alliance room adds; nothing for the other rooms. A failed read opens the room without its pin. */
export const pinOnJoin = async (info: ChannelInfo, userid: number): Promise<{ pinned?: PinState; mayPin?: boolean }> => {
  if (info.type !== ChannelType.Alliance) return {};
  try {
    const em = postgres.orm.em.fork();
    return { pinned: await readAlliancePin(em, info.allianceId), mayPin: await mayPin(em, info.allianceId, userid) };
  } catch (err) {
    logger.warn(`Chat: the pin of alliance ${info.allianceId} was not read: ${err}`);
    return {};
  }
};

/** A line id as a client names it: a stored alliance message's number. */
const messageId = (raw: unknown): number | null => {
  if (typeof raw !== "string" || !/^[1-9][0-9]{0,15}$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
};

/** A client's pin or unpin. */
export const changePin = async (
  client: ChatClient,
  message: { type: ClientMessageType.Pin | ClientMessageType.Unpin; channel: string; id: string }
): Promise<void> => {
  const info = client.channels.get(message.channel);
  const refuse = (reason: Extract<ServerMessage, { code: ErrorCode.PinRefused }>["reason"]) =>
    send(client.ws, { type: ServerMessageType.Error, code: ErrorCode.PinRefused, reason });

  if (info?.type !== ChannelType.Alliance) {
    send(client.ws, { type: ServerMessageType.Error, code: ErrorCode.NotInChannel });
    return;
  }

  const now = Date.now();
  const pinning = message.type === ClientMessageType.Pin;
  const id = messageId(message.id);

  if (id === null) return refuse("gone");
  // Paused by the game team: nothing new goes up, but a pin may still come off.
  if (pinning && (client.mutedUntil ?? 0) > now) return refuse("muted");
  if (!takePinChange(client.userId, now)) return refuse("tooFast");

  const em = postgres.orm.em.fork();
  const result = await (pinning ? pinAllianceMessage : unpinAllianceMessage)(em, info.allianceId, client.userId, id);

  if (!result.ok) return refuse(result.reason);
  if (result.changed) publishPin(info.allianceId, result.state);
  // Nothing changed: the asker's box may be behind, so it alone is told again.
  else send(client.ws, { type: ServerMessageType.Pinned, channel: message.channel, ...result.state });
};

/** A player's rank changed: their open chat box is told whether they may pin now. */
export const tellPinRights = async (userid: number): Promise<void> => {
  const client = clients.get(userid);
  if (!client) return;
  for (const [channel, info] of client.channels) {
    if (info.type !== ChannelType.Alliance) continue;
    const may = await mayPin(postgres.orm.em.fork(), info.allianceId, userid);
    send(client.ws, { type: ServerMessageType.PinRights, channel, may });
  }
};

/** A player was banned: their words come off every pin at once. Never keeps the ban itself from going through. */
export const dropPinsOfBanned = async (userid: number): Promise<void> => {
  try {
    for (const { allianceId, state } of await dropPinsBy(postgres.orm.em.fork(), userid)) publishPin(allianceId, state);
  } catch (err) {
    logger.error(`Chat: the pins of banned user ${userid} were not cleared: ${err}`);
  }
};
