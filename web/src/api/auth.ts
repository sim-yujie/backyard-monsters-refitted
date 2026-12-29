import { adoptAccountStyle } from "@/game/accountStyle";
import { SESSION_STORAGE_KEY } from "@/config";
import { ApiError, get, getAuthToken, post, setAuthToken } from "./http";
import { forgetCoinBalance } from "@/game/eventCoins";
import {
  SessionType,
  type LoginRequest,
  type LoginResponse,
  type RegisterRequest,
  type RegisterResponse,
  type Session,
  type SignUpOptionsResponse,
} from "./types";

/**
 * Login. Route and fields from docs/server-api.md §Auth:
 * POST /api/:apiVersion/player/getinfo, validated by UserLoginSchema — either
 * `email` + `password`, or `token` for re-login with a JWT the server already
 * minted. `sessionType` defaults to "game"; a game session and a launcher
 * session are tracked separately, so logging in here does not evict a website
 * session. No field on this route is a JSON string.
 */
const LOGIN_PATH = "/api/:apiVersion/player/getinfo";

/**
 * Sign-up (issue #213): POST /api/:apiVersion/player/register, validated by
 * UserRegistrationSchema against the shared account rules
 * (`game/account/rules/accountRules.ts`), plus the word filter on the username,
 * the Turnstile bot check (`turnstileToken`, when the server has a secret key)
 * and `termsAccepted`, which the server stamps. It creates the account only; the
 * yard is built on the first `/base/load`, and the route mints no token, so a
 * sign-in follows. Refusals carry `errorDetails.data.reason`: "invalidAccount"
 * (with `field`), "usernameTaken", "emailTaken", "botCheckFailed" or
 * "botCheckUnavailable". The route is rate limited
 * per IP and answers 429 with a plain `{ error }` body.
 */
const REGISTER_PATH = "/api/:apiVersion/player/register";

/**
 * What the sign-up form may offer (issue #217): GET
 * /api/:apiVersion/player/signupoptions, no sign-in needed. `sandboxStart` is
 * true when the server has DEV_SANDBOX on, never in production.
 */
const SIGN_UP_OPTIONS_PATH = "/api/:apiVersion/player/signupoptions";

let current: Session | null = null;

/**
 * The map bookmark blob from the last successful login.
 *
 * There is no endpoint that reads bookmarks back: `savebookmarks` only writes,
 * and the list is returned on the login response and nowhere else. Every route
 * into the map runs through a login or a token re-login first (BootScene), so
 * holding it here is enough and nothing has to re-authenticate to read it.
 */
let lastBookmarks: unknown = undefined;

/** The active session, or null when signed out. */
export const getSession = (): Session | null => current;

/** The raw bookmark blob the server last sent. Decode it with api/bookmarks.ts. */
export const getStoredBookmarks = (): unknown => lastBookmarks;

/**
 * Replaces the held blob after the list changed in this tab.
 *
 * The login response is the only read, so without this every new Map Room 2
 * screen (one is made on each visit) would start from the list as it was at
 * sign-in: bookmarks added since would vanish until a reload, and the next
 * save would overwrite them on the server (game/maproom/Bookmarks.ts).
 */
export const setStoredBookmarks = (blob: unknown): void => {
  lastBookmarks = blob;
};

const remember = (session: Session): Session => {
  current = session;
  setAuthToken(session.token);
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Private browsing or a full quota. The in-memory session still works.
  }
  return session;
};

const toSession = (response: LoginResponse, sessionType: SessionType): Session => ({
  token: response.token,
  userId: response.userId,
  username: response.username ?? null,
  picSquare: response.pic_square ?? null,
  sessionType,
});

/** Signs in with an email and password. */
export const login = async (
  email: string,
  password: string,
  sessionType: SessionType = SessionType.GAME,
): Promise<Session> => {
  const body: LoginRequest = { email, password, sessionType };
  const response = await post<LoginResponse>(LOGIN_PATH, { ...body });
  lastBookmarks = response.bookmarks;
  adoptAccountStyle(response.userId, response.lookStyle);
  return remember(toSession(response, sessionType));
};

/** Creates an account. Sign in with {@link login} afterwards. */
export const register = async (request: RegisterRequest): Promise<RegisterResponse> =>
  post<RegisterResponse>(REGISTER_PATH, { ...request });

/**
 * Whether the server offers the dev-only test yard at sign-up (issue #217).
 * Any failure, an older server without the route included, counts as no.
 */
export const fetchSignUpOptions = async (): Promise<{ sandboxStart: boolean }> => {
  try {
    const response = await get<SignUpOptionsResponse>(SIGN_UP_OPTIONS_PATH);
    return { sandboxStart: response.sandboxStart === true };
  } catch {
    return { sandboxStart: false };
  }
};

/**
 * Re-authenticates with a stored token.
 *
 * The server keeps exactly one valid token per account and session type in
 * Redis, so a structurally valid but superseded JWT is rejected. That makes
 * this the only safe way to check a restored session: the token has to be
 * handed back to the login route, not merely decoded here.
 */
export const loginWithToken = async (
  token: string,
  sessionType: SessionType = SessionType.GAME,
): Promise<Session> => {
  const body: LoginRequest = { token, sessionType };
  const response = await post<LoginResponse>(LOGIN_PATH, { ...body });
  lastBookmarks = response.bookmarks;
  adoptAccountStyle(response.userId, response.lookStyle);
  // The route mints a fresh token, so prefer the new one over the one sent.
  return remember(toSession(response, sessionType));
};

/**
 * Records a new `pic_square` on the active session (issue #175), after the
 * server has stored it, so what reads the session next sees the new avatar.
 */
export const setSessionPicSquare = (picSquare: string): void => {
  if (current) remember({ ...current, picSquare });
};

/** Records a new username on the active session, after the server has stored it. */
export const setSessionUsername = (username: string): void => {
  if (current) remember({ ...current, username });
};

/** Reads a session off localStorage without contacting the server. */
export const restoreStoredSession = (): Session | null => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (typeof parsed.token !== "string" || typeof parsed.userId !== "number") return null;

    current = {
      token: parsed.token,
      userId: parsed.userId,
      username: parsed.username ?? null,
      picSquare: typeof parsed.picSquare === "string" ? parsed.picSquare : null,
      sessionType: parsed.sessionType ?? SessionType.GAME,
    };
    setAuthToken(current.token);
    return current;
  } catch {
    return null;
  }
};

/**
 * Puts the session aside without ending it: the maintenance switch's cut-off
 * (`app/maintenanceWatch.ts`). Nothing in this tab uses the token any more,
 * but the saved copy stays, so once the owner turns maintenance off the
 * sign-in screen's "Try again" (or the next start) comes back in without the
 * password. The server keeps the session too.
 */
export const pauseSession = (): void => {
  current = null;
  lastBookmarks = undefined;
  setAuthToken(null);
  forgetCoinBalance();
};

/**
 * Signs out on the server: POST /api/:apiVersion/player/logout with the
 * session's token, which the server then drops, so a copy of the token stops
 * working at once (security audit 2026-10-29, L4).
 */
const LOGOUT_PATH = "/api/:apiVersion/player/logout";

/**
 * Clears the session locally and asks the server to end it.
 *
 * The server call is best effort and not waited for: the player is signed
 * out here whether or not it arrives, and a token it misses still ends at
 * the next sign-in or when it expires.
 */
export const logout = (): void => {
  const token = current?.token ?? getAuthToken();
  if (token) void post(LOGOUT_PATH, {}, { token, keepalive: true }).catch(() => undefined);

  current = null;
  lastBookmarks = undefined;
  setAuthToken(null);
  forgetCoinBalance();
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Nothing to clean up if storage is unavailable.
  }
};

/**
 * Forgot password: POST /api/:apiVersion/player/forgotPassword, `email`. The
 * server gives every well-formed request the same answer whether or not an
 * account has the email (issue #317), then emails a link to
 * `/reset-password?token=...` (to the server log in a dev sandbox).
 */
const FORGOT_PASSWORD_PATH = "/api/:apiVersion/player/forgotPassword";

/**
 * Sets a new password from a reset link: POST /api/:apiVersion/player/reset-password,
 * `token` + `password`. It signs the account out everywhere (issue #318).
 */
const RESET_PASSWORD_PATH = "/api/:apiVersion/player/reset-password";

/** Reads the server's `{ message }` off a refusal that has no `error` field. */
const refusalMessage = (caught: unknown): never => {
  if (caught instanceof ApiError) {
    const body = caught.body as { message?: unknown } | undefined;
    if (typeof body?.message === "string") throw new ApiError(body.message, { status: caught.status, body });
  }
  throw caught;
};

/** Asks for a reset link to be sent. Resolves with the server's one answer. */
export const requestPasswordReset = async (email: string): Promise<string> => {
  try {
    const response = await post<{ message?: string }>(FORGOT_PASSWORD_PATH, { email });
    return response.message ?? "If an account uses that email, a link to reset its password is on its way.";
  } catch (caught) {
    return refusalMessage(caught);
  }
};

/** Stores the new password. The player signs in with it afterwards. */
export const resetPassword = async (token: string, password: string): Promise<void> => {
  try {
    await post(RESET_PASSWORD_PATH, { token, password });
  } catch (caught) {
    refusalMessage(caught);
  }
};
