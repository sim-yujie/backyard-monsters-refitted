import { loadOwnYard } from "@/api/base";
import { ApiError, NetworkError } from "@/api/http";
import { MapRoomChoice, mapRoomOf, primeOwnYard } from "@/game/maproom/mapRoute";
import type { Scene, SceneContext } from "../SceneManager";
import { SceneName } from "../sceneName";
import { bootButton, bootWindow, type BootWindow } from "./bootWindow";
import { dockArtUrl } from "@/ui/yard/dockArt";

/**
 * The door to "the map" when nothing on screen knows yet which one that is
 * (issue #162): from the yard's Map button, from a visit and from the end of
 * an attack. Sign-in no longer comes through here: it lands in the yard
 * (issue #172). It
 * loads the own yard, picks the map from it (`mapRoute.ts`) and hands the
 * load on, so the map it opens does not load the yard again.
 *
 * With no Map Room there is no map: the yard opens instead, where the Map
 * button explains how to get one. Never the Map Room 2 world, which is a
 * dead end for a player with no home cell in it.
 */

const OPENING_MAP = "Opening the map…";

/** The scene each map choice opens. */
export const sceneForMap = (choice: MapRoomChoice): string =>
  choice === MapRoomChoice.MAP_ROOM_2
    ? SceneName.MAP_ROOM_2
    : choice === MapRoomChoice.MAP_ROOM_1
      ? SceneName.MAP_ROOM_1
      : SceneName.YARD;

export class MapGateScene implements Scene {
  private window: BootWindow | null = null;
  private context: SceneContext | null = null;

  async enter(context: SceneContext): Promise<void> {
    this.context = context;
    // The map's door (batch 9): the painted map over a running bar.
    this.window = bootWindow({ title: "Map", words: OPENING_MAP, family: "win-mapgate",
      picture: dockArtUrl("modern", "map"),
    });
    context.overlay.content.append(this.window.wrapper);

    await this.open(this.window);
  }

  exit(): void {
    this.window?.panel.close();
    this.window = null;
    this.context = null;
  }

  private async open(window: BootWindow): Promise<void> {
    const context = this.context;
    if (!context) return;
    try {
      const save = await loadOwnYard({ screen: "map" });
      if (this.context !== context) return;
      primeOwnYard(save);
      context.goTo(sceneForMap(mapRoomOf(save)));
    } catch (caught) {
      if (this.context !== context) return;
      if (caught instanceof ApiError && caught.isAuthFailure) {
        context.goTo(SceneName.LOGIN);
        return;
      }
      window.failed(
        caught instanceof NetworkError ? "Could not reach the server." : "Could not load your yard.",
        bootButton("Try again", () => {
          window.working(OPENING_MAP);
          void this.open(window);
        }),
        bootButton("Go to your yard", () => context.goTo(SceneName.YARD), false),
      );
    }
  }
}
