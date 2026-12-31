import { makeWordFilter } from "../services/chat/badWords.js";
import { checkLine } from "../services/chat/chatFlags.js";
import { cutText } from "../services/chat/emojiText.js";

import { User } from "../database/models/user.model.js";
import { postgres } from "../server.js";
import {
  addAllianceMessage,
  getAllianceMessages,
} from "../services/alliance/allianceMessages.js";
import { AllianceMessageType } from "../enums/Alliance.js";
import {
  allianceChannelKey,
  validateChannel,
} from "./chatChannels.js";
import { getHistory, MAX_HISTORY, newLineId, pushMessage } from "./chatHistory.js";
import { keepOwnLine, mergeOwnLines, readOwnLines } from "./chatOwnLines.js";
import { currentWatchList } from "./chatWatchWords.js";
import { filterLine, NEW_PLAYER_MS, type FilterOutcome } from "../services/chat/chatFilter.js";
import { watchLine } from "./chatWatch.js";
import { markGameTeam, refuseIfMuted } from "./chatGameTeam.js";
import { speakerPhoto, withCurrentPhotos } from "./chatPhotos.js";
import { isChatModerator } from "./chatModerators.js";
import { takeAllianceLine } from "./chatLimits.js";
import {
  ErrorCode,
  send,
  ServerMessageType,
  type HistoryEntry,
  type ServerMessage,
} from "./chatProtocol.js";
import { channelMembers, type ChannelInfo, type ChatClient } from "./chatState.js";
import {
  publishToChannel,
  subscribeToChannel,
  unsubscribeFromChannel,
} from "./chatTransport.js";
import { ALLIANCE_CHANNEL_ALIAS, COUNTRY_CHANNEL_PREFIX, countryChannelFor } from "../config/ChatConfig.js";
import { ChannelType, ChatControlType } from "../enums/Chat.js";
import type { ChatControlMessage } from "./chatControl.js";

/** A line {@link postMessage} took: its id (global and country rooms) and whether the chat filter hid it from others. */
export interface PostedLine {
  readonly id?: string;
  readonly hidden: boolean;
}

interface ResolvedChannel {
  key: string;
  info: ChannelInfo;
}

const filter = makeWordFilter();

const RATE_LIMIT_MS = 500;
/** The longest line, an emoji or picture code counting as two characters (`emojiText.ts`). */
const MAX_MSG_LEN = 200;
/** The most characters a line is stored as, its codes written out (`alliance_message.body` holds 255). */
export const MAX_STORED_LEN = 250;

/**
 * Resolves the channel a client is asking to join into a real channel key.
 *
 * Global rooms are validated against the fixed set the server issues at base load.
 * Alliance chat is different: the client sends only the ALLIANCE_CHANNEL_ALIAS
 * and the key is derived from the player's own membership, so no client can name
 * another alliance's channel regardless of what it sends.
 *
 * Country rooms work the same way: the client may name only the room its base
 * load issued (`chatcountrychannel`), and the server checks that against the
 * room derived from the player's stored country, so a player can be in one
 * country room at most, their own, and only while that country has a room.
 *
 * @param {number} userid - The player requesting the join.
 * @param {string} requestedChannel - The channel name as sent by the client.
 * @returns {Promise<ResolvedChannel | null>} The channel key and its kind, or null if not permitted.
 */
export const authorizeJoin = async (userid: number, requestedChannel: string): Promise<ResolvedChannel | null> => {
  if (requestedChannel === ALLIANCE_CHANNEL_ALIAS) {
    const em = postgres.orm.em.fork();
    const user = await em.findOne(User, { userid }, { fields: ["alliance_id"] });

    if (!user) return null;

    if (!user.alliance_id) return null;

    const key = allianceChannelKey(user.alliance_id);

    return { key, info: { type: ChannelType.Alliance, allianceId: user.alliance_id } };
  }

  if (requestedChannel.startsWith(COUNTRY_CHANNEL_PREFIX)) {
    const em = postgres.orm.em.fork();
    const user = await em.findOne(User, { userid }, { fields: ["country"] });

    const key = countryChannelFor(user?.country);

    if (!key || key !== requestedChannel || !user?.country) return null;

    return { key, info: { type: ChannelType.Country, country: user.country } };
  }

  const key = validateChannel(requestedChannel);

  if (!key) return null;

  return { key, info: { type: ChannelType.Global } };
};

/**
 * Subscribes a client to a channel, in addition to any they are already in.
 * Creates the Redis subscription for the channel if this is the first local member.
 * Broadcasts a {@link ServerMessageType.UserEnter} event to the channel on join.
 *
 * @param {ChatClient} client - The client joining the channel.
 * @param {string} channel - The resolved channel key (e.g. `chat:alliance:{id}`).
 * @param {ChannelInfo} channelInfo - What kind of channel it is, from {@link authorizeJoin}.
 */
export const joinChannel = (client: ChatClient, channel: string, channelInfo: ChannelInfo) => {
  if (client.channels.has(channel)) return;

  client.channels.set(channel, channelInfo);

  let members = channelMembers.get(channel);

  if (!members) {
    members = new Set();
    channelMembers.set(channel, members);
    subscribeToChannel(channel);
  }

  members.add(client.userId);

  const enterMessage: ServerMessage = {
    type: ServerMessageType.UserEnter,
    channel,
    userId: client.userId,
    displayName: client.displayName,
  };

  publishToChannel(channel, JSON.stringify(enterMessage));
};

/**
 * Removes a client from one of the channels they are in.
 * Unsubscribes from Redis if no local clients remain in the channel.
 * Broadcasts a {@link ServerMessageType.UserExit} event to the channel on leave.
 *
 * @param {ChatClient} client - The client leaving.
 * @param {string} channel - The channel being left.
 */
export const leaveChannel = (client: ChatClient, channel: string) => {
  if (!client.channels.delete(channel)) return;

  const members = channelMembers.get(channel);

  if (members) {
    members.delete(client.userId);

    if (members.size === 0) {
      channelMembers.delete(channel);
      unsubscribeFromChannel(channel);
    }
  }

  const exitMessage: ServerMessage = {
    type: ServerMessageType.UserExit,
    channel,
    userId: client.userId,
  };

  publishToChannel(channel, JSON.stringify(exitMessage));
};

/**
 * Removes a client from every channel they are in, used when the connection ends.
 *
 * @param {ChatClient} client - The client being disconnected.
 */
export const leaveAllChannels = (client: ChatClient) => {
  for (const channel of [...client.channels.keys()]) leaveChannel(client, channel);
};

/**
 * Returns the entries shown when a channel is joined.
 *
 * @param {string} channel - The channel being joined.
 * @param {ChannelInfo} info - What kind of channel it is.
 * @param {number} [userid] - Who is joining: their own filtered lines are shown to them with their words.
 * @returns {Promise<HistoryEntry[]>} Entries ordered oldest to newest.
 */
export const getChannelHistory = async (channel: string, info: ChannelInfo, userid?: number): Promise<HistoryEntry[]> => {
  // Every speaker's photo as it is now, whatever the line was stored with (`chatPhotos.ts`).
  if (info.type !== ChannelType.Alliance) {
    const history = await getHistory(channel);
    // The joining player's own filtered lines, with their own words, for them alone (`chatOwnLines.ts`).
    const own = userid === undefined ? [] : await readOwnLines(userid, channel).catch(() => []);
    return markGameTeam(await withCurrentPhotos(mergeOwnLines(history, own, history.length >= MAX_HISTORY)));
  }

  const em = postgres.orm.em.fork();
  return markGameTeam(await withCurrentPhotos(await getAllianceMessages(info.allianceId, em)));
};

/**
 * Accepts a chat line from a client and broadcasts it to the channel.
 *
 * Where the line is stored depends on the room: alliance chat is durable in
 * Postgres and trimmed to a sliding window, while global rooms keep a capped
 * Redis list. Either way the client is told nothing about which happened.
 *
 * @param {ChatClient} client - The client sending the message.
 * @param {string} channel - The channel to post into.
 * @param {string} body - The raw message text as sent by the client.
 * @returns {Promise<PostedLine | null>} The line's id (global rooms) and whether the filter hid it; null when refused (the client was told why).
 */
export const postMessage = async (client: ChatClient, channel: string, body: string): Promise<PostedLine | null> => {
  const info = client.channels.get(channel);

  if (!info) {
    send(client.ws, { type: ServerMessageType.Error, code: ErrorCode.NotInChannel });
    return null;
  }

  const now = Date.now();

  if (now - client.lastMsgAt < RATE_LIMIT_MS) {
    send(client.ws, { type: ServerMessageType.Error, code: ErrorCode.RateLimited });
    return null;
  }

  client.lastMsgAt = now;

  if (refuseIfMuted(client, now)) return null;

  const said = cutText(body, MAX_MSG_LEN, MAX_STORED_LEN).trim();
  // Players see the masked line; the dashboard keeps the player's own words (`chatWatch.ts`).
  const check = checkLine(filter, said);
  const ownBody = check.shown;

  if (!ownBody) return null;

  // Alliance lines are database writes, so they have an hourly limit too (issue #323).
  if (info.type === ChannelType.Alliance && !takeAllianceLine(client.userId, now)) {
    send(client.ws, { type: ServerMessageType.Error, code: ErrorCode.RateLimited });
    return null;
  }

  // The chat filter, in every public room; alliance chat stays private and unwatched (`chatFilter.ts`).
  const filtered: FilterOutcome | null = info.type === ChannelType.Alliance ? null : filterLine(said, speakerOf(client, now), currentWatchList());
  // What everyone else gets: the filter's cut line, masked like any other.
  const othersBody = filtered && filtered.shown !== said ? checkLine(filter, filtered.shown).shown : ownBody;

  // The speaker's photo for others to see, absent for their critter (`chatPhotos.ts`).
  const photo = await speakerPhoto(client, now);

  const fields = {
    userId: client.userId,
    picSquare: client.picSquare,
    ...(photo !== null && { photo }),
    allianceImage: null,
    body: ownBody,
    messageType: AllianceMessageType.MESSAGE,
    ...(client.gm && { gm: true }),
    // Read from the list on each line, so a moderator added while their chat is open shows at once.
    ...(!client.gm && isChatModerator(client.userId) && { mod: true }),
  };

  let entry: HistoryEntry;
  const hidden = filtered?.hidden === true;
  const changed = hidden || othersBody !== ownBody;

  if (info.type === ChannelType.Alliance) {
    const record = { allianceId: info.allianceId, userId: client.userId, body: ownBody };

    const em = postgres.orm.em.fork();
    const stored = await addAllianceMessage(record, em);

    entry = { id: String(stored.id), ...fields, displayName: client.username, ts: stored.created_at.getTime() };
  } else {
    entry = { id: newLineId(), ...fields, displayName: client.displayName, ts: now };

    // A hidden line never enters the room; a cut one enters it cut. The sender's words stay theirs (`chatOwnLines.ts`).
    if (!hidden) await pushMessage(channel, { ...entry, body: othersBody });
    if (changed) await keepOwnLine(client.userId, channel, { entry, hidden });
  }

  const outgoing: ServerMessage = {
    type: ServerMessageType.Message,
    channel,
    ...entry,
    userId: client.userId,
  };

  if (!changed) {
    publishToChannel(channel, JSON.stringify(outgoing));
  } else {
    // The sender gets their own words straight away; the room the cut line, or nothing.
    send(client.ws, outgoing);
    if (!hidden) publishToChannel(channel, JSON.stringify({ ...outgoing, body: othersBody }), client.userId);
  }

  watchLine({
    userid: client.userId,
    username: client.username,
    channel,
    channelType: info.type,
    message: said,
    check,
    ts: entry.ts,
    ...(filtered && { filter: filtered, shown: hidden ? "" : othersBody, lineId: entry.id, yardAgeHours: yardAgeHours(client, now) }),
  });

  return { ...(entry.id && { id: entry.id }), hidden };
};

/** A moderator or game team account, for the filter: never new, never flagged. */
const isStaff = (client: ChatClient): boolean => client.gm === true || isChatModerator(client.userId);

/** Whether the filter treats the speaker as new: main yard younger than three days, read at sign-in. */
const speakerOf = (client: ChatClient, now: number) => ({
  staff: isStaff(client),
  isNew: client.yardCreatedAt === null || (typeof client.yardCreatedAt === "number" && now - client.yardCreatedAt < NEW_PLAYER_MS),
});

/** A new player's main yard age in whole hours, for the Reports window ("New · 30h"); null for anyone else. */
const yardAgeHours = (client: ChatClient, now: number): number | null => {
  const speaker = speakerOf(client, now);
  if (!speaker.isNew || speaker.staff) return null;
  return typeof client.yardCreatedAt === "number" ? Math.max(0, Math.floor((now - client.yardCreatedAt) / 3_600_000)) : 0;
};

/**
 * Takes a client out of the rooms a control message says they no longer
 * belong in: every alliance room for an alliance eviction (the client is told,
 * and drops its tab); every country room but `keep` (the new country's) for a
 * country change.
 *
 * @param {ChatClient} client - The client to act on.
 * @param {ChatControlMessage} message - The eviction published by the API side.
 */
export const evict = (client: ChatClient, message: ChatControlMessage) => {
  for (const [channel, info] of [...client.channels]) {
    if (message.type === ChatControlType.AllianceEvict && info.type === ChannelType.Alliance) {
      leaveChannel(client, channel);
      // The player's own client drops its Alliance tab at once (beta 7 alliance chat).
      send(client.ws, { type: ServerMessageType.Left, channel });
    }

    if (message.type === ChatControlType.CountryEvict && info.type === ChannelType.Country && channel !== message.keep) {
      leaveChannel(client, channel);
    }
  }
};
