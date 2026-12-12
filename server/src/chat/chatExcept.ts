/**
 * The chat transport's "not for this member" mark (`chatTransport.ts`), in a
 * module of its own so the Telegram bridge can read published lines without
 * loading the transport.
 *
 * Marks a payload as not for one member (the chat filter's sender, who was
 * sent their own copy directly). The mark is taken off in `fanOut`
 * before anything is sent, so no client ever sees it.
 */
const EXCEPT_MARK = "~except:";

export const wrapExcept = (payload: string, userId: number): string => `${EXCEPT_MARK}${userId}~${payload}`;

export const unwrapExcept = (payload: string): { except: number | null; body: string } => {
  if (!payload.startsWith(EXCEPT_MARK)) return { except: null, body: payload };
  const end = payload.indexOf("~", EXCEPT_MARK.length);
  if (end < 0) return { except: null, body: payload };
  const except = Number(payload.slice(EXCEPT_MARK.length, end));
  return { except: Number.isSafeInteger(except) ? except : null, body: payload.slice(end + 1) };
};
