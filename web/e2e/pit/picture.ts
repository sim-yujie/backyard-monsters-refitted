/// <reference types="vite/client" />
import { Application, Rectangle } from "pixi.js";
import "pixi.js/graphics";
import "pixi.js/mesh";
import "pixi.js/sprite-tiling";
import "pixi.js/text";
import "pixi.js/text-bitmap";
import "pixi.js/sprite-nine-slice";
import type { BaseLoadResponse } from "@/api/types";
import { usePlainPictures } from "@/app/plainPictures";
import { gpuTextureLimit } from "@/game/textureLimit";
import { YardRenderer } from "@/game/yard/YardRenderer";
import { readYard } from "@/game/yard/yardModel";

/**
 * Draws a pit floor with the game's own yard drawing, for `shoot.ts`. Traps
 * show, as on one's own yard: a floor's maker is judged with them.
 */
type Row = readonly [type: number, level: number, x: number, y: number];

usePlainPictures();
const app = new Application();
const ready = app.init({ width: 800, height: 600, antialias: true, background: "#11141a", preference: ["webgl"] }).then(() => {
  gpuTextureLimit(app.renderer);
  app.ticker.stop();
  document.querySelector("#host")!.append(app.canvas);
});

const picture = async (rows: readonly Row[], width: number): Promise<string> => {
  await ready;
  const response = {
    type: "inferno",
    baseid: "1",
    savetime: 1,
    currenttime: 1,
    storedata: { ENLI: { q: 5 } },
    buildingdata: Object.fromEntries(rows.map(([t, l, X, Y], id) => [String(id), { t, l, X, Y, id }])),
    buildinghealthdata: {},
    mushrooms: {},
    resources: {},
  } as unknown as BaseLoadResponse;
  const yard = readYard(response);
  const renderer = new YardRenderer();
  app.stage.addChild(renderer.root);
  renderer.attach(app.renderer);
  renderer.show(yard);
  const size = renderer.worldSize();
  const all = { x: -size.width, y: -size.height, width: size.width * 3, height: size.height * 3 };
  renderer.draw(all, 0);
  await renderer.artIn;
  renderer.draw(all, 0);
  app.renderer.render(app.stage);
  // The yard with some ground round it, not the whole empty plot.
  const boxes = yard.buildings.map((building) => building.box);
  const x0 = Math.min(...boxes.map((box) => box.x)) - 120;
  const y0 = Math.min(...boxes.map((box) => box.y)) - 160;
  const frame = {
    x: x0,
    y: y0,
    width: Math.max(...boxes.map((box) => box.x + box.width)) + 120 - x0,
    height: Math.max(...boxes.map((box) => box.y + box.height)) + 90 - y0,
  };
  const canvas = app.renderer.extract.canvas({
    target: renderer.root,
    frame: new Rectangle(frame.x, frame.y, frame.width, frame.height),
    resolution: width / frame.width,
    clearColor: "#11141a",
  }) as HTMLCanvasElement;
  const url = canvas.toDataURL("image/jpeg", 0.9);
  app.stage.removeChild(renderer.root);
  renderer.destroy();
  return url;
};

Object.assign(window, { pitPicture: picture });
