import { chatApi } from "@/api/chat";
import { get, post } from "@/api/http";
import type { ApiEnvelope } from "@/api/types";
import { WatchLink, type WatchLinkSocket, type WatchTicket } from "@/api/watchSocket";
import { setViewTarget } from "@/game/attack/attackTarget";

/**
 * Player watch's live yard view (owner 12 Dec 2026, decision 12): the
 * dashboard's Live yard opens the game at `/?watchYard=<player id>`. For the
 * owner (the dashboard's `admin/me` answers), the game opens straight on
 * that player's main yard, read-only, exactly as any View yard does (no
 * lock, no cost, nothing the player sees), and opens it again a moment after
 * each of the player's actions or an attack on them, pushed on the watch's
 * socket (`api/watchSocket.ts`). For anyone else the address does nothing.
 */

/** The yard is opened again at most this often (a burst of actions reloads once). */
export const RELOAD_GAP_MS = 4_000;
/** And this long after the last action, so the action's answer is written first. */
export const RELOAD_DELAY_MS = 800;

/** The watched player's id in the address, or null. */
export const watchYardParam = (search: string = typeof location === "undefined" ? "" : location.search): number | null => {
  const raw = new URLSearchParams(search).get("watchYard");
  const id = Number(raw);
  return raw && /^\d{1,9}$/.test(raw) && Number.isSafeInteger(id) && id > 0 ? id : null;
};

export interface WatchYardDeps {
  isOwner(): Promise<boolean>;
  yardOf(userid: number): Promise<{ baseid: string; name: string } | null>;
  ticket(userid: number): Promise<WatchTicket>;
  /** The socket (tests); the browser's by default. */
  socket?: (url: string) => WatchLinkSocket;
}

const defaultDeps: WatchYardDeps = {
  isOwner: async () => {
    try {
      await get<ApiEnvelope>("/api/:apiVersion/admin/me");
      return true;
    } catch {
      return false;
    }
  },
  yardOf: (userid) => chatApi.yardOf(userid),
  ticket: (userid) => post<ApiEnvelope & WatchTicket>("/api/:apiVersion/admin/watch/ticket", { userid }),
};

/** The watched yard's target, set for the yard scene's next load. */
const showYard = (yard: { baseid: string; name: string }): void => {
  setViewTarget({ baseid: yard.baseid, kind: "main", name: yard.name, attack: null, refusal: null });
};

/**
 * Sets the watched player's main yard as the next yard to open and starts
 * its live reloads; `reload` goes to the yard scene. Returns false (nothing
 * set) for a player who is not the owner, or a yard that cannot be found.
 */
export const openWatchYard = async (
  userid: number,
  reload: () => void,
  deps: WatchYardDeps = defaultDeps,
): Promise<{ stop: () => void } | null> => {
  if (!(await deps.isOwner())) return null;
  const yard = await deps.yardOf(userid).catch(() => null);
  if (!yard) return null;
  showYard(yard);
  let last = 0;
  let timer = 0;
  const again = (): void => {
    if (timer) return;
    const wait = Math.max(RELOAD_DELAY_MS, last + RELOAD_GAP_MS - Date.now());
    timer = window.setTimeout(() => {
      timer = 0;
      last = Date.now();
      showYard(yard);
      reload();
    }, wait);
  };
  const link = new WatchLink({
    userid,
    ticket: () => deps.ticket(userid),
    onEvent: again,
    ...(deps.socket && { socket: deps.socket }),
  });
  link.start();
  return {
    stop: () => {
      window.clearTimeout(timer);
      link.stop();
    },
  };
};
