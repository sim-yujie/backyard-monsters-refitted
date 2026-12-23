import { steppedSeconds } from "../animationClock";
import { type Geometry, GlProgram, Mesh, Shader } from "pixi.js";
import { WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import { onQualityChange, quality, type Quality } from "@/game/quality";
import type { ZoneRecord } from "../ZoneStore";
import { LapQuad } from "./lapQuad";
import type { CellRange } from "../zones";
import { BORDER_FRAGMENT } from "./borderShader";
import { BORDER_COLOURS, BorderData, BorderRelation, type BorderViewer } from "./borders";
import { cellCentre, paintedCellShape, type CellShape } from "./cellShape";
import { GROUND_VERTEX } from "./groundShader";
import { BORDER_RIM_ALPHA, BORDER_RIM_COLOUR, PINNED_CENTRE_COLOUR } from "../relationLook";
import { WINTER_RIM_ALPHA, winterMap } from "./winterLook";
import { onSeasonChange } from "@/game/season";

/** The borders' program (one per page; `shaderWarmup.ts` compiles it ahead). */
export const borderProgram = (): GlProgram =>
  GlProgram.from({ vertex: GROUND_VERTEX, fragment: BORDER_FRAGMENT, name: "mr2-painted-borders" });

const QUALITY_LEVEL: Record<Quality, number> = { high: 2, medium: 1, low: 0 };

/** The pulse's length (one slow breath) and how often it steps, on High only (plan section 5). */
export const PULSE_PERIOD_MS = 3200;
/** Every 3 ticks of the map's animation clock (10 a second), on the water's ticks (`animationClock.ts`). */
export const PULSE_STEP_TICKS = 3;

/**
 * The pulse for this moment, 0..1, stepped every `PULSE_STEP_TICKS`; always 0.5 (steady) below
 * High. Pure, for the tests.
 */
export const pulseAt = (nowMs: number, startMs: number, level: Quality): number => {
  if (level !== "high") return 0.5;
  const stepped = steppedSeconds(nowMs, startMs, PULSE_STEP_TICKS) * 1000;
  return 0.5 + 0.5 * Math.sin((stepped / PULSE_PERIOD_MS) * Math.PI * 2);
};

const rgb = (colour: number): Float32Array =>
  new Float32Array([((colour >> 16) & 0xff) / 255, ((colour >> 8) & 0xff) / 255, (colour & 0xff) / 255]);

interface BorderUniforms {
  uQuality: number;
  uPulse: number;
  uGroup: number;
}

/**
 * The glowing borders round players' land on the painted map (plan step 8): its own quad over
 * the world, over the painted ground (and rivers) and under the cells' markers. Lives and dies with
 * the painted look (`MapRenderer.setPaintedMap`), so with MR2_PAINTED_MAP off, or in Classic,
 * nothing of it exists.
 */
export class BorderLayer {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly quad: LapQuad;
  private readonly data: BorderData;
  private readonly shader: Shader;
  private readonly startMs = performance.now();
  private readonly stopQuality: () => void;
  /** Stops following the season (the rim's strength on snow, `winterLook.ts`). */
  private readonly stopSeason: () => void;
  private viewer: BorderViewer = { myAlliance: null };

  constructor(readonly shape: CellShape = paintedCellShape()) {
    this.data = new BorderData(shape.kind);
    this.shader = new Shader({
      glProgram: borderProgram(),
      resources: {
        borderUniforms: {
          uShape: { value: shape.kind === "flat" ? 0 : 1, type: "f32" },
          uUnit: { value: new Float32Array([shape.unitX, shape.unitY]), type: "vec2<f32>" },
          uWorldCells: { value: new Float32Array([WORLD_WIDTH, WORLD_HEIGHT]), type: "vec2<f32>" },
          uCellPoints: { value: shape.cellWidth, type: "f32" },
          uQuality: { value: QUALITY_LEVEL[quality()], type: "f32" },
          uPulse: { value: 0.5, type: "f32" },
          uGroup: { value: 0, type: "f32" },
          uYou: { value: rgb(BORDER_COLOURS[BorderRelation.YOU]), type: "vec3<f32>" },
          uAlliance: { value: rgb(BORDER_COLOURS[BorderRelation.ALLIANCE]), type: "vec3<f32>" },
          uOther: { value: rgb(BORDER_COLOURS[BorderRelation.OTHER]), type: "vec3<f32>" },
          uHostile: { value: rgb(BORDER_COLOURS[BorderRelation.HOSTILE]), type: "vec3<f32>" },
          uFriend: { value: rgb(BORDER_COLOURS[BorderRelation.FRIEND]), type: "vec3<f32>" },
          uPinned: { value: rgb(BORDER_COLOURS[BorderRelation.PINNED]), type: "vec3<f32>" },
          uPinnedCentre: { value: rgb(PINNED_CENTRE_COLOUR), type: "vec3<f32>" },
          uRim: { value: rgb(BORDER_RIM_COLOUR), type: "vec3<f32>" },
          // Almost solid on the Christmas snow, so the cyan line keeps its edge (`winterLook.ts`).
          uRimAlpha: { value: winterMap() ? WINTER_RIM_ALPHA : BORDER_RIM_ALPHA, type: "f32" },
        },
        uData: this.data.source,
      },
    });

    const far = cellCentre(shape, WORLD_WIDTH, WORLD_HEIGHT);
    const x0 = -shape.cellWidth;
    const y0 = -shape.cellHeight;
    const x1 = far.x + shape.cellWidth;
    const y1 = far.y + shape.cellHeight;
    this.quad = new LapQuad(x0, y0, x1, y1);
    this.mesh = new Mesh({ geometry: this.quad.geometry, shader: this.shader });
    this.mesh.label = "mr2-painted-borders";

    this.stopQuality = onQualityChange((level) => {
      this.uniforms.uQuality = QUALITY_LEVEL[level];
      this.uniforms.uPulse = 0.5;
    });
    this.stopSeason = onSeasonChange(() => {
      const uniforms = this.shader.resources.borderUniforms as { uniforms: { uRimAlpha: number } };
      uniforms.uniforms.uRimAlpha = winterMap() ? WINTER_RIM_ALPHA : BORDER_RIM_ALPHA;
    });
  }

  private get uniforms(): BorderUniforms {
    return (this.shader.resources.borderUniforms as { uniforms: BorderUniforms }).uniforms;
  }

  /** Covers the view, on whichever side of the world's edge it lies (`lapQuad.ts`). */
  cover(range: CellRange): void {
    this.quad.cover(range);
  }

  applyZone(zone: ZoneRecord): void {
    this.data.applyZone(zone, this.viewer);
  }

  /** The viewer's alliance changed: the relation colours are worked out again from these zones. */
  setMyAlliance(id: number | null, zones: Iterable<ZoneRecord>): void {
    if (id === this.viewer.myAlliance) return;
    this.viewer = { ...this.viewer, myAlliance: id };
    for (const zone of zones) this.data.applyZone(zone, this.viewer);
  }

  /**
   * Who the viewer's friends are (the shared friends list's answer per cell). Pass the zones to
   * colour them again now, after a friend was added, removed, pinned or unpinned.
   */
  setFriendMark(friendMark: BorderViewer["friendMark"], zones: Iterable<ZoneRecord> = []): void {
    this.viewer = { ...this.viewer, friendMark };
    for (const zone of zones) this.data.applyZone(zone, this.viewer);
  }

  reset(): void {
    this.data.reset();
  }

  /**
   * Alliance and neutral cells draw one outline round each group of joined tiles (map pin clustering
   * zoomed out). Returns whether it changed (the picture must draw again).
   */
  setGroupOutlines(on: boolean): boolean {
    const value = on ? 1 : 0;
    if (this.uniforms.uGroup === value) return false;
    this.uniforms.uGroup = value;
    return true;
  }

  /** Cells under a map pin clustering plaque draw no border (`BorderData.setQuiet`). */
  setQuiet(keys: readonly number[]): void {
    this.data.setQuiet(keys);
  }

  /** Uploads pending writes; returns whether the picture changed. */
  flush(): boolean {
    return this.data.flush();
  }

  /**
   * Steps the pulse (High only, and only with a border in sight). Returns true when the picture
   * changed, so a tilted view knows to redraw (`TiltView.invalidate`).
   */
  animate(nowMs: number, range: CellRange, level: Quality = quality()): boolean {
    if (level !== "high" || !this.data.hasBorder(range)) return false;
    const pulse = pulseAt(nowMs, this.startMs, level);
    if (pulse === this.uniforms.uPulse) return false;
    this.uniforms.uPulse = pulse;
    return true;
  }

  destroy(): void {
    this.stopQuality();
    this.stopSeason();
    this.mesh.destroy();
    this.shader.destroy();
    this.data.destroy();
  }
}
