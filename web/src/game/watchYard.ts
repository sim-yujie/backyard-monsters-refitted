import { chatApi } from "@/api/chat";
import { get, post } from "@/api/http";
import type { ApiEnvelope } from "@/api/types";
import { WatchLink, type WatchLinkSocket, type WatchTicket } from "@/api/watchSocket";
import type { SceneFactory } from "@/app/SceneManager";
import { peekViewTarget, setViewTarget, type ViewTarget } from "@/game/attack/attackTarget";

/**
 * Player watch's live yard view (owner 12 Dec 2026, decision 12): the
 * dashboard's Live yard opens the game at `/?watchYard=<player id>`. For the
 * owner (the dashboard's `admin/me` answers), the game opens straight on
 * that player's main yard, read-only, exactly as any View yard does (no
 * lock, no cost, nothing the player sees), and opens it again a moment after
 * each of the player's actions or an attack on them, pushed on the watch's
 * socket (`api/watchSocket.ts`). For anyone else the address does nothing.
 *
 * Patch 11.4 (owner's small fix A, 12 Dec 2026): the link opens the yard
 * once. The game takes `watchYard` off the address as soon as it reads it
 * ({@link takeWatchYardParam}), so a reload or a restored tab opens the
 * player's own yard; and the watch stops the moment the watched yard is
 * left (Home, the Map, another yard, any other screen:
 * {@link withWatchYardLeave}), so it never pulls the owner back.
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

/** What {@link takeWatchYardParam} reads and changes: the page's address and history. */
export interface AddressBar {
  readonly location: Pick<Location, "pathname" | "search" | "hash">;
  readonly history: Pick<History, "replaceState" | "state">;
}

/**
 * The watched player's id in the address, or null, and `watchYard` taken off
 * the address (every other part kept) so the yard opens once: a reload or a
 * restored tab opens the player's own yard (patch 11.4).
 */
export const takeWatchYardParam = (
  bar: AddressBar | null = typeof location === "undefined" ? null : { location, history },
): number | null => {
  if (!bar) return null;
  const { location: at, history: past } = bar;
  const params = new URLSearchParams(at.search);
  if (!params.has("watchYard")) return null;
  const id = watchYardParam(at.search);
  params.delete("watchYard");
  const rest = params.toString();
  past.replaceState(past.state, "", `${at.pathname}${rest ? `?${rest}` : ""}${at.hash}`);
  return id;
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

/** The live watch running now: the yard target it set last, and its stop. */
let running: { target: ViewTarget; stop: () => void } | null = null;

/** Stops the live watch, if one runs: no more reloads, its socket closed. */
export const stopWatchYard = (): void => {
  const was = running;
  running = null;
  was?.stop();
};

/** Whether a live watch runs (tests). */
export const watchYardRunning = (): boolean => running !== null;

/**
 * A screen is opening: the watch goes on only when it is the yard scene
 * opening the target the watch itself set last (its first open or one of its
 * reloads). Home, the Map, another yard or any other screen stops it.
 *
 * @param yardScene - Whether the screen opening is the yard scene.
 * @param pending - The view target the yard scene will take.
 */
export const watchSceneOpening = (yardScene: boolean, pending: ViewTarget | null = peekViewTarget()): void => {
  if (!running) return;
  if (yardScene && pending !== null && pending === running.target) return;
  stopWatchYard();
};

/** A screen that stops the live watch when it opens on anything but the watched yard. */
export const withWatchYardLeave =
  (yardScene: boolean, factory: SceneFactory): SceneFactory =>
  () => {
    const scene = factory();
    const enter = scene.enter?.bind(scene);
    scene.enter = (context) => {
      watchSceneOpening(yardScene);
      return enter?.(context);
    };
    return scene;
  };

/** The watched yard's target, set for the yard scene's next load. */
const showYard = (yard: { baseid: string; name: string }): ViewTarget => {
  const target: ViewTarget = { baseid: yard.baseid, kind: "main", name: yard.name, attack: null, refusal: null };
  setViewTarget(target);
  return target;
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
  stopWatchYard();
  const first = showYard(yard);
  let last = 0;
  let timer = 0;
  const again = (): void => {
    if (timer) return;
    const wait = Math.max(RELOAD_DELAY_MS, last + RELOAD_GAP_MS - Date.now());
    timer = window.setTimeout(() => {
      timer = 0;
      last = Date.now();
      if (!running || running.stop !== stop) return;
      running.target = showYard(yard);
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
  const stop = (): void => {
    window.clearTimeout(timer);
    timer = 0;
    link.stop();
    if (running?.stop === stop) running = null;
  };
  running = { target: first, stop };
  return { stop };
};
