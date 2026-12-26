import type { Clock } from "../telegramBridge/outbox.js";
import type { DiscordChannel, DiscordMessage } from "./types.js";

/**
 * Every call the bot can make to Discord, and the only file that makes one.
 *
 * The bot reads. Its one write is a suggestion's tags ({@link DiscordRest.setTags}),
 * after the owner's click. {@link ALLOWED} lists each call by method and
 * address; {@link checkCall} refuses anything else before it is sent, and the
 * object handed out has no way to name another. So nothing in the bot can
 * post, answer, react, message a player or edit (`rest.test.ts`).
 */

const ID = "\\d{1,21}";

export const ALLOWED: readonly { readonly method: "GET" | "PATCH"; readonly path: RegExp }[] = [
  { method: "GET", path: /^\/gateway\/bot$/ },
  { method: "GET", path: new RegExp(`^/guilds/${ID}/channels$`) },
  { method: "GET", path: new RegExp(`^/guilds/${ID}/threads/active$`) },
  { method: "GET", path: new RegExp(`^/channels/${ID}$`) },
  { method: "GET", path: new RegExp(`^/channels/${ID}/threads/archived/public\\?limit=100(&before=[0-9A-Za-z%.+-]+)?$`) },
  { method: "GET", path: new RegExp(`^/channels/${ID}/messages\\?limit=100$`) },
  { method: "GET", path: new RegExp(`^/channels/${ID}/messages/${ID}$`) },
  { method: "PATCH", path: new RegExp(`^/channels/${ID}$`) },
];

/** What the one write may hold: the tags, and whether the thread is archived (an archived one must be opened to be tagged). */
const WRITE_KEYS = new Set(["applied_tags", "archived"]);

/** Throws unless the call is on the list. */
export const checkCall = (method: string, path: string, body?: unknown): void => {
  const listed = ALLOWED.some((call) => call.method === method && call.path.test(path));
  if (!listed) throw new Error(`Discord bot: ${method} call refused (not on the list)`);
  if (method === "GET") {
    if (body !== undefined) throw new Error("Discord bot: a read carries nothing");
    return;
  }
  const fields = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const tags = fields.applied_tags;
  const tagsOk = tags === undefined || (Array.isArray(tags) && tags.length <= 5 && tags.every((tag) => typeof tag === "string" && /^\d{1,21}$/.test(tag)));
  const archivedOk = fields.archived === undefined || typeof fields.archived === "boolean";
  const keys = Object.keys(fields);
  if (keys.length === 0 || keys.some((key) => !WRITE_KEYS.has(key)) || !tagsOk || !archivedOk) {
    throw new Error("Discord bot: this write is refused (only tags may be set)");
  }
};

export type RestFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; redirect: "error"; signal: AbortSignal }
) => Promise<{ ok: boolean; status: number; headers: { get(name: string): string | null }; text(): Promise<string> }>;

/** A call Discord refused or that never got through. `status` 0: no connection. Never holds the key. */
export class DiscordError extends Error {
  constructor(
    readonly status: number,
    readonly what: string,
    /** Discord's own error number, e.g. 50001 "Missing Access". */
    readonly code: number | null = null
  ) {
    super(`Discord ${what}: ${status ? `status ${status}` : "no connection"}${code ? ` (${code})` : ""}`);
  }
}

export interface GatewayInfo {
  readonly url: string;
  readonly session_start_limit?: { readonly remaining?: number; readonly reset_after?: number };
}

export interface DiscordRest {
  gateway(): Promise<GatewayInfo>;
  channels(guildId: string): Promise<DiscordChannel[]>;
  activeThreads(guildId: string): Promise<DiscordChannel[]>;
  channel(id: string): Promise<DiscordChannel>;
  /** One page of a channel's archived threads, newest archived first. */
  archivedThreads(channelId: string, before: string | null): Promise<{ threads: DiscordChannel[]; more: boolean }>;
  /** A channel's last 100 messages, newest first. */
  messages(channelId: string): Promise<DiscordMessage[]>;
  message(channelId: string, id: string): Promise<DiscordMessage>;
  /** The one write: a thread's tags, opening it first when it is archived and archiving it again after. */
  setTags(threadId: string, tags: readonly string[], archived: boolean): Promise<void>;
}

const TIMEOUT_MS = 20_000;
const TRIES = 5;

export const makeDiscordRest = ({
  token,
  apiUrl,
  fetch: doFetch = fetch as unknown as RestFetch,
  clock,
}: {
  token: string;
  apiUrl: string;
  fetch?: RestFetch;
  clock: Clock;
}): DiscordRest => {
  const wait = (ms: number) => new Promise<void>((resolve) => void clock.setTimeout(resolve, ms));
  /** Calls of one kind on one channel go one after another: Discord counts its limits that way. */
  const lanes = new Map<string, Promise<unknown>>();
  let quietUntil = 0;

  const attempt = async <T>(method: "GET" | "PATCH", path: string, what: string, body?: unknown): Promise<{ value: T; restMs: number }> => {
    checkCall(method, path, body);
    for (let tries = 1; ; tries++) {
      if (quietUntil > clock.now()) await wait(quietUntil - clock.now());
      let response;
      let text: string;
      try {
        response = await doFetch(apiUrl + path, {
          method,
          headers: {
            Authorization: `Bot ${token}`,
            "User-Agent": "DiscordBot (https://discord.com, 1.0)",
            ...(body !== undefined && { "Content-Type": "application/json" }),
          },
          ...(body !== undefined && { body: JSON.stringify(body) }),
          redirect: "error",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        text = await response.text();
      } catch {
        if (tries >= TRIES) throw new DiscordError(0, what);
        await wait(1000 * 2 ** tries);
        continue;
      }
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        // An empty answer or an error page; the status decides.
      }
      if (response.ok) {
        // A lane that is used up rests until Discord's own reset.
        const left = Number(response.headers.get("x-ratelimit-remaining") ?? 1);
        const reset = Number(response.headers.get("x-ratelimit-reset-after") ?? 0);
        return { value: json as T, restMs: left === 0 && reset > 0 ? Math.min(reset, 60) * 1000 : 0 };
      }
      const fields = (json ?? {}) as { retry_after?: unknown; global?: unknown; code?: unknown };
      if (tries < TRIES && response.status === 429) {
        const ms = Math.min(Number(fields.retry_after ?? response.headers.get("retry-after") ?? 5) || 5, 3600) * 1000 + 100;
        if (fields.global === true) quietUntil = clock.now() + ms;
        await wait(ms);
        continue;
      }
      if (tries < TRIES && response.status >= 500) {
        await wait(1000 * 2 ** tries);
        continue;
      }
      throw new DiscordError(response.status, what, typeof fields.code === "number" ? fields.code : null);
    }
  };

  const call = <T>(method: "GET" | "PATCH", path: string, what: string, body?: unknown): Promise<T> => {
    const lane = `${method} ${path.replace(/\?.*$/, "").replace(/\/messages\/\d+$/, "/messages/one")}`;
    const mine = (lanes.get(lane) ?? Promise.resolve()).then(() => attempt<T>(method, path, what, body));
    const free: Promise<void> = mine
      .then(({ restMs }) => (restMs > 0 ? wait(restMs) : undefined), () => undefined)
      .then(() => {
        if (lanes.get(lane) === free) lanes.delete(lane);
      });
    lanes.set(lane, free);
    return mine.then(({ value }) => value);
  };

  return {
    gateway: () => call("GET", "/gateway/bot", "connection address"),
    channels: (guildId) => call("GET", `/guilds/${guildId}/channels`, "channel list"),
    activeThreads: async (guildId) =>
      (await call<{ threads?: DiscordChannel[] }>("GET", `/guilds/${guildId}/threads/active`, "open threads")).threads ?? [],
    channel: (id) => call("GET", `/channels/${id}`, "channel"),
    archivedThreads: async (channelId, before) => {
      const page = await call<{ threads?: DiscordChannel[]; has_more?: boolean }>(
        "GET",
        `/channels/${channelId}/threads/archived/public?limit=100${before ? `&before=${encodeURIComponent(before)}` : ""}`,
        "old threads"
      );
      return { threads: page.threads ?? [], more: page.has_more === true };
    },
    messages: (channelId) => call("GET", `/channels/${channelId}/messages?limit=100`, "messages"),
    message: (channelId, id) => call("GET", `/channels/${channelId}/messages/${id}`, "message"),
    setTags: async (threadId, tags, archived) => {
      await call("PATCH", `/channels/${threadId}`, "tag", { applied_tags: [...tags], ...(archived && { archived: false }) });
      if (archived) await call("PATCH", `/channels/${threadId}`, "tag", { archived: true });
    },
  };
};
