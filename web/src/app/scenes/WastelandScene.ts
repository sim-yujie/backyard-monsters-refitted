import { Assets, ColorMatrixFilter, Container, Sprite, Texture, TilingSprite } from "pixi.js";
import { loadOwnYard } from "@/api/base";
import { ApiError } from "@/api/http";
import type { BaseLoadResponse } from "@/api/types";
import { callForHelp, claimKrampus, wastelandState, type WastelandState, type WastelandYard } from "@/api/wasteland";
import { artUrl } from "@/artUrl";
import { setAttackTarget } from "@/game/attack/attackTarget";
import { Camera } from "@/game/Camera";
import { classicLook } from "@/game/classicLook";
import {
  ROOM_CONCEPT,
  ROOM_WORLD,
  ROOM_WORLD_SCALE,
  markerKind,
  roomConceptId,
  roomFlakeBox,
  roomSpot,
  type RoomConcept,
} from "@/game/wasteland/roomConcepts";
import { takeRoomEntry } from "@/game/wasteland/roomEntry";
import { wastelandAttacker } from "@/game/wasteland/wastelandAttack";
import { SNOWFLAKE_LAYOUTS } from "@/game/wasteland/wastelandMap";
import { WastelandRoomHud } from "@/ui/wasteland/WastelandRoomHud";
import type { Scene, SceneContext } from "../SceneManager";
import { SceneName } from "../sceneName";

/**
 * The Frozen Wasteland's MAP ROOM (Frostmaw's Christmas event), a full-screen
 * scene of its own, opened by tapping the Frostmaw portal north of the yard
 * (`game/yard/plugins/frozenRift.ts`) as the Map Room opens from the yard's
 * Map button; its Yard button goes home. Owner, 9 Dec 2026: "can't it spawn a
 * proper map room rather than a panel? ... They don't look like a game asset
 * but like some kid doodled."
 *
 * The world is a painted landscape laid out as the snowflake
 * (`game/wasteland/roomConcepts.ts`), each of the 43 yards a painted camp on
 * its clearing, toned by its status; drag and pinch or wheel to pan and zoom
 * (the yard's `Camera`); a tap picks the nearest yard and opens its card
 * (`ui/wasteland/WastelandRoomHud.ts`), whose Attack starts the real
 * Wasteland attack (`wastelandAttack.ts`). ROUND 3: three concepts behind
 * `?wroom=a|b|c`, rough on purpose, for the owner's pick.
 */

/** Pointer travel in CSS px above which a press is a drag, not a tap. */
const DRAG_SLOP = 6;
/** The smallest a camp is drawn on screen, CSS px tall, however far out the camera is. */
const MIN_MARKER_PX = 30;
/** Space kept for the top window and the docks when fitting the snowflake, CSS px. */
const FIT_TOP = 84;
const FIT_BOTTOM = 92;

/** How a status tones a camp: the camp itself always shows, dimmer and colder the further it is from attackable. */
const STATUS_TINT: Readonly<Record<WastelandYard["status"], number>> = {
  open: 0xffffff,
  cleared: 0xc9d2dc,
  locked: 0x7d8796,
  waiting: 0x5d6b80,
};

interface Marker {
  readonly yard: WastelandYard;
  readonly root: Container;
  readonly camp: Sprite;
  readonly glow: Sprite;
  readonly flag: Sprite;
  /** World px: the spot (the camp's foot) and the camp's full height. */
  readonly spot: { readonly x: number; readonly y: number };
  readonly height: number;
}

const reason = (error: unknown): string =>
  error instanceof ApiError ? error.message || "That cannot be done right now." : "Could not reach the server.";

const loadTexture = async (path: string): Promise<Texture | null> => {
  try {
    return await Assets.load<Texture>(artUrl(path));
  } catch (error) {
    console.error("Frozen Wasteland art did not load:", path, error);
    return null;
  }
};

export class WastelandScene implements Scene {
  private context: SceneContext | null = null;
  private concept: RoomConcept = ROOM_CONCEPT.a;
  private readonly world = new Container();
  private readonly marks = new Container();
  private readonly markers = new Map<string, Marker>();
  private camera: Camera | null = null;
  private hud: WastelandRoomHud | null = null;
  private state: WastelandState | null = null;
  private owner: number | null = null;
  private save: BaseLoadResponse | null = null;
  private textures = new Map<string, Texture>();
  private clock = 0;
  private press: { x: number; y: number } | null = null;

  async enter(context: SceneContext): Promise<void> {
    this.context = context;
    this.concept = ROOM_CONCEPT[roomConceptId()];
    const entry = takeRoomEntry();
    this.save = entry?.save ?? null;
    this.owner = entry?.owner ?? null;

    // The world: the colour round the painting, the painting, the camps.
    const surround = new Sprite(Texture.WHITE);
    surround.tint = this.concept.surround;
    surround.position.set(-ROOM_WORLD.width * 2, -ROOM_WORLD.height * 3);
    surround.width = ROOM_WORLD.width * 5;
    surround.height = ROOM_WORLD.height * 7;
    this.world.addChild(surround, this.marks);
    if (classicLook()) {
      // ROUGH Classic: the Modern paintings graded dustier and darker, as the Flash art is (a real Classic paint is next round's).
      const grade = new ColorMatrixFilter();
      grade.saturate(-0.35, false);
      grade.brightness(0.86, true);
      grade.sepia(true);
      grade.alpha = 0.55;
      const dim = new ColorMatrixFilter();
      dim.brightness(0.9, false);
      this.world.filters = [grade, dim];
    }
    context.stage.addChild(this.world);

    const camera = new Camera({ minZoom: 0.05, maxZoom: 1, zoom: 0.3, bounds: { width: ROOM_WORLD.width, height: ROOM_WORLD.height } });
    camera.resize(context.width, context.height);
    camera.attach(context.canvas);
    this.camera = camera;
    this.fit();

    this.hud = new WastelandRoomHud(
      context.overlay.content,
      {
        back: () => context.goTo(SceneName.YARD),
        attack: (yard, owner) => this.attack(yard, owner),
        callForHelp: async (baseid) => {
          try {
            await callForHelp(baseid);
            this.hud?.notice(baseid ? "Your friends can see your call for help." : "Call for help ended.");
          } catch (error) {
            this.hud?.notice(reason(error));
          }
          return this.load(this.owner);
        },
        openFriend: (call) => this.load(call.userid),
        openOwn: () => this.load(null),
        claimKrampus: async () => {
          try {
            await claimKrampus();
            this.hud?.notice("Krampus joins your yard!");
            await this.refresh();
          } catch (error) {
            this.hud?.notice(reason(error));
          }
        },
        select: (baseid) => this.pick(baseid),
        zoom: (factor) => camera.zoomBy(factor, { x: context.width / 2, y: context.height / 2 }),
      },
      this.concept,
    );
    if (entry?.notice) this.hud.notice(entry.notice);

    context.canvas.addEventListener("pointerdown", this.onDown);
    context.canvas.addEventListener("pointerup", this.onUp);

    if (import.meta.env.DEV) {
      // For the clips: pick a yard, zoom about the middle.
      (globalThis as Record<string, unknown>)["__wastelandRoom"] = {
        pick: (baseid: string | null) => this.pick(baseid),
        zoom: (factor: number) => camera.zoomBy(factor, { x: context.width / 2, y: context.height / 2 }),
        focus: (baseid: string) => {
          const marker = this.markers.get(baseid);
          if (marker) camera.centreOn({ x: marker.spot.x, y: marker.spot.y - marker.height * 0.4 });
        },
        screenOf: (baseid: string) => {
          const marker = this.markers.get(baseid);
          return marker ? camera.worldToScreen({ x: marker.spot.x, y: marker.spot.y - marker.height * 0.4 }) : null;
        },
        fit: () => this.fit(),
      };
    }

    await Promise.all([this.paint(), this.refresh()]);
  }

  exit(): void {
    const context = this.context;
    context?.canvas.removeEventListener("pointerdown", this.onDown);
    context?.canvas.removeEventListener("pointerup", this.onUp);
    this.camera?.detach();
    this.camera = null;
    this.hud?.destroy();
    this.hud = null;
    this.world.destroy({ children: true });
    this.context = null;
    if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__wastelandRoom"];
  }

  resize(width: number, height: number): void {
    this.camera?.resize(width, height);
    this.fit();
  }

  update(deltaSeconds: number): void {
    const camera = this.camera;
    if (!camera) return;
    this.clock += deltaSeconds;
    const zoom = camera.zoom;
    this.world.scale.set(zoom);
    this.world.position.set(-camera.position.x * zoom, -camera.position.y * zoom);
    const picked = this.hud?.picked ?? null;
    for (const marker of this.markers.values()) {
      // Never smaller than MIN_MARKER_PX on screen, so a phone's whole snowflake still shows each camp.
      const boost = Math.min(2.4, Math.max(1, MIN_MARKER_PX / (marker.height * zoom)));
      marker.root.scale.set(boost);
      const lit = marker.yard.status === "open" || marker.yard.baseid === picked;
      marker.glow.visible = lit;
      if (lit) marker.glow.alpha = marker.yard.baseid === picked ? 0.95 : 0.45 + 0.3 * Math.sin(this.clock * 3);
    }
    this.placeTags();
  }

  /* ── The picture ─────────────────────────────────────────────────── */

  /** The whole snowflake in view, clear of the top window and the docks; the camera may not go further out. */
  private fit(): void {
    const camera = this.camera;
    const context = this.context;
    if (!camera || !context) return;
    const box = roomFlakeBox(this.concept);
    const room = { width: context.width - 24, height: Math.max(160, context.height - FIT_TOP - FIT_BOTTOM) };
    const zoom = Math.min(room.width / (box.right - box.left), room.height / (box.bottom - box.top));
    camera.setMinZoom(Math.min(zoom * 0.9, 1));
    camera.zoomAt(zoom, { x: context.width / 2, y: context.height / 2 });
    const middle = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 + (FIT_TOP - FIT_BOTTOM) / 2 / zoom };
    camera.centreOn(middle);
  }

  private async paint(): Promise<void> {
    const concept = this.concept;
    const files = [concept.backdrop, concept.tile, concept.flag.file, ...Object.values(concept.markers).map((one) => one.file)];
    const loaded = await Promise.all([
      ...files.map((file) => loadTexture(`/assets/wasteland/room/${file}`)),
      loadTexture("/assets/worldmap/overlays/glow_blue.png"),
      loadTexture("/assets/worldmap/overlays/glow_yellow.png"),
    ]);
    if (!this.context) return;
    files.forEach((file, index) => {
      const texture = loaded[index];
      if (texture) this.textures.set(file, texture);
    });
    const glowBlue = loaded[files.length];
    const glowYellow = loaded[files.length + 1];
    if (glowBlue) this.textures.set("glow-blue", glowBlue);
    if (glowYellow) this.textures.set("glow-yellow", glowYellow);
    const tile = this.textures.get(concept.tile);
    if (tile) {
      // Far past the painting on every side: a tall phone or a wide screen sees only more of the land round it.
      const sheet = new TilingSprite({ texture: tile, width: ROOM_WORLD.width * 5, height: ROOM_WORLD.height * 7 });
      sheet.position.set(-ROOM_WORLD.width * 2, -ROOM_WORLD.height * 3);
      // One painting px is ROOM_WORLD_SCALE world px; the tile (1024 painted, mirrored to 2048) at the painting's scale.
      sheet.tileScale.set(ROOM_WORLD_SCALE * (1024 / (tile.width / 2)));
      sheet.tilePosition.set(ROOM_WORLD.width * 2, ROOM_WORLD.height * 3);
      this.world.addChildAt(sheet, 1);
    }
    const backdrop = this.textures.get(concept.backdrop);
    if (backdrop) {
      const sprite = new Sprite(backdrop);
      sprite.width = ROOM_WORLD.width;
      sprite.height = ROOM_WORLD.height;
      this.world.addChildAt(sprite, tile ? 2 : 1);
    }
    if (this.state) this.buildMarkers(this.state);
  }

  private buildMarkers(state: WastelandState): void {
    const concept = this.concept;
    if (!this.textures.has(concept.backdrop)) return;
    this.marks.removeChildren().forEach((child) => child.destroy({ children: true }));
    this.markers.clear();
    // Back to front, so nearer camps stand over farther ones.
    const yards = [...state.yards].sort((a, b) => roomSpot(concept, a).y - roomSpot(concept, b).y);
    for (const yard of yards) {
      const spec = concept.markers[markerKind(yard)];
      const texture = this.textures.get(spec.file);
      if (!texture) continue;
      const spot = roomSpot(concept, yard);
      const height = spec.height * ROOM_WORLD_SCALE;
      const root = new Container();
      root.position.set(spot.x, spot.y);
      const glow = new Sprite(this.textures.get(yard.status === "open" ? "glow-yellow" : "glow-blue") ?? Texture.EMPTY);
      glow.anchor.set(0.5);
      glow.width = height * 1.5;
      glow.height = height * 0.75;
      glow.visible = false;
      const camp = new Sprite(texture);
      camp.anchor.set(0.5, spec.foot);
      camp.scale.set(height / texture.height);
      camp.tint = STATUS_TINT[yard.status];
      const flagTexture = this.textures.get(concept.flag.file);
      const flag = new Sprite(flagTexture ?? Texture.EMPTY);
      flag.anchor.set(0.5, 0.95);
      if (flagTexture) flag.scale.set((concept.flag.height * ROOM_WORLD_SCALE) / flagTexture.height);
      flag.position.set(height * 0.32, -height * 0.05);
      flag.visible = yard.status === "cleared";
      root.addChild(glow, camp, flag);
      this.marks.addChild(root);
      this.markers.set(yard.baseid, { yard, root, camp, glow, flag, spot, height });
    }
  }

  /** Each yard's badge and name over its camp. */
  private placeTags(): void {
    const camera = this.camera;
    const hud = this.hud;
    if (!camera || !hud || this.markers.size === 0) return;
    // Names once two neighbouring yards stand far enough apart on screen for them.
    const apart = 0.2 * Math.min(this.concept.radius.x, this.concept.radius.y) * ROOM_WORLD_SCALE * camera.zoom;
    const radiusRatio = SNOWFLAKE_LAYOUTS.seal.tip;
    hud.place((baseid) => {
      const marker = this.markers.get(baseid);
      if (!marker) return { x: -999, y: -999, foot: -999 };
      const boost = marker.root.scale.x;
      const top = camera.worldToScreen({ x: marker.spot.x, y: marker.spot.y - marker.height * 0.9 * boost });
      const foot = camera.worldToScreen({ x: marker.spot.x, y: marker.spot.y + marker.height * 0.12 * boost });
      return { x: top.x, y: top.y, foot: foot.y };
    }, apart * radiusRatio > 86, Math.min(1, Math.max(0.55, apart / 70)));
  }

  /* ── The map ─────────────────────────────────────────────────────── */

  private async load(owner: number | null): Promise<WastelandState | null> {
    try {
      const state = await wastelandState(owner ?? undefined);
      this.owner = owner;
      this.state = state;
      this.buildMarkers(state);
      return state;
    } catch (error) {
      this.hud?.notice(reason(error));
      return null;
    }
  }

  private async refresh(): Promise<void> {
    const state = await this.load(this.owner);
    if (state) this.hud?.setState(state);
  }

  private pick(baseid: string | null): void {
    this.hud?.select(baseid);
    const marker = baseid ? this.markers.get(baseid) : null;
    const camera = this.camera;
    if (!marker || !camera || !this.hud) return;
    // Bring the camp clear of the card.
    const covered = this.hud.covered;
    const at = camera.worldToScreen({ x: marker.spot.x, y: marker.spot.y - marker.height * 0.4 });
    const width = (this.context?.width ?? 0) - covered.right;
    const height = (this.context?.height ?? 0) - covered.bottom;
    let dx = 0;
    let dy = 0;
    if (at.x > width - 60) dx = at.x - (width - 60) + 20;
    if (at.y > height - 60) dy = at.y - (height - 60) + 20;
    if (at.y < covered.top + 50) dy = at.y - covered.top - 70;
    if (dx || dy) camera.panByScreen(-dx, -dy);
  }

  private async attack(yard: WastelandYard, owner: number | null): Promise<void> {
    const context = this.context;
    if (!context) return;
    try {
      this.save ??= await loadOwnYard({ screen: "map" });
      const save = this.save;
      await wastelandAttacker({
        save: () => save,
        notice: (message) => this.hud?.notice(message),
        openAttack: (target) => {
          setAttackTarget(target);
          context.goTo(SceneName.ATTACK);
        },
      })(yard.baseid, owner);
    } catch (error) {
      this.hud?.notice(reason(error));
    }
  }

  private readonly onDown = (event: PointerEvent): void => {
    this.press = { x: event.clientX, y: event.clientY };
  };

  private readonly onUp = (event: PointerEvent): void => {
    const from = this.press;
    this.press = null;
    const camera = this.camera;
    const context = this.context;
    if (!from || !camera || !context || Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG_SLOP) return;
    const box = context.canvas.getBoundingClientRect();
    const screen = { x: event.clientX - box.left, y: event.clientY - box.top };
    // The camp nearest the tap, measured to the middle of its picture, within its own size.
    let best: Marker | null = null;
    let bestDistance = Infinity;
    for (const marker of this.markers.values()) {
      const boost = marker.root.scale.x;
      const middle = camera.worldToScreen({ x: marker.spot.x, y: marker.spot.y - marker.height * 0.4 * boost });
      const distance = Math.hypot(middle.x - screen.x, middle.y - screen.y);
      const reach = Math.max(26, marker.height * boost * camera.zoom * 0.7);
      if (distance <= reach && distance < bestDistance) {
        best = marker;
        bestDistance = distance;
      }
    }
    camera.settle();
    this.pick(best ? best.yard.baseid : null);
  };
}
