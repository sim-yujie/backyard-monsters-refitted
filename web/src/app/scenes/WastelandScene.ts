import { Assets, Container, Sprite, Texture, TilingSprite } from "pixi.js";
import { loadOwnYard } from "@/api/base";
import { ApiError } from "@/api/http";
import type { BaseLoadResponse } from "@/api/types";
import {
  callForHelp,
  claimKrampus,
  markHelpedSeen,
  markThanksSeen,
  wastelandState,
  type WastelandFriendCall,
  type WastelandState,
  type WastelandYard,
} from "@/api/wasteland";
import { artUrl } from "@/artUrl";
import { setAttackTarget, setViewTarget, type ViewTarget } from "@/game/attack/attackTarget";
import { Camera } from "@/game/Camera";
import { classicLook } from "@/game/classicLook";
import {
  FLAG_HEIGHT,
  MARKER_FOOT,
  MARKER_HEIGHT,
  ROOM_PAINTING,
  ROOM_WORLD_SCALE,
  markerKind,
  roomArt,
  roomFlakeBox,
  roomFrameFor,
  roomSpot,
  roomWorld,
  type MarkerKind,
  type RoomFrame,
  type RoomLook,
  type RoomPainting,
} from "@/game/wasteland/mapRoom";
import { roomOpening, takeRoomEntry } from "@/game/wasteland/roomEntry";
import { wastelandAttacker } from "@/game/wasteland/wastelandAttack";
import { calledYard, lookTarget, ownPoolOf } from "@/game/wasteland/wastelandLook";
import { SNOWFLAKE_LAYOUTS } from "@/game/wasteland/wastelandMap";
import { helpedNoteFame, helpedNoteLines, newestAt, newHelps, newThanks, thanksNoteLines } from "@/game/wasteland/helped";
import { helpedNote } from "@/ui/wasteland/HelpedNote";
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
 * The world is the Glacier Diorama (owner's pick, 9 Dec 2026): a painted
 * glacier island laid out as the snowflake (`game/wasteland/mapRoom.ts`), in
 * the Modern or the Classic look, the wide painting or, on an upright phone or
 * iPad, the tall one; each of the 43 yards a painted camp on its clearing,
 * toned by its status. Drag and pinch or wheel to pan and zoom (the yard's
 * `Camera`); a tap picks the nearest yard and opens its card
 * (`ui/wasteland/WastelandRoomHud.ts`), whose Attack starts the real
 * Wasteland attack (`wastelandAttack.ts`).
 */

/** Pointer travel in CSS px above which a press is a drag, not a tap. */
const DRAG_SLOP = 6;
/** A finger's width, CSS px: camps closer than this on screen cannot be told apart by a tap. */
const TAP_SPACE = 44;
/** The smallest a camp is drawn on screen, CSS px tall, however far out the camera is. */
const MIN_MARKER_PX = 30;
/**
 * Zoomed in past the first look, the camps grow slower than the land (to this
 * power of the zoom), so a tall fort no longer hides the roads behind it.
 */
const MARKER_GROWTH = 0.6;

/** How a status tones a camp: the camp itself always shows, dimmer and colder the further it is from attackable. */
const STATUS_TINT: Readonly<Record<RoomLook, Readonly<Record<WastelandYard["status"], number>>>> = {
  modern: { open: 0xffffff, cleared: 0xc9d2dc, locked: 0x7d8796, waiting: 0x5d6b80 },
  // The Classic camps are painted darker already: a lighter hand.
  classic: { open: 0xffffff, cleared: 0xd6d9dc, locked: 0x9aa1aa, waiting: 0x7c8592 },
};
const GLOW_BLUE = artUrl("/assets/worldmap/overlays/glow_blue.png");
const GLOW_YELLOW = artUrl("/assets/worldmap/overlays/glow_yellow.png");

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

/** DEV only (the preview, no server): a friend's call's answer made from the preview map, its called yard alone. */
const previewFriendCall = (state: WastelandState, owner: number): WastelandState | null => {
  const call = state.friendCalls.find((one) => one.userid === owner);
  if (!call) return null;
  return {
    ...state,
    owner: { userid: call.userid, username: call.username },
    call: { baseid: call.baseid, at: call.at },
    yards: state.yards.filter((yard) => yard.baseid === call.baseid),
    friendCalls: [],
    helped: [],
  };
};

const reason = (error: unknown): string =>
  error instanceof ApiError ? error.message || "That cannot be done right now." : "Could not reach the server.";

/** Loads one picture by its address (`artUrl`). */
const loadTexture = async (url: string): Promise<Texture | null> => {
  try {
    return await Assets.load<Texture>(url);
  } catch (error) {
    console.error("Frozen Wasteland art did not load:", url, error);
    return null;
  }
};

export class WastelandScene implements Scene {
  private context: SceneContext | null = null;
  private look: RoomLook = "modern";
  private painting: RoomPainting = ROOM_PAINTING.modern.wide;
  /** The zoom of the first look (the whole snowflake), which the camps are drawn true to. */
  private fitZoom = 1;
  private readonly land = new Container();
  private readonly world = new Container();
  private readonly marks = new Container();
  private readonly markers = new Map<string, Marker>();
  private camera: Camera | null = null;
  private hud: WastelandRoomHud | null = null;
  /** The player's own map: the room never shows another player's (owner, 16 Dec 2026). */
  private state: WastelandState | null = null;
  private save: BaseLoadResponse | null = null;
  /** The own pool for a View's top bar: the yard's load's, or what a View handed back. */
  private ownPool: ViewTarget["own"] = undefined;
  /** DEV only: a map with no server (`roomEntry.ts` `preview`). */
  private preview: { readonly state: WastelandState; readonly pick: string | null } | null = null;
  private textures = new Map<string, Texture>();
  /** The newest friend's help the "who helped" note has shown this visit (the server keeps it for every device). */
  private helpedNoted = 0;
  /** The newest of the player's own helps the thank-you note has shown this visit (patch 11.10). */
  private thanksNoted = 0;
  /** A "who helped" or thank-you note is up: the next waits for its OK (one note at a time). */
  private noteUp = false;
  private clock = 0;
  private press: { x: number; y: number } | null = null;

  async enter(context: SceneContext): Promise<void> {
    this.context = context;
    this.noteUp = false;
    this.look = classicLook() ? "classic" : "modern";
    const entry = takeRoomEntry();
    this.save = entry?.save ?? null;
    this.ownPool = ownPoolOf(this.save) ?? entry?.own;
    this.preview = import.meta.env.DEV || import.meta.env.VITE_LAYOUT_CHECK === "1" ? (entry?.preview ?? null) : null;

    // The world: the land (the sea round the painting, the painting), the camps.
    this.world.addChild(this.land, this.marks);
    context.stage.addChild(this.world);

    this.painting = ROOM_PAINTING[this.look][this.frameFor(context.width, context.height)];
    const world = roomWorld(this.painting);
    const camera = new Camera({ minZoom: 0.05, maxZoom: 1, zoom: 0.3, bounds: { width: world.width, height: world.height } });
    camera.resize(context.width, context.height);
    camera.attach(context.canvas);
    this.camera = camera;

    this.hud = new WastelandRoomHud(
      context.overlay.content,
      {
        back: () => context.goTo(SceneName.YARD),
        attack: (yard, owner) => this.attack(yard, owner),
        view: (yard, state) => this.view(yard, state),
        viewCall: (call) => this.viewCall(call),
        callForHelp: async (baseid) => {
          try {
            await callForHelp(baseid);
            this.hud?.notice(baseid ? "Your friends can see your call for help." : "Call for help ended.");
          } catch (error) {
            this.hud?.notice(reason(error));
          }
          return this.load();
        },
        openFriend: (call) => this.friendCall(call.userid),
        claimKrampus: async () => {
          try {
            const response = await claimKrampus();
            // The claim's Krampus in the cage (or the Chamber) for an attack from the room, as the yard
            // shows him once it reloads (owned Krampus, #653).
            if (this.save) this.save = { ...this.save, champion: response.champion, buildingdata: response.buildingdata } as BaseLoadResponse;
            this.hud?.notice(
              response.report.into === "chamber"
                ? "Krampus joins your yard! He waits frozen in your Champion Chamber."
                : "Krampus joins your yard! He is in your Champion Cage.",
            );
            await this.refresh();
          } catch (error) {
            this.hud?.notice(reason(error));
          }
        },
        select: (baseid) => this.pick(baseid),
        zoom: (factor) => camera.zoomBy(factor, { x: context.width / 2, y: context.height / 2 }),
      },
    );
    if (entry?.notice) this.hud.notice(entry.notice);
    // Now the HUD can be measured: the painting that suits the screen, the whole snowflake in view.
    this.resize(context.width, context.height);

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
        covered: () => ({ ...this.hud?.covered, width: context.width, height: context.height, zoom: camera.zoom }),
      };
    }

    await Promise.all([this.paint(), this.refresh()]);
    // Back from a yard's View: its card again (a friend's called yard's over the own map). DEV pictures: the preview's yard.
    const opening = roomOpening(entry);
    const pick = this.preview?.pick ?? opening.pick;
    if (pick && this.context === context) this.pick(pick);
    if (opening.friend !== null && this.context === context) {
      const friend = await this.friendCall(opening.friend);
      if (friend && this.context === context) this.hud?.showFriendCall(friend);
    }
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
    this.textures.clear();
    this.context = null;
    if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__wastelandRoom"];
  }

  resize(width: number, height: number): void {
    this.camera?.resize(width, height);
    this.hud?.measure();
    // A phone turned: the other painting, if it suits the screen better.
    const frame = this.frameFor(width, height);
    if (frame !== this.painting.frame) {
      this.painting = ROOM_PAINTING[this.look][frame];
      const world = roomWorld(this.painting);
      this.camera?.setBounds({ width: world.width, height: world.height });
      this.dressLand();
      if (this.state) this.buildMarkers(this.state);
    }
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
    // In past the first look the camps grow slower than the land, so the roads behind tall forts stay in sight.
    const growth = zoom > this.fitZoom ? (this.fitZoom / zoom) ** (1 - MARKER_GROWTH) : 1;
    for (const marker of this.markers.values()) {
      // Never smaller than MIN_MARKER_PX on screen, so a phone's whole snowflake still shows each camp.
      const boost = Math.min(2.4, Math.max(growth, MIN_MARKER_PX / (marker.height * zoom)));
      marker.root.scale.set(boost);
      const lit = marker.yard.status === "open" || marker.yard.baseid === picked;
      marker.glow.visible = lit;
      if (lit) marker.glow.alpha = marker.yard.baseid === picked ? 0.95 : 0.45 + 0.3 * Math.sin(this.clock * 3);
    }
    this.placeTags();
  }

  /* ── The picture ─────────────────────────────────────────────────── */

  /**
   * The room the snowflake is fitted into: the screen less the top bar, and less
   * the docks' height only where the docks would stand over the snowflake (on a
   * wide screen they sit in the corners, beside it).
   */
  private fitRoom(width: number, height: number, frame?: RoomFrame): { left: number; top: number; width: number; height: number } {
    const clear = this.hud?.clearance() ?? { top: 84, bottom: 92, side: 30, dockLeft: 100, dockRight: width - 100, barRight: width };
    const room = (top: number, bottom: number) => ({ left: clear.side, top, width: Math.max(160, width - clear.side * 2), height: Math.max(160, height - top - bottom) });
    /** Half the snowflake's width on screen when fitted to `at`. */
    const half = (at: { width: number; height: number }): number => {
      const box = roomFlakeBox(ROOM_PAINTING[this.look][frame ?? roomFrameFor(at)]);
      return ((box.right - box.left) * Math.min(at.width / (box.right - box.left), at.height / (box.bottom - box.top))) / 2;
    };
    const middle = clear.side + (width - clear.side * 2) / 2;
    // The top bar in a corner, clear of the north arm (the middle third of the snowflake's width): no room kept under it.
    const free = room(12, 14);
    const top = clear.barRight < middle - half(free) * 0.4 ? 12 : clear.top;
    const loose = room(top, 14);
    const spread = half(loose);
    return middle - spread < clear.dockLeft || middle + spread > clear.dockRight ? room(top, clear.bottom) : loose;
  }

  private frameFor(width: number, height: number): RoomFrame {
    return roomFrameFor(this.fitRoom(width, height));
  }

  /** The whole snowflake in view, clear of the top bar and the docks; the camera may not go much further out. */
  private fit(): void {
    const camera = this.camera;
    const context = this.context;
    if (!camera || !context) return;
    const box = roomFlakeBox(this.painting);
    const room = this.fitRoom(context.width, context.height, this.painting.frame);
    const zoomFor = (height: number): number => Math.min(room.width / (box.right - box.left), height / (box.bottom - box.top));
    // Far out the camps are drawn bigger than the painting's (MIN_MARKER_PX): keep the north arm's taller camps and their badges clear of the top bar.
    const drift = MARKER_HEIGHT.drift * ROOM_WORLD_SCALE;
    const rise = (zoom: number): number => (Math.max(1, MIN_MARKER_PX / (drift * zoom)) - 1) * drift * zoom * MARKER_FOOT + 12;
    const extra = rise(zoomFor(room.height));
    room.top += extra;
    room.height -= extra;
    const zoom = zoomFor(room.height);
    this.fitZoom = zoom;
    camera.setMinZoom(Math.min(zoom * 0.9, 1));
    camera.zoomAt(zoom, { x: context.width / 2, y: context.height / 2 });
    // The box's middle at the room's middle.
    const roomMiddle = { x: room.left + room.width / 2, y: room.top + room.height / 2 };
    const middle = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    camera.centreOn({ x: middle.x - (roomMiddle.x - context.width / 2) / zoom, y: middle.y - (roomMiddle.y - context.height / 2) / zoom });
  }

  private texture(path: string): Texture | null {
    return this.textures.get(path) ?? null;
  }

  private async paint(): Promise<void> {
    const art = roomArt(this.look);
    const kinds: readonly MarkerKind[] = ["drift", "hollow", "gate", "keep", "throne"];
    // Both paintings: a phone turned swaps them at once.
    const files = [art.painting("wide"), art.painting("tall"), art.tile, art.flag, ...kinds.map(art.marker), GLOW_BLUE, GLOW_YELLOW];
    const loaded = await Promise.all(files.map((file) => loadTexture(file)));
    if (!this.context) return;
    files.forEach((file, index) => {
      const texture = loaded[index];
      if (texture) this.textures.set(file, texture);
    });
    this.dressLand();
    if (this.state) this.buildMarkers(this.state);
  }

  /** The sea round the painting and the painting of the frame on show. */
  private dressLand(): void {
    const art = roomArt(this.look);
    const world = roomWorld(this.painting);
    this.land.removeChildren().forEach((child) => child.destroy());
    const surround = new Sprite(Texture.WHITE);
    surround.tint = art.surround;
    surround.position.set(-world.width * 3, -world.height * 3);
    surround.width = world.width * 7;
    surround.height = world.height * 7;
    this.land.addChild(surround);
    const tile = this.texture(art.tile);
    if (tile) {
      // Far past the painting on every side: a tall phone or a wide screen sees only more of the sea round it.
      const sheet = new TilingSprite({ texture: tile, width: world.width * 7, height: world.height * 7 });
      sheet.position.set(-world.width * 3, -world.height * 3);
      // One painting px is ROOM_WORLD_SCALE world px; the tile (1024 painted, mirrored to 2048) at the painting's scale, lined up with the painting.
      sheet.tileScale.set(ROOM_WORLD_SCALE * (1024 / (tile.width / 2)));
      sheet.tilePosition.set(world.width * 3 + world.painting.x, world.height * 3 + world.painting.y);
      this.land.addChild(sheet);
    }
    const painting = this.texture(art.painting(this.painting.frame));
    if (painting) {
      const sprite = new Sprite(painting);
      sprite.position.set(world.painting.x, world.painting.y);
      sprite.width = this.painting.width * ROOM_WORLD_SCALE;
      sprite.height = this.painting.height * ROOM_WORLD_SCALE;
      this.land.addChild(sprite);
    }
  }

  private buildMarkers(state: WastelandState): void {
    const art = roomArt(this.look);
    const painting = this.painting;
    if (!this.textures.has(art.painting(painting.frame))) return;
    this.marks.removeChildren().forEach((child) => child.destroy({ children: true }));
    this.markers.clear();
    const flagTexture = this.texture(art.flag);
    // Back to front, so nearer camps stand over farther ones.
    const yards = [...state.yards].sort((a, b) => roomSpot(painting, a).y - roomSpot(painting, b).y);
    for (const yard of yards) {
      const kind = markerKind(yard);
      const texture = this.texture(art.marker(kind));
      if (!texture) continue;
      const spot = roomSpot(painting, yard);
      const height = MARKER_HEIGHT[kind] * ROOM_WORLD_SCALE;
      const root = new Container();
      root.position.set(spot.x, spot.y);
      const glow = new Sprite(this.texture(yard.status === "open" ? GLOW_YELLOW : GLOW_BLUE) ?? Texture.EMPTY);
      glow.anchor.set(0.5);
      glow.width = height * 1.5;
      glow.height = height * 0.75;
      glow.visible = false;
      const camp = new Sprite(texture);
      camp.anchor.set(0.5, MARKER_FOOT);
      camp.scale.set(height / texture.height);
      camp.tint = STATUS_TINT[this.look][yard.status];
      const flag = new Sprite(flagTexture ?? Texture.EMPTY);
      flag.anchor.set(0.5, 0.95);
      if (flagTexture) flag.scale.set((FLAG_HEIGHT * ROOM_WORLD_SCALE) / flagTexture.height);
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
    const radius = this.painting.radius;
    const apart = 0.2 * Math.min(radius.x, radius.y) * ROOM_WORLD_SCALE * camera.zoom;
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

  /** The own map (the only one the room draws). */
  private async load(): Promise<WastelandState | null> {
    try {
      const state = this.preview?.state ?? (await wastelandState());
      this.state = state;
      this.buildMarkers(state);
      return state;
    } catch (error) {
      this.hud?.notice(reason(error));
      return null;
    }
  }

  /**
   * A friend's call (`owner`): their map's answer, which the server trims to the called yard, for its card
   * over the own map; null, and said, when it cannot be had (no longer a friend, the call ended).
   */
  private async friendCall(owner: number): Promise<WastelandState | null> {
    try {
      if (this.preview) return previewFriendCall(this.preview.state, owner);
      return await wastelandState(owner);
    } catch (error) {
      this.hud?.notice(reason(error));
      return null;
    }
  }

  private async refresh(): Promise<void> {
    const state = await this.load();
    if (!state) return;
    const first = !this.hud?.hasState;
    this.hud?.setState(state);
    // The top bar has its rings now: fit the first look to it.
    if (first && this.context) this.resize(this.context.width, this.context.height);
    this.noteHelped(state);
  }

  /**
   * The "who helped" note (patch 11.9, owner 16 Dec 2026): once, as the
   * caller opens their own map after a friend's new paid help. Marked seen on
   * the server as it shows, so it does not come back on any device; a DEV
   * preview has no server and marks nothing.
   */
  private noteHelped(state: WastelandState): void {
    const context = this.context;
    if (!context || this.noteUp) return;
    const fresh = state.owner === null ? newHelps(state).filter((help) => help.at > this.helpedNoted) : [];
    if (fresh.length === 0) {
      this.noteThanks(state);
      return;
    }
    const upTo = newestAt(fresh);
    this.helpedNoted = upTo;
    // The player's own thank-you, if any, after this one: one note at a time.
    this.noteUp = true;
    helpedNote(
      context.overlay.modal,
      helpedNoteLines(state, fresh),
      () => {
        this.noteUp = false;
        this.noteThanks(state);
      },
      "helped",
      helpedNoteFame(state, fresh)
    );
    if (!this.preview) void markHelpedSeen(upTo).catch(() => undefined);
  }

  /**
   * The helper's thank-you note (patch 11.10, owner 16 Dec 2026): once, on
   * the player's own map (the only one the room draws; after a help on a
   * friend's called yard the player is back on it), for their
   * helps on friends' yards that added up to the run's bar, paid or not.
   * Marked seen on the server as it shows, as the "who helped" note.
   */
  private noteThanks(state: WastelandState): void {
    const context = this.context;
    if (!context || this.noteUp) return;
    const fresh = newThanks(state).filter((help) => help.at > this.thanksNoted);
    if (fresh.length === 0) return;
    const upTo = newestAt(fresh);
    this.thanksNoted = upTo;
    this.noteUp = true;
    helpedNote(context.overlay.modal, thanksNoteLines(state, fresh), () => (this.noteUp = false), "thanks");
    if (!this.preview) void markThanksSeen(upTo).catch(() => undefined);
  }

  private pick(baseid: string | null): void {
    this.hud?.select(baseid);
    const marker = baseid ? this.markers.get(baseid) : null;
    const camera = this.camera;
    if (!marker || !camera || !this.hud) return;
    // Bring the camp clear of the card, the shorter way (up or aside), and clear of the top bar.
    const covered = this.hud.covered;
    const boost = marker.root.scale.x;
    const at = camera.worldToScreen({ x: marker.spot.x, y: marker.spot.y - marker.height * 0.4 * boost });
    const margin = 90;
    let dx = 0;
    let dy = 0;
    const card = covered.card;
    if (card && at.x > card.left - margin && at.x < card.right + margin && at.y > card.top - margin && at.y < card.bottom + margin) {
      const left = at.x - (card.left - margin);
      const right = card.right + margin - at.x;
      const up = at.y - (card.top - margin);
      const down = card.bottom + margin - at.y;
      // Only towards the open side: no room left of a full-width card, none above a card under the top bar.
      const options = [
        card.left > margin * 2 ? { dx: left, dy: 0 } : null,
        card.right < (this.context?.width ?? 0) - margin * 2 ? { dx: -right, dy: 0 } : null,
        card.top > covered.top + margin * 2 ? { dx: 0, dy: up } : null,
        card.bottom < (this.context?.height ?? 0) - margin * 2 ? { dx: 0, dy: -down } : null,
      ].filter((one): one is { dx: number; dy: number } => one !== null);
      const best = options.sort((a, b) => Math.abs(a.dx) + Math.abs(a.dy) - (Math.abs(b.dx) + Math.abs(b.dy)))[0];
      if (best) ({ dx, dy } = best);
    }
    if (at.y - dy < covered.top + margin) dy = at.y - covered.top - margin;
    if (dx || dy) camera.panByScreen(-dx, -dy);
    // Moved aside at the first look: step back a little about the camp, so the far side's camps stay on the screen.
    if (dx && camera.zoom <= this.fitZoom * 1.05) camera.zoomAt(camera.zoom * 0.88, { x: at.x - dx, y: at.y - dy });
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

  /** A yard's View (`wastelandLook.ts`) on `state`, the own map or a friend's call: the yard scene, as a visit. */
  private view(yard: WastelandYard, state: WastelandState | null = this.state): void {
    const context = this.context;
    if (!context || !state) return;
    setViewTarget(lookTarget(state, yard, ownPoolOf(this.save) ?? this.ownPool));
    context.goTo(SceneName.YARD);
  }

  /** A friend's call row's View: their map read for the called yard as it stands, then its View. */
  private async viewCall(call: WastelandFriendCall): Promise<void> {
    try {
      const state = this.preview?.state ?? (await wastelandState(call.userid));
      const yard = calledYard(state, call);
      if (!yard) {
        this.hud?.notice(`${call.username} no longer needs help there.`);
        return;
      }
      this.view(yard, state);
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
    // The camps within reach of the tap, nearest first, measured to the middle of each picture or to its badge.
    const near: { marker: Marker; distance: number; at: { x: number; y: number } }[] = [];
    for (const marker of this.markers.values()) {
      const boost = marker.root.scale.x;
      const at = camera.worldToScreen({ x: marker.spot.x, y: marker.spot.y - marker.height * 0.4 * boost });
      const top = camera.worldToScreen({ x: marker.spot.x, y: marker.spot.y - marker.height * 0.9 * boost });
      const badge = { x: top.x + 18, y: top.y + 8 };
      const distance = Math.min(Math.hypot(at.x - screen.x, at.y - screen.y), Math.hypot(badge.x - screen.x, badge.y - screen.y));
      const reach = Math.max(26, marker.height * boost * camera.zoom * 0.7);
      if (distance <= reach) near.push({ marker, distance, at });
    }
    near.sort((a, b) => a.distance - b.distance);
    camera.settle();
    const [first, second] = near;
    // Two camps closer than a finger (44 px) and the tap between them: zoom in on them first (critique r4), so the next tap is sure.
    if (first && second && Math.hypot(first.at.x - second.at.x, first.at.y - second.at.y) < TAP_SPACE && second.distance - first.distance < TAP_SPACE / 2) {
      camera.zoomBy(2.2, screen);
      return;
    }
    this.pick(first ? first.marker.yard.baseid : null);
  };
}
