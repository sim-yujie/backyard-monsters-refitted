import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AMBIENT_SET, BED_NAMES, CALL_KINDS } from "./ambientSet";

const FOLDER = fileURLToPath(new URL("../../../../server/public/assets/sounds/ambient/shared-asmr/", import.meta.url));
const local = (url: string): string => FOLDER + url.split("/").pop()!.split("?")[0]!;

describe("the shipped sound set (ASMR)", () => {
  it("has every bed and sprite on disk, ogg and mp3", () => {
    for (const name of BED_NAMES) {
      expect(existsSync(local(AMBIENT_SET.beds[name].ogg)), name).toBe(true);
      expect(existsSync(local(AMBIENT_SET.beds[name].mp3)), name).toBe(true);
    }
    for (const kind of CALL_KINDS) {
      expect(existsSync(local(AMBIENT_SET.calls[kind].ogg)), kind).toBe(true);
      expect(existsSync(local(AMBIENT_SET.calls[kind].mp3)), kind).toBe(true);
    }
  });

  it("has the same call table as the folder's sprites.json", () => {
    const table = JSON.parse(readFileSync(FOLDER + "sprites.json", "utf8")) as Record<string, { stereo: boolean; calls: number[][] }>;
    for (const kind of CALL_KINDS) {
      expect(AMBIENT_SET.calls[kind].stereo, kind).toBe(table[kind]!.stereo);
      expect(AMBIENT_SET.calls[kind].calls, kind).toEqual(table[kind]!.calls);
    }
  });
});
