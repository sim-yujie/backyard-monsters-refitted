import { saveClassicLook, savedClassicLook, setClassicLook } from "./classicLook";

/**
 * The Style (Modern or Classic) kept on the player's account (report 141,
 * owner 29 Dec 2026: "Save it on the account"), so it follows them to every
 * device and comes back when a browser clears its site data.
 *
 * The sign-in answer carries the account's style (`lookStyle`) and
 * {@link adoptAccountStyle} takes it before the first yard is drawn. The
 * browser's own copy wins only while the account does not know better:
 *
 * - a style picked here that has not reached the server yet ({@link UNSENT_KEY});
 * - an account with no style yet;
 * - Classic picked in this browser before styles were kept on accounts: until
 *   then the account only held the style of the device last used.
 *
 * In each case it stays marked unsent until `app/lookReport.ts` has sent it.
 */

/** The player number whose style, picked in this browser, still has to reach the server. */
export const UNSENT_KEY = "bymr.look.unsent";
/** "1" once this browser has taken part in keeping the style on the account. */
export const SHARED_KEY = "bymr.look.shared";

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const quietly = (run: () => void): void => {
  try {
    run();
  } catch {
    // Site data blocked: the style holds for this page.
  }
};

/** Marks the style saved in this browser as `account`'s pick, to be sent. */
export const noteStylePicked = (account: number, store: Storage | null = storage()): void =>
  quietly(() => {
    store?.setItem(UNSENT_KEY, String(account));
    store?.setItem(SHARED_KEY, "1");
  });

/** Whether `account` has a pick in this browser the server has not confirmed. */
export const styleUnsent = (account: number, store: Storage | null = storage()): boolean => {
  try {
    return store?.getItem(UNSENT_KEY) === String(account);
  } catch {
    return false;
  }
};

/** The server has `account`'s style; a newer pick made meanwhile (`sent` is no longer the saved one) stays marked. */
export const noteStyleSent = (account: number, sent: "modern" | "classic", store: Storage | null = storage()): void =>
  quietly(() => {
    if (styleUnsent(account, store) && savedClassicLook(store) === (sent === "classic")) store?.removeItem(UNSENT_KEY);
  });

/** Takes the account's style at sign-in, before anything is drawn in it. */
export const adoptAccountStyle = (account: number, style: unknown, store: Storage | null = storage()): void => {
  if (styleUnsent(account, store)) return;
  const here = savedClassicLook(store);
  let shared = false;
  quietly(() => {
    shared = store?.getItem(SHARED_KEY) === "1";
  });
  if ((style !== "modern" && style !== "classic") || (!shared && here)) {
    // An older server says nothing at all: leave everything as it is.
    if (style !== undefined) noteStylePicked(account, store);
    return;
  }
  const classic = style === "classic";
  if (here !== classic) saveClassicLook(classic, store);
  quietly(() => store?.setItem(SHARED_KEY, "1"));
  setClassicLook(classic);
};
