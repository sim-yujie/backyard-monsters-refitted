import { describe, expect, it } from "vitest";
import { antialiasLogLine, antialiasOverride, chooseAntialias } from "./antialias";

const named = (renderer: string | null) => () => ({ textureLimit: 16384, renderer });

const SOFTWARE = [
  "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
  "Google SwiftShader",
  "llvmpipe (LLVM 15.0.7, 256 bits)",
  "ANGLE (Mesa, llvmpipe (LLVM 17.0.6 256 bits), OpenGL 4.5)",
  "softpipe",
  "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)",
  "Apple Software Renderer",
];
const HARDWARE = [
  "ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti (0x00002C05) Direct3D11 vs_5_0 ps_5_0, D3D11)",
  "ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3070/PCIe/SSE2, OpenGL 4.5.0)",
  "Apple GPU",
  "Adreno (TM) 640",
  "Mali-G78",
  "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)",
  "ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)",
];

describe("chooseAntialias", () => {
  for (const name of SOFTWARE) {
    it(`turns antialiasing off on "${name}"`, () => {
      expect(chooseAntialias("", named(name))).toEqual({ antialias: false, renderer: name, reason: "software" });
    });
  }
  for (const name of HARDWARE) {
    it(`keeps antialiasing on "${name}"`, () => {
      expect(chooseAntialias("", named(name))).toEqual({ antialias: true, renderer: name, reason: "default" });
    });
  }

  it("keeps it on when the renderer says nothing", () => {
    expect(chooseAntialias("", named(null)).antialias).toBe(true);
  });

  it("keeps it on when the probe throws", () => {
    const choice = chooseAntialias("", () => {
      throw new Error("no WebGL");
    });
    expect(choice).toEqual({ antialias: true, renderer: null, reason: "default" });
  });

  it("lets ?aa=on force it on in software, and ?aa=off force it off on a card", () => {
    expect(chooseAntialias("?aa=on", named("Google SwiftShader"))).toEqual({
      antialias: true,
      renderer: "Google SwiftShader",
      reason: "url",
    });
    expect(chooseAntialias("?x=1&aa=off", named(HARDWARE[0]!)).antialias).toBe(false);
  });
});

describe("antialiasOverride", () => {
  it("reads on and off, whatever the case, and nothing else", () => {
    expect(antialiasOverride("?aa=on")).toBe(true);
    expect(antialiasOverride("?aa=OFF")).toBe(false);
    expect(antialiasOverride("?aa=1")).toBeNull();
    expect(antialiasOverride("?aa=")).toBeNull();
    expect(antialiasOverride("")).toBeNull();
  });
});

describe("antialiasLogLine", () => {
  it("names the renderer and the choice", () => {
    expect(antialiasLogLine({ antialias: false, renderer: "llvmpipe", reason: "software" })).toBe(
      "[graphics] renderer: llvmpipe; antialias off (software drawing)",
    );
    expect(antialiasLogLine({ antialias: true, renderer: null, reason: "default" })).toBe(
      "[graphics] renderer: unknown; antialias on (default)",
    );
    expect(antialiasLogLine({ antialias: true, renderer: "Apple GPU", reason: "url" })).toBe(
      "[graphics] renderer: Apple GPU; antialias on (set by ?aa=)",
    );
  });
});
