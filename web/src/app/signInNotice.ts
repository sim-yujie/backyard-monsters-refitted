/**
 * Words for the next sign-in screen, left by whatever signed the player out
 * (a ban from the game team, a lost sign-in; `App.ts`). Taken once, unless
 * set with `while`: then every sign-in screen shows them for as long as it
 * holds (a lost sign-in's words, which a late refusal opening the sign-in
 * screen a second time must not wipe), and they go once it stops holding.
 */

let pending: { text: string; while?: () => boolean } | null = null;

export const setSignInNotice = (text: string, options: { while?: () => boolean } = {}): void => {
  pending = { text, ...(options.while && { while: options.while }) };
};

export const takeSignInNotice = (): string | null => {
  const notice = pending;
  if (!notice) return null;
  if (notice.while?.()) return notice.text;
  pending = null;
  return notice.while ? null : notice.text;
};
