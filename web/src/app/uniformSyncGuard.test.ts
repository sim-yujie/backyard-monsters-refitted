import { GlUniformGroupSystem, Matrix, UniformGroup, type Renderer } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { guardUniformSync } from "./uniformSyncGuard";

/**
 * Pixi's real uniform system, on a stand-in renderer whose program table can be swapped, as Pixi's
 * shader system does on a new context (`GlShaderSystem.contextChange`).
 */
const setup = () => {
  const gl = { uniform1f: vi.fn(), uniformMatrix3fv: vi.fn() };
  const program = {
    _key: "program-1",
    _uniformData: {
      uAlpha: { name: "uAlpha", type: "f32", size: 1 },
      uProjectionMatrix: { name: "uProjectionMatrix", type: "mat3x3<f32>", size: 1 },
    } as Record<string, unknown>,
  };
  const fullTable = () => ({
    uAlpha: { location: { at: "alpha" }, value: 0 },
    uProjectionMatrix: { location: { at: "projection" }, value: null },
  });
  let programData = { uniformData: fullTable() as Record<string, unknown>, uniformDirtyGroups: {} };
  const renderer: Record<string, unknown> = { gl, shader: { _getProgramData: () => programData } };
  const system = new GlUniformGroupSystem(renderer as never);
  renderer.uniformGroup = system;
  const changeContext = () => (system as unknown as { contextChange: (gl: unknown) => void }).contextChange(gl);
  changeContext();
  const group = new UniformGroup({
    uAlpha: { value: 1, type: "f32" },
    uProjectionMatrix: { value: new Matrix(), type: "mat3x3<f32>" },
  });
  const sync = () => system.updateUniformGroup(group, program as never, {} as never);
  /** A new context whose program came back with `table` (empty: it was lost again at once). */
  const newContext = (table: Record<string, unknown>) => {
    program._uniformData = Object.fromEntries(Object.keys(table).map((name) => [name, { name, type: "f32", size: 1 }]));
    programData = { uniformData: table, uniformDirtyGroups: {} };
    changeContext();
  };
  return { gl, renderer, system, group, sync, newContext, fullTable };
};

describe("guardUniformSync", () => {
  it("Pixi alone throws when the program comes back without its uniforms (the live error)", () => {
    const { sync, newContext } = setup();
    sync();
    newContext({});
    expect(sync).toThrow(/Cannot read properties of undefined \(reading '(value|location)'\)/);
  });

  it("with the guard, a program without its uniforms is skipped instead of throwing", () => {
    const { renderer, sync, newContext, gl } = setup();
    expect(guardUniformSync(renderer as unknown as Renderer)).toBe(true);
    sync();
    expect(gl.uniform1f).toHaveBeenCalledWith({ at: "alpha" }, 1);
    newContext({});
    gl.uniform1f.mockClear();
    gl.uniformMatrix3fv.mockClear();
    expect(sync).not.toThrow();
    expect(gl.uniform1f).not.toHaveBeenCalled();
    expect(gl.uniformMatrix3fv).not.toHaveBeenCalled();
  });

  it("sends the uniforms again to the program of the next good context", () => {
    const { renderer, sync, newContext, gl, fullTable } = setup();
    guardUniformSync(renderer as unknown as Renderer);
    sync();
    newContext({});
    sync();
    newContext(fullTable());
    gl.uniform1f.mockClear();
    gl.uniformMatrix3fv.mockClear();
    sync();
    expect(gl.uniform1f).toHaveBeenCalledWith({ at: "alpha" }, 1);
    expect(gl.uniformMatrix3fv).toHaveBeenCalledWith({ at: "projection" }, false, expect.anything());
  });

  it("does nothing for a renderer without Pixi's WebGL systems (WebGPU)", () => {
    expect(guardUniformSync({} as Renderer)).toBe(false);
    expect(guardUniformSync({ uniformGroup: {}, shader: {} } as unknown as Renderer)).toBe(false);
  });

  it("is put in place once", () => {
    const { renderer, system } = setup();
    guardUniformSync(renderer as unknown as Renderer);
    const first = (system as unknown as { _getUniformSyncFunction: unknown })._getUniformSyncFunction;
    expect(guardUniformSync(renderer as unknown as Renderer)).toBe(true);
    expect((system as unknown as { _getUniformSyncFunction: unknown })._getUniformSyncFunction).toBe(first);
  });
});
