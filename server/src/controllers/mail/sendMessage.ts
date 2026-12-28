import { ZodError } from "zod";
import { Status } from "../../enums/StatusCodes.js";
import { TruceStatus } from "../../enums/TruceStatus.js";
import { MessageType } from "../../enums/MessageType.js";
import { User } from "../../database/models/user.model.js";
import type { KoaController } from "../../utils/KoaController.js";
import { devConfig } from "../../config/GameConfig.js";
import { SendMessageSchema } from "./zod/SendMessageSchema.js";
import { postgres } from "../../server.js";
import { Message } from "../../database/models/message.model.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { findOrCreateThread } from "../../services/mail/findOrCreateThread.js";
import { countUnreadMessage } from "../../services/mail/countUnreadMessage.js";
import { handleTruceRequest } from "../../services/mail/handleTruceRequest.js";
import { handleTruceResponse } from "../../services/mail/handleTruceResponse.js";
import { handleInviteRequest, type InviteMessageFields } from "../../services/mail/handleInviteRequest.js";
import { handleInviteRevoke } from "../../services/mail/handleInviteRevoke.js";
import { mailboxErr } from "../../errors/errors.js";
import { logger } from "../../utils/logger.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { isServerSender, SUPPORT_SENDER } from "../../services/mail/systemSender.js";
import { reopenAnsweredReport } from "../../services/admin/bugReportsAdmin.js";
import { mayAnswerTeam } from "../../services/mail/teamThreads.js";
import { isMailModerator, isMailStaff, logModConversation, modNewThreadRefusal } from "../../services/mail/modMail.js";
import { nudgeMail } from "../../services/mail/mailNudge.js";
import { signalMail } from "../../services/radio/signal.js";

/**
 * Controller to send message
 *
 * - request body with threadid 0 means it will create a new thread (via Compose / Message in Map Room)
 * - a thread starter will have correct request body for targetid
 * - another reply on a thread will always have request body for targetid set as current user,
 * so it need to be changed by getting up on the correct targetid when saved to DB
 *
 * For trucerequest: creates a Truce record and links it to the thread.
 * For truceaccept/trucereject: updates the Truce record and thread state.
 * For migraterequest: an invitation to move onto the sender's outpost `baseid`
 * (#205), checked (`handleInviteRequest`) and stored on the message itself.
 * For migraterevoke: withdraws the thread's invitation, and says so in it.
 * A truce or invitation refusal (one already waiting, a request no longer open)
 * keeps its own error rather than the generic mailbox one.
 * To "The game team" (`SUPPORT_SENDER`): only a plain reply, and only in the
 * thread of one of the player's own bug reports (`mayAnswerTeam`); it waits
 * there for the owner's dashboard, and opens a closed report again
 * (`reopenAnsweredReport`). Nobody can start a thread to the game.
 * A sender on the chat moderators list (`services/mail/modMail.ts`, read
 * afresh on every send) has every mail copied into the owner's "Moderator
 * mail" log, and a cap on new conversations; nothing a client sends can
 * claim that. The player's side of a moderator's conversation is logged too
 * (`logModConversation`). The recipient's game is told at once (`nudgeMail`).
 *
 * @param {Context} ctx - The Koa context object, which includes the request body.
 * @returns {Promise<void>} - A promise that resolves when the controller is complete.
 * @throws {Error} - Throws an error if the request body is missing required fields or if logging fails.
 */
/** The soft refusal for a message the game cannot take. */
const CANNOT_ANSWER = "This message cannot be answered.";

export const sendMessage: KoaController = async (ctx) => {
  try {
    const { userid, blockedUsers }: User = ctx.authUser;
    const message = SendMessageSchema.parse(ctx.request.body);

    const isAllowedToSend = devConfig.allowedMessageType[message.type];

    if (!isAllowedToSend) {
      ctx.status = Status.OK;
      ctx.body = { error: 1, message: "Message type disabled on server" };
      return;
    }

    // Profanity filter
    const { sharedWordFilter } = await import("../../services/chat/badWords.js");
    const filter = sharedWordFilter();
    const filteredSubject = filter.clean(message.subject);
    const filteredMessage = filter.clean(message.message);

    const { threadid, targetid } = message;
    if (!(threadid > 0) && isServerSender(targetid)) {
      ctx.status = Status.OK;
      ctx.body = { error: 1, message: CANNOT_ANSWER };
      return;
    }
    // Read from the list now, never from the request: a client cannot claim it.
    const moderator = await isMailModerator(postgres.em, userid);
    const newThread = !(threadid > 0);
    if (moderator && newThread) {
      const refusal = await modNewThreadRefusal(postgres.em, userid);
      if (refusal) {
        ctx.status = Status.TOO_MANY_REQUESTS;
        ctx.body = { error: refusal, message: refusal, reason: "rateLimited" };
        return;
      }
    }

    const thread = await findOrCreateThread(threadid, targetid, userid);

    const isSender = thread.userid === userid;
    const messageTargetId = isSender ? thread.targetid : thread.userid;

    if (messageTargetId === SUPPORT_SENDER) {
      const answerable =
        message.type === MessageType.MESSAGE && (await mayAnswerTeam(postgres.em, userid, thread.threadid));
      if (!answerable) {
        ctx.status = Status.OK;
        ctx.body = { error: 1, message: CANNOT_ANSWER };
        return;
      }
      const answer = postgres.em.create(Message, {
        threadid: thread.threadid,
        userid,
        targetid: SUPPORT_SENDER,
        messagetype: MessageType.MESSAGE,
        userUnread: 0,
        targetUnread: 1,
        subject: filteredSubject,
        message: filteredMessage,
        updatetime: getCurrentDateTime(),
      });
      thread.messagecount++;
      thread.lastMessage = answer;
      postgres.em.persist(thread);
      await postgres.em.flush();
      logger.info(`Mail: player ${userid} answered the game team in thread ${thread.threadid}`);
      // The answer is saved: a problem here must not make the player send it twice.
      await reopenAnsweredReport(postgres.em, userid, thread.threadid).catch((err: unknown) =>
        logger.error(`Mail: the report of thread ${thread.threadid} was not opened again: ${String(err)}`)
      );
      ctx.status = Status.OK;
      ctx.body = { error: 0, messageid: 0, threadid: thread.threadid };
      return;
    }

    const recipient = await postgres.em.findOne(
      User,
      { userid: messageTargetId },
      { populate: ["save"], fields: ["username", "blockedUsers", "save.unreadmessages"] }
    );

    if (!recipient || !recipient.save) {
      ctx.status = Status.OK;
      ctx.body = { error: 1 };
      return;
    }

    // Check if either user has blocked the other. Blocks do not apply to
    // moderators or admins on either side (owner, 8 Nov).
    const blocked = blockedUsers.includes(messageTargetId) || recipient.blockedUsers.includes(userid);
    const staff = blocked && (moderator || (await isMailStaff(postgres.em, userid)) || (await isMailStaff(postgres.em, messageTargetId)));
    if (blocked && !staff) {
      ctx.status = Status.OK;
      ctx.body = { error: 1, message: "Cannot send message to this user" };
      return;
    }

    // An invitation's outpost and where it is (#205), stored on its message.
    let invite: InviteMessageFields | null = null;

    switch (message.type) {
      case MessageType.TRUCE_REQUEST: {
        // Asked too soon after a rejection (#203): the soft refusal says when they may ask again.
        const refusal = await handleTruceRequest(userid, messageTargetId, thread);
        if (refusal) {
          ctx.status = Status.OK;
          ctx.body = refusal;
          return;
        }
        break;
      }

      case MessageType.TRUCE_ACCEPT:
        await handleTruceResponse(userid, thread, TruceStatus.ACCEPTED);
        break;
        
      case MessageType.TRUCE_REJECT:
        await handleTruceResponse(userid, thread, TruceStatus.REJECTED);
        break;

      case MessageType.MIGRATE_REQUEST: {
        const outcome = await handleInviteRequest(
          userid,
          messageTargetId,
          message.baseid,
          getCurrentDateTime(),
          { hostpayment: message.hostpayment, hostprice: message.hostprice }
        );
        if ("refusal" in outcome) {
          ctx.status = Status.OK;
          ctx.body = outcome.refusal;
          return;
        }
        invite = outcome.fields;
        break;
      }

      case MessageType.MIGRATE_REVOKE:
        await handleInviteRevoke(userid, thread, getCurrentDateTime());
        break;
    }

    const newMessage = postgres.em.create(Message, {
      threadid: thread.threadid,
      userid,
      targetid: messageTargetId,
      messagetype: message.type,
      userUnread: 0,
      targetUnread: 1,
      subject: filteredSubject,
      message: filteredMessage,
      updatetime: getCurrentDateTime(),
      ...invite,
    });

    thread.messagecount++;
    thread.lastMessage = newMessage;
    postgres.em.persist(thread);
    await postgres.em.flush();

    const count = await countUnreadMessage(messageTargetId);

    recipient.save.unreadmessages = count;
    postgres.em.persist(recipient);
    await postgres.em.flush();

    await logModConversation(postgres.em, {
      threadid: thread.threadid,
      newThread,
      senderId: userid,
      senderName: ctx.authUser.username ?? `Player ${userid}`,
      recipientId: messageTargetId,
      recipientName: recipient.username ?? `Player ${messageTargetId}`,
      senderIsModerator: moderator,
      messagetype: message.type,
      subject: filteredSubject,
      message: filteredMessage,
      written: filteredMessage !== message.message || filteredSubject !== message.subject
        ? `${message.subject} | ${message.message}`
        : null,
    });
    nudgeMail(messageTargetId);
    // The Radio Tower's alert on Discord: only who wrote (`services/radio/signal.ts`).
    await signalMail(postgres.em.fork(), messageTargetId, { from: ctx.authUser.username ?? `Player ${userid}` }, getCurrentDateTime());

    ctx.status = Status.OK;
    ctx.body = {
      error: 0,
      messageid: 0,
      threadid: thread.threadid,
    };
  } catch (err) {
    // A refusal that already says why (a truce already waiting, #203) goes out as it is.
    if (err instanceof ClientSafeError) throw err;
    // A body that fails its schema answers 400 globally (issue #224).
    if (err instanceof ZodError) throw err;
    logger.error(`Error sending message: ${err}`);
    throw mailboxErr();
  }
};
