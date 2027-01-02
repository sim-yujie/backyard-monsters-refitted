import { createHash, generateKeyPairSync, sign } from "node:crypto";

/**
 * A pretend Discord for "Connect Discord" (`services/discordLink/`), over real
 * HTTP on this machine: the approval page, the token exchange (which checks
 * the client's keys, the redirect address and PKCE as Discord documents
 * them), who the player is, the server's members, and private messages (the
 * Radio Tower, `services/radio/`). For tests, and for a local test game:
 *
 *   bun src/testing/fakeDiscordLink.ts 3390
 *
 * then set DISCORD_LINK_API_URL=http://localhost:3390/api/v10 and the keys
 * in {@link FAKE_KEYS}. Its page lets you pick who approves and what goes wrong.
 *
 * For connecting with a code it has the channel {@link CODE_CHANNEL}, the
 * application with its public key (a key pair made up on each start), and it
 * tries an interactions address with a right and a wrong signature before
 * saving it. `/enter?id=...&code=...` is somebody entering a code at the post.
 */

export const FAKE_KEYS = {
  DISCORD_LINK_CLIENT_ID: "900000000000000101",
  DISCORD_LINK_CLIENT_SECRET: "fake-client-secret",
  DISCORD_LINK_BOT_TOKEN: "fake.bot.token",
  DISCORD_LINK_GUILD_ID: "900000000000000001",
  DISCORD_LINK_HASH_KEY: "a-pretend-key-of-more-than-32-characters",
} as const;

/** A text channel of the server where the bot may write. */
export const CODE_CHANNEL = "900000000000000777";

interface FakeChannel {
  readonly guild_id: string;
  readonly type: number;
  /** What the bot may do there; null: it cannot even see it. */
  permissions: bigint | null;
}

/** What can go wrong: Discord's status and error number for adding a member. */
export const JOIN_TROUBLE = {
  banned: { status: 403, code: 40007 },
  full: { status: 403, code: 30019 },
  tooManyServers: { status: 400, code: 30001 },
  unverified: { status: 403, code: 40002 },
  noPermission: { status: 403, code: 50013 },
} as const;
export type JoinTrouble = keyof typeof JOIN_TROUBLE;

export interface FakeAccount {
  readonly id: string;
  readonly username: string;
}

export class FakeDiscordLink {
  readonly members = new Set<string>();
  readonly calls: string[] = [];
  /** Tokens given out and not revoked. */
  readonly tokens = new Map<string, FakeAccount>();
  joinTrouble: JoinTrouble | null = null;
  /** Says yes to the join, but the member is not there afterwards. */
  vanish = false;
  /** Every call answers this status. */
  down: number | null = null;
  /** Private messages that arrived, each nonce once. */
  readonly inbox: { readonly to: string; readonly content: string; readonly body: Record<string, any> }[] = [];
  /** Accounts that shut the bot out. */
  readonly blocked = new Set<string>();
  /** Answers given to the next bot calls in place of the real one, first come first served. `taken`: the message arrives all the same. */
  readonly next: { readonly status: number; readonly body?: object; readonly headers?: Record<string, string>; readonly taken?: boolean; readonly only?: "open" | "send" }[] = [];
  /** Private chats: channel to account. */
  readonly chats = new Map<string, string>();
  private readonly nonces = new Set<string>();
  private readonly codes = new Map<string, { account: FakeAccount; challenge: string; redirect: string; scope: string }>();
  private counter = 0;
  readonly channels = new Map<string, FakeChannel>([[CODE_CHANNEL, { guild_id: FAKE_KEYS.DISCORD_LINK_GUILD_ID, type: 0, permissions: (1n << 10n) | (1n << 11n) }]]);
  /** The bot's posts in channels: message to its channel and body. */
  readonly posts = new Map<string, { channel: string; body: Record<string, any> }>();
  interactionsUrl: string | null = null;
  private readonly pair = generateKeyPairSync("ed25519");
  /** Hex, as `verify_key` gives it. */
  readonly publicKey = Buffer.from(this.pair.publicKey.export({ format: "jwk" }).x!, "base64url").toString("hex");
  private readonly server: ReturnType<typeof Bun.serve>;

  constructor(port = 0) {
    this.server = Bun.serve({ port, fetch: (request) => this.answer(request) });
  }

  get apiUrl(): string {
    return `http://localhost:${this.server.port}/api/v10`;
  }

  /** As Discord does "after a few minutes": a repeated nonce is a new message again. */
  forgetNonces(): void {
    this.nonces.clear();
  }

  stop(): Promise<void> {
    return this.server.stop(true);
  }

  /** The player pressed Authorize on the page at `address`: where Discord sends them. */
  approve(address: string, account: FakeAccount): URL {
    const asked = new URL(address).searchParams;
    const code = `code-${++this.counter}`;
    this.codes.set(code, {
      account,
      challenge: asked.get("code_challenge") ?? "",
      redirect: asked.get("redirect_uri") ?? "",
      scope: asked.get("scope") ?? "",
    });
    const back = new URL(asked.get("redirect_uri")!);
    back.searchParams.set("code", code);
    back.searchParams.set("state", asked.get("state") ?? "");
    return back;
  }

  /** The headers Discord sends with `body`. */
  signed(body: string, at = Math.floor(Date.now() / 1000)): Record<string, string> {
    const timestamp = String(at);
    return { "Content-Type": "application/json", "X-Signature-Timestamp": timestamp, "X-Signature-Ed25519": sign(null, Buffer.from(timestamp + body), this.pair.privateKey).toString("hex") };
  }

  /** What Discord sends when `account` presses the post's button, or with `code` sends the box. */
  interaction(account: FakeAccount, code?: string): Record<string, any> {
    return {
      id: String(++this.counter),
      application_id: FAKE_KEYS.DISCORD_LINK_CLIENT_ID,
      guild_id: FAKE_KEYS.DISCORD_LINK_GUILD_ID,
      member: { user: { id: account.id, username: account.username }, roles: [] },
      token: "interaction-token",
      version: 1,
      ...(code === undefined
        ? { type: 3, data: { component_type: 2, custom_id: "connect-my-game" } }
        : { type: 5, data: { custom_id: "connect-my-game-code", components: [{ type: 18, id: 1, component: { type: 4, id: 2, custom_id: "code", value: code } }] } }),
    };
  }

  /** Sends it to the saved address and gives the answer. */
  async deliver(payload: object, url = this.interactionsUrl): Promise<{ status: number; body: any }> {
    const body = JSON.stringify(payload);
    const response = await fetch(url!, { method: "POST", headers: this.signed(body), body });
    return { status: response.status, body: await response.json().catch(() => null) };
  }

  /** The application, its channels and the bot's posts. */
  private async setUp(request: Request, path: string): Promise<Response | null> {
    const refuse = (status: number, code: number): Response => Response.json({ message: "no", code }, { status });
    if (path === "/applications/@me") {
      if (request.method === "PATCH") {
        const { interactions_endpoint_url: url } = (await request.json()) as { interactions_endpoint_url: string };
        const ping = JSON.stringify({ type: 1, application_id: FAKE_KEYS.DISCORD_LINK_CLIENT_ID });
        const wrong = { ...this.signed(ping), "X-Signature-Ed25519": "ab".repeat(64) };
        const [right, forged] = await Promise.all([this.deliver(JSON.parse(ping), url), fetch(url, { method: "POST", headers: wrong, body: ping })]).catch(() => [null, null] as const);
        if (right?.status !== 200 || right.body?.type !== 1 || forged?.status !== 401) return refuse(400, 50035);
        this.interactionsUrl = url;
      }
      return Response.json({ id: FAKE_KEYS.DISCORD_LINK_CLIENT_ID, verify_key: this.publicKey, interactions_endpoint_url: this.interactionsUrl, bot: { id: FAKE_KEYS.DISCORD_LINK_CLIENT_ID } });
    }
    const [, id, rest = ""] = /^\/channels\/(\d+)(\/.*)?$/.exec(path) ?? [];
    if (id === undefined || this.chats.has(id)) return null;
    const channel = this.channels.get(id);
    if (!channel) return refuse(404, 10003);
    const { permissions } = channel;
    if (permissions === null) return refuse(403, 50001);
    if (rest === "") return Response.json({ id, type: channel.type, guild_id: channel.guild_id });
    if (rest.startsWith("/permissions/member/")) return Response.json({ permissions: String(permissions) });
    if (!(permissions & (1n << 11n))) return refuse(403, 50013);
    const message = /^\/messages\/(\d+)$/.exec(rest)?.[1];
    if (message && this.posts.get(message)?.channel !== id) return refuse(404, 10008);
    if (message && request.method === "DELETE") {
      this.posts.delete(message);
      return new Response(null, { status: 204 });
    }
    const made = message ?? String(900_000_000_000_001_000n + BigInt(++this.counter));
    this.posts.set(made, { channel: id, body: (await request.json()) as Record<string, any> });
    return Response.json({ id: made, channel_id: id });
  }

  private async answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/oauth2/authorize") return this.page(url);
    if (url.pathname === "/approve") return this.approved(url);
    // For a local test game: what arrived, and an account that shuts the bot out (`?id=`) or lets it back in.
    if (url.pathname === "/inbox") return Response.json(this.inbox.map(({ to, content }) => ({ to, content })));
    if (url.pathname === "/block") return Response.json({ blocked: Boolean(this.blocked.add(url.searchParams.get("id") ?? "")) });
    if (url.pathname === "/unblock") return Response.json({ unblocked: this.blocked.delete(url.searchParams.get("id") ?? "") });
    // Who presses the post's button is in the server.
    if (url.pathname === "/enter") this.members.add(url.searchParams.get("id") ?? "");
    if (url.pathname === "/enter") return Response.json(await this.deliver(this.interaction({ id: url.searchParams.get("id") ?? "", username: url.searchParams.get("name") ?? "swamp_tester" }, url.searchParams.get("code") ?? "")));
    const path = url.pathname.replace("/api/v10", "");
    this.calls.push(`${request.method} ${path}`);
    if (this.down !== null) return new Response("trouble", { status: this.down });
    const auth = request.headers.get("Authorization") ?? "";

    if (path.startsWith("/oauth2/token")) {
      const basic = `Basic ${btoa(`${FAKE_KEYS.DISCORD_LINK_CLIENT_ID}:${FAKE_KEYS.DISCORD_LINK_CLIENT_SECRET}`)}`;
      if (auth !== basic) return Response.json({ error: "invalid_client" }, { status: 401 });
      if (request.headers.get("Content-Type") !== "application/x-www-form-urlencoded") return Response.json({ error: "invalid_request" }, { status: 400 });
      const form = new URLSearchParams(await request.text());
      if (path.endsWith("/revoke")) {
        this.tokens.delete(form.get("token") ?? "");
        return Response.json({});
      }
      const kept = this.codes.get(form.get("code") ?? "");
      this.codes.delete(form.get("code") ?? "");
      const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      if (!kept || form.get("grant_type") !== "authorization_code" || kept.redirect !== form.get("redirect_uri") || kept.challenge !== challenge) {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      const token = `token-${++this.counter}`;
      this.tokens.set(token, kept.account);
      return Response.json({ access_token: token, token_type: "Bearer", expires_in: 604800, refresh_token: `refresh-${token}`, scope: kept.scope });
    }

    if (path === "/users/@me") {
      const account = this.tokens.get(auth.replace("Bearer ", ""));
      return account ? Response.json({ id: account.id, username: account.username, global_name: null }) : Response.json({ message: "401: Unauthorized", code: 0 }, { status: 401 });
    }

    if (auth === `Bot ${FAKE_KEYS.DISCORD_LINK_BOT_TOKEN}`) {
      const answered = await this.setUp(request, path);
      if (answered) return answered;
    }

    const chat = /^\/channels\/(\d+)\/messages$/.exec(path)?.[1];
    if (request.method === "POST" && (path === "/users/@me/channels" || chat)) return this.privateMessage(request, auth, chat);

    const member = new RegExp(`^/guilds/${FAKE_KEYS.DISCORD_LINK_GUILD_ID}/members/(\\d+)$`).exec(path)?.[1];
    if (member && auth !== `Bot ${FAKE_KEYS.DISCORD_LINK_BOT_TOKEN}`) return Response.json({ message: "401: Unauthorized", code: 0 }, { status: 401 });
    if (member && request.method === "PUT") {
      const { access_token: token } = (await request.json()) as { access_token?: string };
      if (this.tokens.get(token ?? "")?.id !== member) return Response.json({ code: 50025 }, { status: 403 });
      if (this.members.has(member)) return new Response(null, { status: 204 });
      if (this.joinTrouble) {
        const { status, code } = JOIN_TROUBLE[this.joinTrouble];
        return Response.json({ message: "no", code }, { status });
      }
      if (!this.vanish) this.members.add(member);
      return Response.json({ user: { id: member }, pending: true }, { status: 201 });
    }
    if (member && request.method === "GET") {
      return this.members.has(member) ? Response.json({ user: { id: member } }) : Response.json({ message: "Unknown Member", code: 10007 }, { status: 404 });
    }
    return Response.json({ code: 0 }, { status: 404 });
  }

  /** Create DM and Create Message, as Discord documents them. */
  private async privateMessage(request: Request, auth: string, chat: string | undefined): Promise<Response> {
    const refuse = (status: number, code: number, message: string): Response => Response.json({ message, code }, { status });
    if (auth !== `Bot ${FAKE_KEYS.DISCORD_LINK_BOT_TOKEN}`) return refuse(401, 0, "401: Unauthorized");
    const body = (await request.json()) as Record<string, any>;
    const planned = this.next.findIndex((one) => !one.only || one.only === (chat ? "send" : "open"));
    const trouble = planned < 0 ? undefined : this.next.splice(planned, 1)[0];
    const troubled = (): Response => Response.json(trouble!.body ?? {}, { status: trouble!.status, headers: trouble!.headers });
    if (trouble && !trouble.taken) return troubled();
    if (!chat) {
      const id = `7${String(body.recipient_id).slice(1)}`;
      this.chats.set(id, String(body.recipient_id));
      return Response.json({ id, type: 1 });
    }
    const to = this.chats.get(chat);
    if (!to) return refuse(404, 10003, "Unknown Channel");
    if (this.blocked.has(to)) return refuse(403, 50007, "Cannot send messages to this user");
    if (!this.members.has(to)) return refuse(403, 50278, "Cannot send messages to this user due to having no mutual guilds");
    const nonce = `${to}:${body.nonce}`;
    if (!body.enforce_nonce || !this.nonces.has(nonce)) this.inbox.push({ to, content: String(body.content), body });
    this.nonces.add(nonce);
    return trouble ? troubled() : Response.json({ id: String(++this.counter), content: body.content });
  }

  /** The approval page, for a local test game. */
  private page(url: URL): Response {
    const hidden = `<input type=hidden name=ask value="${encodeURIComponent(url.toString())}">`;
    const option = (value: string) => `<option>${value}</option>`;
    return new Response(
      `<!doctype html><meta name=viewport content="width=device-width"><title>Pretend Discord</title>
       <body style="font:16px sans-serif;padding:24px"><h1>Pretend Discord</h1><p>Allows: ${url.searchParams.get("scope")?.replace(/[^a-z. ]/g, "")}</p>
       <form action=/approve>${hidden}<p><label>Discord number <input name=id value="200000000000000001"></label></p>
       <p><label>Trouble <select name=trouble>${["none", ...Object.keys(JOIN_TROUBLE)].map(option).join("")}</select></label></p>
       <button name=go value=yes>Authorize</button> <button name=go value=no>Cancel</button></form>`,
      { headers: { "Content-Type": "text/html" } }
    );
  }

  private approved(url: URL): Response {
    const ask = decodeURIComponent(url.searchParams.get("ask") ?? "");
    const trouble = url.searchParams.get("trouble") ?? "none";
    this.joinTrouble = trouble in JOIN_TROUBLE ? (trouble as JoinTrouble) : null;
    if (url.searchParams.get("go") !== "yes") {
      const asked = new URL(ask).searchParams;
      const back = new URL(asked.get("redirect_uri")!);
      back.search = new URLSearchParams({ error: "access_denied", error_description: "The resource owner or authorization server denied the request", state: asked.get("state") ?? "" }).toString();
      return Response.redirect(back.toString(), 302);
    }
    return Response.redirect(this.approve(ask, { id: url.searchParams.get("id") ?? "", username: "swamp_tester" }).toString(), 302);
  }
}

if (import.meta.main) {
  const fake = new FakeDiscordLink(Number(process.argv[2] ?? 3390));
  console.log(`Pretend Discord: ${fake.apiUrl}`);
}
