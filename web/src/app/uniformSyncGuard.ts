/**
 * Keeps Pixi's uniform upload from throwing after a lost WebGL context comes back.
 *
 * Pixi's WebGL renderer writes each uniform group with a generated function that looks every
 * uniform up in the program's table (`ud["uAlpha"].value`, `ud["uProjectionMatrix"].location`).
 * It keeps that function per group and program (`GlUniformGroupSystem._uniformGroupSyncHash`) for
 * the renderer's whole life, but rebuilds the program's table on every new context
 * (`GlShaderSystem.contextChange`). When the table is rebuilt on a context that is lost again (a
 * phone that lost the game's graphics while the tab was hidden, the Facebook in-app browser), the
 * GPU answers "no uniforms", the table is empty, and the old function threw
 * `Cannot read properties of undefined (reading 'value')` / `(reading 'location')` every frame
 * (live, Nov-Dec 2026: 69 + 36 reports, right after "WebGL context lost" reports from the same
 * players). Still so in Pixi 8.23.
 *
 * The guard builds the function from the very table it is run with, and keeps it per table: a new
 * table (new context) gets its own. A uniform the table lacks is skipped, as Pixi already does
 * when it builds the function for a program without it; with the context gone nothing is drawn
 * anyway, and when the context comes back Pixi rebuilds the table and the uniforms are sent again.
 */
import type { Renderer } from "pixi.js";

type SyncFunction = (ud: unknown, uv: unknown, renderer: unknown, syncData: unknown) => void;
type UniformTable = Record<string, unknown>;

/** What the guard uses of a uniform group (Pixi's `UniformGroup`). */
interface GroupLike {
  readonly uniforms: Record<string, unknown>;
  readonly _signature: number | string;
}

/** What the guard uses of Pixi's `GlUniformGroupSystem` (8.x). */
interface UniformGroupSystemLike {
  _getUniformSyncFunction: (group: GroupLike, program: unknown) => SyncFunction;
  _generateUniformsSync: (group: GroupLike, uniformData: UniformTable) => SyncFunction;
}

/** What the guard uses of Pixi's `GlShaderSystem` (8.x). */
interface ShaderSystemLike {
  _getProgramData: (program: unknown) => { uniformData?: UniformTable } | undefined;
}

const GUARDED = Symbol("uniformSyncGuard");

/**
 * Guards the renderer's uniform upload (see the file comment). Does nothing for a WebGPU renderer
 * or a Pixi whose WebGL systems are laid out differently; returns whether it is in place.
 */
export const guardUniformSync = (renderer: Renderer): boolean => {
  const parts = renderer as unknown as { uniformGroup?: unknown; shader?: unknown };
  const system = parts.uniformGroup as (UniformGroupSystemLike & { [GUARDED]?: true }) | undefined;
  const shader = parts.shader as ShaderSystemLike | undefined;
  if (
    !system ||
    !shader ||
    typeof system._getUniformSyncFunction !== "function" ||
    typeof system._generateUniformsSync !== "function" ||
    typeof shader._getProgramData !== "function"
  ) {
    return false;
  }
  if (system[GUARDED]) return true;
  system[GUARDED] = true;

  // Functions per table (a table lives as long as its program on one context), then per group
  // shape; the same source is made once per shape and set of uniforms present.
  const byTable = new WeakMap<object, Map<number | string, SyncFunction>>();
  const made = new Map<string, SyncFunction>();
  const generate = system._generateUniformsSync.bind(system);

  system._getUniformSyncFunction = (group, program) => {
    const table = shader._getProgramData(program)?.uniformData;
    if (!table) return generate(group, {});
    let forTable = byTable.get(table);
    if (!forTable) {
      forTable = new Map();
      byTable.set(table, forTable);
    }
    let sync = forTable.get(group._signature);
    if (!sync) {
      const present = Object.keys(group.uniforms).map((name) => (table[name] ? `${name}+` : name));
      const id = `${group._signature}|${present.join(",")}`;
      sync = made.get(id);
      if (!sync) {
        sync = generate(group, table);
        made.set(id, sync);
      }
      forTable.set(group._signature, sync);
    }
    return sync;
  };
  return true;
};
