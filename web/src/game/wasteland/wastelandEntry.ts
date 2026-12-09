import {
  callForHelp,
  claimKrampus,
  devWastelandAttack,
  wastelandState,
  type KrampusClaimReport,
  type WastelandState,
} from "@/api/wasteland";
import { ApiError } from "@/api/http";
import type { YardResponse } from "@/api/types";
import { WASTELAND_LOOKS, WastelandScreen, type WastelandLook } from "@/ui/wasteland/WastelandScreen";
import { yardName } from "./wastelandMap";

/**
 * Opens the Frozen Wasteland's map (from the Frozen Rift) and runs its
 * buttons. The attack's own start and landing are the fights'
 * (wasteland-fights, `POST /bm/wasteland/attack/start`); until that route
 * exists, a DEV build attacks through the server's stand-in
 * (`/bm/wasteland/dev/attack`), clearing the yard at once.
 */

/** The prototype look on show: `?wlook=a|b|c`, else the one kept, else `a` (round 2's recommended look). Gone once the owner picks. */
export const wastelandLook = (): WastelandLook => {
  try {
    const asked = new URLSearchParams(globalThis.location?.search ?? "").get("wlook");
    if (asked && (WASTELAND_LOOKS as readonly string[]).includes(asked)) {
      globalThis.localStorage?.setItem("bymr.wlook", asked);
      return asked as WastelandLook;
    }
    const kept = globalThis.localStorage?.getItem("bymr.wlook");
    if (kept && (WASTELAND_LOOKS as readonly string[]).includes(kept)) return kept as WastelandLook;
  } catch {
    // Storage blocked: the default.
  }
  return "a";
};

export interface WastelandEntryDeps {
  readonly modal: HTMLElement;
  readonly notice: (message: string) => void;
  /** The real attack, once the fights' route exists; left out, the DEV stand-in. */
  readonly attack?: (baseid: string, owner: number | null) => Promise<void>;
  readonly onClose?: () => void;
  /** The claim's answer, for the yard to show Krampus in its cage or Chamber at once. */
  readonly onClaimed?: (response: YardResponse<KrampusClaimReport>) => void;
}

const reason = (error: unknown): string =>
  error instanceof ApiError ? error.message || "That cannot be done right now." : "Could not reach the server.";

/** The screen open now, for the clip's hooks. */
let open: WastelandScreen | null = null;
export const openWastelandScreen = (): WastelandScreen | null => open;

export const openWasteland = (deps: WastelandEntryDeps, look: WastelandLook = wastelandLook()): WastelandScreen => {
  let owner: number | null = null;
  const load = async (who: number | null = owner): Promise<WastelandState | null> => {
    try {
      const state = await wastelandState(who ?? undefined);
      owner = who;
      return state;
    } catch (error) {
      deps.notice(reason(error));
      return null;
    }
  };
  const screen = new WastelandScreen(
    deps.modal,
    {
      attack: async (yard, mapOwner) => {
        try {
          if (deps.attack) {
            await deps.attack(yard.baseid, mapOwner);
            return;
          }
          if (!import.meta.env.DEV) {
            deps.notice("The Frozen Wasteland's fights are not ready yet.");
            return;
          }
          // DEV stand-in: the yard falls at once.
          const landed = await devWastelandAttack(yard.baseid, 100, mapOwner ?? undefined);
          deps.notice(landed.cleared ? `${yardName(yard)} cleared!` : `${yardName(yard)} attacked.`);
          const fresh = await load();
          if (fresh) screen.setState(fresh);
        } catch (error) {
          deps.notice(reason(error));
        }
      },
      callForHelp: async (baseid) => {
        try {
          await callForHelp(baseid);
          deps.notice(baseid ? "Your friends can see your call for help." : "Call for help ended.");
        } catch (error) {
          deps.notice(reason(error));
        }
        return load();
      },
      openFriend: (call) => load(call.userid),
      openOwn: () => load(null),
      claimKrampus: async () => {
        try {
          const response = await claimKrampus();
          deps.onClaimed?.(response);
          deps.notice(
            response.report.into === "chamber"
              ? "Krampus joins your yard! He waits frozen in your Champion Chamber."
              : "Krampus joins your yard! He is in your Champion Cage.",
          );
          const fresh = await load();
          if (fresh) screen.setState(fresh);
        } catch (error) {
          deps.notice(reason(error));
        }
      },
      onClose: () => {
        open = null;
        deps.onClose?.();
      },
    },
    look,
  );
  open = screen;
  void load(null).then((state) => {
    if (state) screen.setState(state);
    else screen.setStatus("Could not open the Frozen Wasteland. Try again in a moment.");
  });
  return screen;
};
