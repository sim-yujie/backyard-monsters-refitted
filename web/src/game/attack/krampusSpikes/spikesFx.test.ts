import { Container, Texture } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KRAMPUS_SHARD_HIT_TICKS } from "@/game/combat/rules/champions";
import { VOLLEY_FLIGHT_MS, iceShardLook } from "../iceShard/iceShardFx";
import atlas from "./spikesAtlas.json";
import { resetSpikeOption, setSpikeOption } from "./spikeChoice";
import {
  DESIGNS,
  KrampusSpikesFx,
  spikeContactMs,
  spikeLastsMs,
  spikePieces,
  spikeSheetUrl,
  type SpikeDesign,
  type SpikeLook,
  type SpikePiece,
} from "./spikesFx";

const DESIGN_IDS: SpikeDesign[] = ["a", "b", "c", "d"];
const LOOKS: SpikeLook[] = ["modern", "classic"];
const LEVELS = [4, 5, 6];
/** Krampus at the left, the flyer up and to the right ~165 px from his head, hovering ~100 px over its ground. */
const feet = { x: 100, y: 300 };
const head = { x: 100, y: 255 };
const target = { x: 250, y: 190 };
const ground = { x: 250, y: 290 };
const at = (design: SpikeDesign, ageMs: number, level = 6, look: SpikeLook = "modern", low = false): SpikePiece[] =>
  spikePieces({ design, look, level, head, feet, target, ground, ageMs, seed: 4, low });
const cells = (pieces: SpikePiece[], prefix: string): SpikePiece[] => pieces.filter((p) => p.cell.startsWith(prefix));

describe("the four Krampus spike designs", () => {
  it("every design and look has every piece in its atlas", () => {
    const names = ["charge1", "charge2", "spike1", "spike2", "spike3", "spike4", "cluster1", "cluster2", "cluster3"];
    names.push("shatter1", "shatter2", "shatter3", "crack1", "crack2", "flash", "mist", "sparkle", "chips");
    for (const design of DESIGN_IDS) {
      for (const look of LOOKS) {
        const entry = (atlas as unknown as Record<string, Record<string, { cells: Record<string, number[]> }>>)[design]![look]!;
        for (const name of names) expect(entry.cells[name], `${design} ${look} ${name}`).toBeDefined();
      }
    }
  });

  it("touches the flyer when today's volley does; the number waits for the engine's hit (40 ticks, 2 Dec 2026)", () => {
    for (const level of LEVELS) {
      expect(spikeContactMs(level)).toBe(VOLLEY_FLIGHT_MS[level]);
      expect(iceShardLook(level).lands).toBe(KRAMPUS_SHARD_HIT_TICKS);
    }
  });

  it("is gone before his next shot 0.7 s later, at every level, so shots never pile up", () => {
    for (const design of DESIGN_IDS) {
      for (const level of LEVELS) {
        const lasts = spikeLastsMs(design, level);
        expect(lasts, `${design} L${level}`).toBeLessThan(700);
        expect(at(design, lasts + 1, level)).toEqual([]);
        expect(at(design, 699, level)).toEqual([]);
        // and nothing is left lying about (a crack, a mist) in its last moment
        expect(at(design, lasts - 1, level).every((p) => p.alpha < 0.1), `${design} L${level} fades out`).toBe(true);
      }
    }
  });

  it("charges up on his horns first", () => {
    for (const design of DESIGN_IDS) {
      const early = at(design, 20);
      expect(early.map((p) => p.cell)).toEqual(["charge1"]);
      expect(early[0]!.x).toBe(head.x);
      expect(early[0]!.y).toBe(head.y);
    }
  });

  it("the spikes reach the flyer as the hit lands: the ground cluster's top is past it, the mid-air line's tip at it", () => {
    for (const design of DESIGN_IDS) {
      for (const level of LEVELS) {
        const C = spikeContactMs(level);
        const pieces = at(design, C, level);
        if (DESIGNS[design].kind === "ground") {
          const cluster = cells(pieces, "cluster3")[0]!;
          expect(cluster, `${design} L${level}`).toBeDefined();
          expect(cluster.layer).toBe("depth");
          expect(cluster.byFlyer).toBe(DESIGNS[design].behind ? -1 : 1);
          expect(cluster.y).toBe(ground.y);
          // its painted top, pivot at the bottom: above the flyer
          expect(cluster.y - cluster.pivotY * cluster.scaleY).toBeLessThan(target.y);
        } else {
          const spikes = cells(pieces, "spike").filter((p) => p.layer === "air");
          const span = Math.hypot(target.x - head.x, target.y - head.y);
          const tips = spikes.map((p) => {
            const w = (atlas as unknown as Record<string, Record<string, { cells: Record<string, number[]> }>>)[design]!.modern!.cells[p.cell]![2]!;
            const len = Math.abs(p.scaleX) * (w - p.pivotX);
            return Math.hypot(p.x + Math.cos(p.rotation) * len - head.x, p.y + Math.sin(p.rotation) * len - head.y);
          });
          expect(Math.max(...tips), `${design} L${level}`).toBeGreaterThan(span - 20);
          expect(cells(pieces, "cluster")).toHaveLength(1);
        }
        // the flash on the flyer, the ground cracking under it
        expect(cells(pieces, "flash")[0]?.x).toBe(target.x);
        expect(cells(pieces, "crack").every((p) => p.layer === "ground" && p.x === ground.x && p.y === ground.y)).toBe(true);
      }
    }
  });

  it("grows with his level: more spikes on the line", () => {
    for (const design of DESIGN_IDS) {
      const counts = LEVELS.map((level) => cells(at(design, spikeContactMs(level) - 1, level), "spike").length);
      expect(counts[0]!, design).toBeLessThan(counts[2]!);
    }
  });

  it("ground spikes sort among the buildings at their own ground point, never rotated off upright but the fanned ones", () => {
    for (const design of ["a", "b"] as const) {
      const line = cells(at(design, spikeContactMs(6) - 1), "spike");
      expect(line.length).toBeGreaterThan(3);
      for (const p of line) {
        expect(p.layer).toBe("depth");
        expect(p.groundX).toBe(p.x);
        expect(p.groundY).toBe(p.y);
        expect(Math.abs(p.rotation)).toBeLessThanOrEqual(DESIGNS[design].fanTilt[6]! + 1e-9);
      }
    }
  });

  it("shatters and frosts after the hit", () => {
    for (const design of DESIGN_IDS) {
      const C = spikeContactMs(6);
      const late = at(design, C + DESIGNS[design].shatterAt + 10);
      expect(cells(late, "shatter1")).toHaveLength(1);
      expect(cells(late, "chips").length).toBeGreaterThan(0);
      expect(cells(at(design, C + 200), "mist").length).toBe(2);
      expect(cells(at(design, C + 200), "sparkle").length).toBe(1);
    }
  });

  it("reduced effects drop the chips, mist and snow but keep the spikes, crack and cluster", () => {
    for (const design of DESIGN_IDS) {
      const C = spikeContactMs(6);
      for (const t of [C - 1, C, C + 100, C + DESIGNS[design].shatterAt + 10, C + 250]) {
        const low = at(design, t, 6, "modern", true);
        expect(low.some((p) => ["chips", "mist", "sparkle"].includes(p.cell)), `${design} +${t}`).toBe(false);
      }
      expect(cells(at(design, C - 1, 6, "modern", true), "spike").length).toBeGreaterThan(0);
      expect(cells(at(design, C + 30, 6, "modern", true), "crack").length).toBeGreaterThan(0);
      expect(cells(at(design, C + 30, 6, "modern", true), "cluster").length).toBe(1);
    }
  });

  it("Classic never adds light", () => {
    for (const design of DESIGN_IDS) {
      for (let t = 0; t < 700; t += 20) expect(at(design, t, 6, "classic").some((p) => p.add)).toBe(false);
    }
    expect(at("a", 20, 6, "modern").some((p) => p.add)).toBe(true);
  });

  it("names each sheet by design and look", () => {
    expect(spikeSheetUrl("c", "classic")).toBe("/assets/fx/krampusspikes/c.classic.webp");
  });
});

describe("KrampusSpikesFx", () => {
  afterEach(() => resetSpikeOption());

  const host = (load: (url: string) => Promise<Texture>) => {
    const air = new Container();
    const ground = new Container();
    const depth = new Container();
    return {
      air,
      ground,
      depth,
      fx: new KrampusSpikesFx({
        air: () => air,
        ground: () => ground,
        depth: () => depth,
        feet: (id) => (id === 1 ? feet : ground_),
        target: () => target,
        zAt: (_x, y) => y,
        zFlyer: () => 998.5,
        wanted: () => true,
        classic: false,
        low: false,
        load,
      }),
    };
  };
  const ground_ = ground;

  it("leaves today's volley alone, draws a picked design once its sheet is in, and loads only that sheet", async () => {
    const texture = Texture.WHITE;
    const load = vi.fn((_url: string) => Promise.resolve(texture));
    const { fx, depth, air } = host(load);
    expect(fx.shoot(0, 1, head, 2, 6, target)).toBe(false);
    expect(load).not.toHaveBeenCalled();
    setSpikeOption("a");
    // the pick starts the load; until it is in, today's volley is drawn
    expect(fx.shoot(0, 1, head, 2, 6, target)).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0]![0]).toContain("/assets/fx/krampusspikes/a.modern.webp");
    expect(fx.shoot(0, 1, head, 2, 6, target)).toBe(true);
    // at the hit (170 ms = 13.6 ticks): line spikes and the cluster in the depth layer, sorted
    fx.update(14);
    const shown = depth.children.filter((child) => child.visible);
    expect(shown.length).toBeGreaterThan(3);
    expect(shown.some((child) => child.zIndex === 999)).toBe(true);
    expect(air.children.length).toBe(1);
    // gone before the next shot
    fx.update(Math.ceil(spikeLastsMs("a", 6) / 12.5) + 1);
    expect(fx.live).toBe(0);
    expect(depth.children.filter((child) => child.visible)).toHaveLength(0);
    fx.destroy();
  });

  it("falls back to today's volley when a sheet fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fx } = host(() => Promise.reject(new Error("404")));
    setSpikeOption("c");
    await Promise.resolve();
    await Promise.resolve();
    expect(fx.shoot(0, 1, head, 2, 6, target)).toBe(false);
    fx.destroy();
  });
});
