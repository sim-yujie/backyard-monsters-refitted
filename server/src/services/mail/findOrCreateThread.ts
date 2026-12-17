import { mailboxErr } from "../../errors/errors.js";
import { Thread } from "../../database/models/thread.model.js";
import { postgres } from "../../server.js";
import { nextThreadId } from "./nextThreadId.js";

/**
 * Find an existing thread by ID and user, or create a new one if no valid ID is given.
 *
 * @param {number} threadId - ID of the thread to find (0 to create a new thread).
 * @param {number} userId - The requesting user ID.
 * @param {number} targetId - The other participant's user ID.
 * @returns {Promise<Thread>} - A found or newly created Thread entity.
 */
export const findOrCreateThread = async (threadId: number, targetId: number, userId: number) => {
  // First, we attempt to find an existing thread
  if (threadId > 0) {
    const thread = await postgres.em.findOne(Thread, {
      threadid: threadId,
      $or: [{ userid: userId }, { targetid: userId }],
    });

    if (!thread) throw mailboxErr();
    
    return thread;
  }

  // Otherwise, create a new thread, numbered by its sequence (`nextThreadId.ts`)
  const newThread = new Thread();
  newThread.userid = userId;
  newThread.targetid = targetId;
  newThread.threadid = await nextThreadId(postgres.em);
  newThread.messagecount = 0;

  postgres.em.persist(newThread);
  await postgres.em.flush();
  return newThread;
};
