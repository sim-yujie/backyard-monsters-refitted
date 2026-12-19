/**
 * A stand-in for Telegram's Bot API, to try the global chat bridge on a test
 * server without a real bot (`services/telegramBridge/`, docs/alerts.md).
 *
 *   bun src/scripts/fake-telegram.ts [port]          (default 3683)
 *
 * Start the test server with
 *   TELEGRAM_CHAT_BRIDGE_TOKEN=fake TELEGRAM_CHAT_BRIDGE_CHAT_ID=777
 *   TELEGRAM_CHAT_BRIDGE_API_URL=http://localhost:<port>
 * and one of ADMIN_USER_IDS as the GM. Then:
 *
 *   curl -s localhost:<port>/_sent                     what the bridge sent "the owner"
 *   curl -s localhost:<port>/_say -d 'hello players'   the owner writes to the bot
 *   curl -s localhost:<port>/_say -d 'hi' -H 'x-chat: 555'      ... from a stranger's chat
 *   curl -s localhost:<port>/_say -d 'hi' -H 'x-reply-to: 1'    ... as a reply to sent message 1
 *
 * It answers `getUpdates` like a long poll (held until a message comes, or
 * the asked timeout), `sendMessage` and `setMessageReaction`.
 */

const port = Number(process.argv[2] ?? 3683);
const OWNER_CHAT = 777;

type Update = { update_id: number; message: Record<string, unknown> };

const updates: Update[] = [];
const sent: { message_id: number; chat_id: unknown; text: unknown; reply_to?: unknown; at: string }[] = [];
const reactions: { message_id: unknown; emoji: unknown; at: string }[] = [];
let nextUpdate = 1;
let nextMessage = 1;
let wake: (() => void) | null = null;

const json = (body: unknown, status = 200) => Response.json(body, { status });

Bun.serve({
  port,
  idleTimeout: 120,
  fetch: async (req) => {
    const url = new URL(req.url);
    if (url.pathname === "/_sent") return json({ sent, reactions });
    if (url.pathname === "/_say") {
      const chat = Number(req.headers.get("x-chat") ?? OWNER_CHAT);
      const replyTo = req.headers.get("x-reply-to");
      const quote = req.headers.get("x-quote");
      updates.push({
        update_id: nextUpdate++,
        message: {
          message_id: 1000 + nextUpdate,
          date: Math.floor(Date.now() / 1000),
          chat: { id: chat, type: "private" },
          from: { id: chat, username: chat === OWNER_CHAT ? "owner" : "stranger" },
          text: await req.text(),
          ...(replyTo && { reply_to_message: { message_id: Number(replyTo) } }),
          ...(quote && { quote: { text: quote } }),
        },
      });
      wake?.();
      return json({ ok: true, queued: updates.length });
    }

    const method = url.pathname.split("/").pop();
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    if (method === "getUpdates") {
      const offset = Number(body.offset ?? 0);
      const ready = () => updates.filter((u) => u.update_id >= offset);
      if (ready().length === 0) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, Math.min(Number(body.timeout ?? 0), 55) * 1000);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        wake = null;
      }
      return json({ ok: true, result: ready() });
    }
    if (method === "sendMessage") {
      const message_id = nextMessage++;
      sent.push({ message_id, chat_id: body.chat_id, text: body.text, reply_to: body.reply_parameters?.message_id, at: new Date().toISOString() });
      console.log(`sendMessage #${message_id} -> ${body.chat_id}: ${String(body.text).replace(/\n/g, " | ")}`);
      return json({ ok: true, result: { message_id } });
    }
    if (method === "setMessageReaction") {
      reactions.push({ message_id: body.message_id, emoji: body.reaction?.[0]?.emoji, at: new Date().toISOString() });
      return json({ ok: true, result: true });
    }
    return json({ ok: false, description: `Not Found: ${method}` }, 404);
  },
});

console.log(`Fake Telegram on http://localhost:${port}`);
