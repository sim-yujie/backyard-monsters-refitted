// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { CellType, type MapCell } from "@/api/types";
import { MarkerFilter } from "../markerPins";
import { NO_FILTER } from "../mapFilter";
import type { ZoneRecord } from "../ZoneStore";
import { ClusterLayer } from "./ClusterLayer";

/**
 * The tokens' elements while the map zooms (bug #120). The page's styles hold `:has()` rules on
 * `[hidden]`, `:empty` and changed children, so any of those on a token makes the browser work out
 * the whole page's styles again, on every frame of a zoom.
 */
const owned = (mine: boolean): MapCell =>
  ({ uid: mine ? 1 : 2, b: CellType.OUTPOST, bid: "1", i: 120, mine: mine ? 1 : 0, n: "someone", l: 5, d: 0, dm: 0, aid: 0, fr: 0, p: 0, lo: 0 }) as unknown as MapCell;

const zone = (): ZoneRecord => {
  const data: Record<string, Record<string, MapCell>> = {};
  for (let x = 0; x < 10; x++) {
    data[x] = {};
    for (let y = 0; y < 10; y++) data[x]![y] = owned((x + y) % 3 === 0);
  }
  return { id: 0, originX: 0, originY: 0, data: data as unknown as ZoneRecord["data"], fetchedAt: 0 };
};

const layerAt = (camera: { zoom: number; x: number; y: number }) => {
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  const zones = [zone()];
  return new ClusterLayer({
    filter: new MarkerFilter(),
    groupBorders: () => undefined,
    quietBorders: () => undefined,
    zones: () => zones,
    getCell: (col, row) => (zones[0]!.data as unknown as Record<string, Record<string, MapCell>>)[col]?.[row],
    cellsVersion: () => 1,
    viewer: () => ({ myAlliance: null, filter: NO_FILTER }) as never,
    camera: () => camera,
    projectionKey: () => "flat",
    project: (x, y, out) => {
      out.x = (x - camera.x) * camera.zoom;
      out.y = (y - camera.y) * camera.zoom;
      return true;
    },
    viewport: () => ({ width: 360, height: 667 }),
    obstacles: () => [],
    zoomToFit: () => undefined,
    openCell: () => undefined,
    scaleAt: () => 1,
    squash: () => 1,
    canvas,
  });
};

const shownTokens = () => [...document.querySelectorAll<HTMLElement>(".mc")].filter((el) => el.style.display !== "none");

describe("ClusterLayer while zooming", () => {
  afterEach(() => document.body.replaceChildren());

  it("shows, hides and recounts its tokens without a `hidden` attribute, an emptied count or a swapped node", async () => {
    const camera = { zoom: 0.45, x: -100, y: -100 };
    const layer = layerAt(camera);
    const counts = new Set<number>();
    const words = new Set<string>();
    // Once through every zoom, so every token there will be is made.
    for (let zoom = 0.45; zoom > 0.2; zoom -= 0.01) {
      camera.zoom = zoom;
      layer.update();
    }
    const seen: MutationRecord[] = [];
    const watch = new MutationObserver((records) => seen.push(...records));
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    for (let zoom = 0.2; zoom < 0.6; zoom += 0.01) {
      camera.zoom = zoom;
      layer.update();
      counts.add(shownTokens().length);
      for (const token of shownTokens()) {
        const count = token.querySelector<HTMLElement>(".mc__n")!;
        if (count.style.display !== "none") words.add(count.textContent ?? "");
      }
    }
    seen.push(...watch.takeRecords());
    watch.disconnect();
    // The tokens really came, went and changed.
    expect(counts.size).toBeGreaterThan(1);
    expect(words.size).toBeGreaterThan(1);
    expect(words.has("")).toBe(false);
    expect(seen.filter((one) => one.type === "childList")).toEqual([]);
    expect(seen.filter((one) => one.attributeName === "hidden")).toEqual([]);
    layer.destroy();
  });
});
