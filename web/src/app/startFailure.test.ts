import { describe, expect, it } from "vitest";
import {
  isBraveBrowser,
  isRendererFailure,
  pixiWebglCheck,
  startFailureDetail,
  startFailureHint,
  startFailureMessage,
  startFailureReason,
  type StartFailureFacts,
} from "./startFailure";

const canvasWith = (getContext: (kind: string, options?: unknown) => unknown) =>
  () => ({ getContext }) as unknown as HTMLCanvasElement;

const glWith = (stencil: boolean) => ({
  getContextAttributes: () => ({ stencil }),
  getExtension: () => ({ loseContext: () => undefined }),
});

const facts = (over: Partial<StartFailureFacts> = {}): StartFailureFacts => ({ brave: false, webgl: "ok", webgpu: true, ...over });

describe("isBraveBrowser", () => {
  it("is Brave only with navigator.brave", () => {
    expect(isBraveBrowser({ brave: { isBrave: () => Promise.resolve(true) } })).toBe(true);
    expect(isBraveBrowser({ userAgent: "Chrome/159" })).toBe(false);
    expect(isBraveBrowser(undefined)).toBe(false);
  });
});

describe("pixiWebglCheck", () => {
  it("asks for WebGL 1 with a stencil buffer, as Pixi does", () => {
    let asked: unknown[] = [];
    expect(pixiWebglCheck(canvasWith((...args) => ((asked = args), glWith(true))))).toBe("ok");
    expect(asked[0]).toBe("webgl");
    expect(asked[1]).toMatchObject({ stencil: true });
  });

  it("names a context without a stencil buffer, none at all, and a throw", () => {
    expect(pixiWebglCheck(canvasWith(() => glWith(false)))).toBe("no stencil");
    expect(pixiWebglCheck(canvasWith(() => null))).toBe("no context");
    expect(
      pixiWebglCheck(
        canvasWith(() => {
          throw new Error("WebGL is disabled");
        }),
      ),
    ).toBe("threw: WebGL is disabled");
  });
});

describe("the dashboard row", () => {
  it("keeps the error's name and words in the message", () => {
    expect(startFailureMessage(new TypeError("x is undefined"))).toBe("Start failed: TypeError: x is undefined");
    expect(startFailureMessage(new Error("No available renderer for the current environment"))).toBe(
      "Start failed: No available renderer for the current environment",
    );
    expect(startFailureReason("plain words")).toBe("plain words");
  });

  it("puts the facts before the stack", () => {
    const error = new Error("boom");
    error.stack = "Error: boom\n    at start (index.js:1:1)";
    expect(startFailureDetail(error, facts({ brave: true, webgl: "no stencil", webgpu: false }))).toBe(
      "brave=yes; webgl=no stencil; webgpu=no\nError: boom\n    at start (index.js:1:1)",
    );
    expect(startFailureDetail("words", facts())).toBe("brave=no; webgl=ok; webgpu=yes");
  });
});

describe("startFailureHint", () => {
  const renderer = new Error("No available renderer for the current environment");

  it("tells Brave players to try with Shields off, and graphics acceleration for a renderer failure", () => {
    expect(startFailureHint(new TypeError("x"), facts({ brave: true }))).toContain("Turn Shields off for this site");
    const hint = startFailureHint(renderer, facts({ brave: true }));
    expect(hint).toContain("Turn Shields off");
    expect(hint).toContain("graphics acceleration");
  });

  it("points others at graphics acceleration only for a renderer failure", () => {
    expect(isRendererFailure(renderer)).toBe(true);
    expect(startFailureHint(renderer, facts())).toContain("hardware acceleration");
    expect(startFailureHint(new TypeError("x is undefined"), facts())).toBeNull();
  });
});
