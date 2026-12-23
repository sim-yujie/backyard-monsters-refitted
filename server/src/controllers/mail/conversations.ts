import type { EntityManager } from "@mikro-orm/postgresql";
import z from "zod";

import type { User } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { postgres } from "../../server.js";
import { tellChatReport } from "../../services/alerts/alertFacts.js";
import { listAttacks } from "../../services/mail/attackNotices.js";
import { listConversations, readConversation } from "../../services/mail/conversations.js";
import { countUnreadMessage } from "../../services/mail/countUnreadMessage.js";
import { reportMessage } from "../../services/mail/messageReports.js";
import { blocksIgnoringStaff } from "../../services/mail/modMail.js";
import { mayAnswerTeam } from "../../services/mail/teamThreads.js";
import { SUPPORT_SENDER, SYSTEM_SENDER } from "../../services/mail/systemSender.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { KoaController } from "../../utils/KoaController.js";

/**
 * The chat's Messages tab and the Notice Board's attack list (beta 13), all
 * about the signed-in player (`ctx.authUser`) and nobody else: the only id a
 * page sends is who the conversation is with, and every row read has the
 * signed-in player on one side of it.
 *
 * - `GET  /player/conversations` → `{ error: 0, conversations }`
 * - `POST /player/conversation { with, thread?, before? }` → `{ error: 0, conversation }`;
 *   the first page marks it read. 404 when there is nobody there.
 * - `POST /player/reportmessage { message }` → `{ error: 0, stored }`: reports one
 *   message the other player wrote to them (`services/mail/messageReports.ts`), 404 for any other
 * - `GET  /player/attacks` → `{ error: 0, attacks }`, the last 14 days
 *
 * Sending, truces, invitations and blocking are the mail routes
 * there already were (`sendMessage.ts` and the rest).
 */

const ConversationSchema = z.object({
  with: z.coerce.number().int().min(SUPPORT_SENDER).max(2_147_483_647),
  thread: z.coerce.number().int().min(0).max(2_147_483_647).optional(),
  before: z.string().min(1).max(64).optional(),
});

/** Moderators and admins are never hidden by a block (owner, 8 Nov). */
const hiddenFrom = (em: EntityManager, user: User): Promise<number[]> => blocksIgnoringStaff(em, user.blockedUsers ?? []);

export const getConversations: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const { em } = postgres;
  ctx.status = Status.OK;
  ctx.body = { error: 0, conversations: await listConversations(em, user.userid, await hiddenFrom(em, user), getCurrentDateTime()) };
};

export const getConversation: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const { em } = postgres;
  const key = ConversationSchema.parse(ctx.request.body);
  const conversation = await readConversation(
    em,
    user.userid,
    { userid: key.with, thread: key.thread ?? 0, before: key.before },
    getCurrentDateTime(),
  );
  if (!conversation) {
    ctx.status = Status.NOT_FOUND;
    ctx.body = { error: "That conversation could not be found.", reason: "notFound" };
    return;
  }
  // An older page's badge counts from the save.
  if (!key.before && user.save) {
    await em.populate(user, ["save"], { fields: ["save.unreadmessages"] as never });
    user.save.unreadmessages = await countUnreadMessage(user.userid);
    await em.flush();
  }
  const blocked = (await hiddenFrom(em, user)).includes(key.with);
  const answerable =
    key.with === SUPPORT_SENDER
      ? await mayAnswerTeam(em, user.userid, key.thread ?? 0)
      : key.with !== SYSTEM_SENDER && !conversation.with.deleted && !blocked;
  ctx.status = Status.OK;
  ctx.body = { error: 0, conversation: { ...conversation, blocked: blocked ? 1 : 0, answerable: answerable ? 1 : 0 } };
};

const ReportSchema = z.object({ message: z.string().min(1).max(64) });

export const reportPlayerMessage: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const { em } = postgres;
  const parsed = ReportSchema.safeParse(ctx.request.body ?? {});
  const report = parsed.success ? await reportMessage(em, user.userid, parsed.data.message) : null;
  if (!report) {
    ctx.status = Status.NOT_FOUND;
    ctx.body = { error: "That message could not be reported.", reason: "notFound" };
    return;
  }
  const { reported, channel, text, stored, verified } = report;
  if (stored) void tellChatReport(em, { reporter: user.userid, reported, channel, text, verified });
  ctx.status = Status.OK;
  ctx.body = { error: 0, stored };
};

export const getAttacks: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const { em } = postgres;
  await em.populate(user, ["save"]);
  ctx.status = Status.OK;
  ctx.body = { error: 0, attacks: await listAttacks(em, user, getCurrentDateTime()) };
};
