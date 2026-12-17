import { describe, expect, test } from "bun:test";

import { errorLevelOf, foldKey, foldTitle, sortError, WHY, type SortInput } from "./errorSort.js";

/**
 * The Errors list's three lists and folding (owner, 17 Dec 2026, desk card
 * server-tidy1): every message here is taken from the live error table on
 * that day (numbers, ids and devices as they were), so the rules are tested
 * against what players' games really send.
 */

const browser = (message: string, place = "", stack = "", level: SortInput["level"] = "error"): SortInput => ({
  source: "browser",
  level,
  message,
  place,
  stack,
});
const server = (message: string, place = "bymr"): SortInput => ({ source: "server", level: "error", message, place, stack: "" });
const bucketOf = (input: SortInput) => sortError(input).bucket;

/** Pixi's shader code, run through eval inside the game's own WebGLRenderer chunk: the game's code. */
const PIXI_EVAL =
  "TypeError: Cannot read properties of undefined (reading 'value')\n    at eval (eval at St (https://play.bymrevamped.com/static/WebGLRenderer-DZWFJz8P.js:155:29), <anonymous>:3:15)";

const MAP_PLAIN_POWERVR =
  "Graphics: map on plain tiles here, its loading failed at Low too: Map Room 2 (player's Quality low) | gpu ANGLE (Imagination Technologies, PowerVR Rogue GE8320, OpenGL ES 3.2) | max texture 4096 | memory 3 GB | quality low (default) | dpr 2 | screen 360x800 | Android 11, Chrome 131";
const MAP_PLAIN_ADRENO =
  "Graphics: map on plain tiles here, its loading failed at Low too: Map Room 2 (player's Quality low) | gpu ANGLE (Qualcomm, Adreno (TM) 710, OpenGL ES 3.2) | max texture 8192 | memory 8 GB | quality low (chosen) | dpr 2.63 | screen 412x915 | Android 14, Chrome 131";
const MAP_LOW =
  "Graphics: map held at Low here, its loading never finished: Map Room 2 (player's Quality high) | gpu ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A8) Direct3D11 vs_5_0 ps_5_0, D3D11) | max texture 16384 | memory 8 GB | quality high (default) | dpr 1.25 | screen 1536x864 | Windows, Chrome 131";
const PICTURE_FLY =
  "Graphics: picture did not load: monsters/fly_4-repaint.png (@2x) (InvalidStateError: The source image could not be decoded.) | gpu Mali-G52 MC2 | max texture 4096 | memory 2 GB | quality medium (default) | dpr 2.75 | screen 393x873 | Android 11 SM-A125F, Chrome 120";
const PICTURE_APE =
  "Graphics: picture did not load: monsters/ape_3-repaint.png (1x) (Error: Failed to load (url)) | gpu Apple GPU | max texture 16384 | memory unknown | quality medium (default) | dpr 3 | screen 390x844 | iPhone iOS 17.5, Safari 17";

describe("graphics fallbacks are info, not errors", () => {
  test("known by their words, whatever the client says (older clients send them as errors)", () => {
    expect(errorLevelOf("error", "GraphicsOffError: Graphics off: no WebGL context (No available renderer for the current environment)")).toBe("info");
    expect(errorLevelOf("error", MAP_PLAIN_POWERVR)).toBe("info");
    expect(errorLevelOf("error", MAP_LOW)).toBe("info");
    expect(errorLevelOf("error", "Graphics: graphics lowered to keep the game smooth: yard weather")).toBe("info");
  });

  test("a later client's info is kept as info; real faults stay errors", () => {
    expect(errorLevelOf("info", "Graphics: graphics lowered to keep the game smooth: map mapPlain")).toBe("info");
    expect(errorLevelOf("error", PICTURE_FLY)).toBe("error");
    expect(errorLevelOf("rejection", "Unhandled rejection: TypeError: Cannot read properties of null (reading 'clear')")).toBe("error");
  });

  test("info goes to Watch, never Needs action", () => {
    expect(sortError(browser(MAP_PLAIN_POWERVR, "", "", "info"))).toEqual({ bucket: "watch", why: WHY.fallback });
  });
});

describe("Needs action: the game's own code and the server", () => {
  test("browser errors whose stack names the game's files", () => {
    expect(
      bucketOf(
        browser(
          "Unhandled rejection: TypeError: Cannot read properties of null (reading 'clear')",
          "",
          "TypeError: Cannot read properties of null (reading 'clear')\n    at Et._callContextMethod (https://play.bymrevamped.com/static/index-yZRK5sGZ.js:568:10933)"
        )
      )
    ).toBe("action");
    expect(bucketOf(browser("TypeError: Cannot read properties of undefined (reading 'value')", "/:13:21", PIXI_EVAL))).toBe("action");
    expect(
      bucketOf(browser("TypeError: this.visib聬eItems is not a function", "/static/gameScenes-BidyRtTn.js:471:25930", "at Hfe.refresh"))
    ).toBe("action");
  });

  test("an error that says nothing of where it happened is not called anyone else's", () => {
    expect(bucketOf(browser("Unhandled rejection: {}"))).toBe("action");
    expect(bucketOf(browser("SyntaxError: Unexpected end of script"))).toBe("action");
  });

  test("server failures", () => {
    expect(
      sortError(server("Unhandled error on POST /base/save: Error: Battle replay worker failed: SyntaxError: Unexpected keyword 'else'", "POST /base/save"))
    ).toEqual({ bucket: "action", why: WHY.crash });
    expect(bucketOf(server("Alliance shout (goal_set) failed for alliance 4: DriverException: Transaction is already committed"))).toBe("action");
    expect(
      bucketOf(server("Unhandled error on POST /worldmapv2/takeoverCell: DeadlockException: deadlock detected - detail: Process 1449802 waits for ShareLock"))
    ).toBe("action");
    expect(
      bucketOf(server("Finalising the abandoned attack on 37996 failed: ReplayTimeoutError: The battle replay did not finish within 20000 ms"))
    ).toBe("action");
  });

  test("a page safety report about something the game's own script asked for", () => {
    expect(
      sortError(browser("CSP: font-src blocked fonts.gstatic.com", "/", "enforce | from play.bymrevamped.com/static/index-B5Jr0v-L.js:510:5639 | status 200"))
    ).toEqual({ bucket: "action", why: WHY.cspOurs });
  });
});

describe("Watch: not crashes", () => {
  test("graphics trouble on some devices", () => {
    expect(sortError(browser(PICTURE_FLY))).toEqual({ bucket: "watch", why: WHY.graphics });
    expect(
      bucketOf(browser("Graphics: WebGL context lost: game canvas (after 24 s on the page, not restored in 10 s, tab visible) | gpu ANGLE (Qualcomm, Adreno (TM) 610, OpenGL ES 3.2)"))
    ).toBe("watch");
  });

  test("a dropped connection, or an old page after an update", () => {
    for (const message of [
      "TypeError: Failed to fetch dynamically imported module: https://play.bymrevamped.com/static/gameScenes-BNosXeza.js",
      "TypeError: error loading dynamically imported module: https://play.bymrevamped.com/static/gameScenes-rC_adzuu.js",
      "TypeError: Importing a module script failed.",
      "Error: Unable to preload CSS for /static/gameScenes-CrW8zzm0.css",
      "Unhandled rejection: NetworkError: Could not reach https://api.bymrevamped.com/worldmapv2/sight",
      "Unhandled rejection: TypeError: Load failed",
    ]) {
      expect(sortError(browser(message))).toEqual({ bucket: "watch", why: WHY.connection });
    }
  });

  test("the server refusing as meant to", () => {
    expect(bucketOf(server("Error resetting password: ClientSafeError: Could not authenticate"))).toBe("watch");
    expect(bucketOf(server("Error resetting password: TokenExpiredError: jwt expired"))).toBe("watch");
    expect(bucketOf(server("Unhandled app error on POST /base/save: Error: Request timeout", "POST /base/save"))).toBe("watch");
    expect(sortError(server("Tutorial: stuck at attack: phone 17 of 78 new players (22%)"))).toEqual({ bucket: "watch", why: WHY.serverNote });
  });

  test("a page safety report from outside the game with nothing else known", () => {
    expect(sortError(browser("CSP: connect-src blocked data", "/", "enforce | status 200"))).toEqual({ bucket: "watch", why: WHY.cspUnknown });
  });
});

describe("Noise: browser add-ons and apps", () => {
  test("add-ons' own scripts", () => {
    for (const [message, place] of [
      ["TypeError: undefined is not an object (evaluating 'window.__firefox__.reader')", "/:1:19"],
      ["TypeError: undefined is not an object (evaluating 'window.__firefox__.playlistLongPressed_68EC03D522E44479AC4937F6A31431E6')", "/:1:19"],
      ["ReferenceError: Can't find variable: __firefox__", "/:1:12"],
      ["ReferenceError: Can't find variable: DarkReader", "/:1:11"],
      ["ReferenceError: WebViewJavascriptBridge is not defined", "/?fbclid=IwdGRjcAWPbhdjbGNrBY9t-GV4dG4DYWVtAjExAHB"],
      ["ReferenceError: xbrowser is not defined", ""],
      ['Unhandled rejection: {"code":4900,"message":"The provider is disconnected from all chains."}', ""],
    ] as const) {
      expect(sortError(browser(message, place))).toEqual({ bucket: "noise", why: WHY.addOn });
    }
  });

  test("a stack that names none of the game's files", () => {
    expect(sortError(browser("TypeError: la is not a function. (In 'la(a)', 'la' is undefined)", "/:1:2045", "la@:1:2045"))).toEqual({
      bucket: "noise",
      why: WHY.notOurs,
    });
  });

  test("page safety reports the game's own rules would allow, or about code an app put into the page", () => {
    for (const host of ["play.bymrevamped.com", "cdn.bymrevamped.com", "api.bymrevamped.com"]) {
      expect(sortError(browser(`CSP: img-src blocked ${host}`, "/", "enforce | status 200"))).toEqual({ bucket: "noise", why: WHY.cspOthers });
    }
    expect(sortError(browser("CSP: script-src-elem blocked inline", "/", "enforce | status 200"))).toEqual({ bucket: "noise", why: WHY.cspInjected });
    expect(
      sortError(browser("CSP: script-src-elem blocked connect.facebook.net", "/", "enforce | from play.bymrevamped.com/:1:247 | status 200"))
    ).toEqual({ bucket: "noise", why: WHY.cspInjected });
  });
});

describe("near-copies fold into one group", () => {
  const key = (input: SortInput) => foldKey(input.source, sortError(input).bucket, input.message);

  test("a graphics entry folds by what happened, whatever the device, Quality, room or picture", () => {
    expect(key(browser(MAP_PLAIN_POWERVR, "", "", "info"))).toBe(key(browser(MAP_PLAIN_ADRENO, "", "", "info")));
    expect(foldTitle(MAP_PLAIN_POWERVR)).toBe("Graphics: map on plain tiles here, its loading failed at Low too");
    expect(key(browser(PICTURE_FLY))).toBe(key(browser(PICTURE_APE)));
    expect(foldTitle(PICTURE_APE)).toBe("Graphics: picture did not load");
    const smooth = ["yard weather", "map mapPlain", "yard low", "map mapLow"].map((step) =>
      key(browser(`Graphics: graphics lowered to keep the game smooth: ${step}`, "", "", "info"))
    );
    expect(new Set(smooth).size).toBe(1);
  });

  test("different kinds of graphics entry stay apart", () => {
    expect(key(browser(MAP_PLAIN_POWERVR, "", "", "info"))).not.toBe(key(browser(MAP_LOW, "", "", "info")));
  });

  test("ids, numbers and build hashes are made alike; the place is left out", () => {
    const ids = [
      "TypeError: undefined is not an object (evaluating 'window.__firefox__.playlistLongPressed_68EC03D522E44479AC4937F6A31431E6')",
      "TypeError: undefined is not an object (evaluating 'window.__firefox__.playlistLongPressed_74B410FAD3264D9BA69AA858741C825A')",
      "TypeError: undefined is not an object (evaluating 'window.__firefox__.reader')",
      "ReferenceError: Can't find variable: __firefox__",
    ];
    expect(new Set(ids.map((m) => key(browser(m, "/:1:19")))).size).toBe(1);
    expect(key(browser("TypeError: Cannot read properties of undefined (reading 'value')", "/:13:21", PIXI_EVAL))).toBe(
      key(browser("TypeError: Cannot read properties of undefined (reading 'value')", "/?fbclid=IwdGRzaAVW4JNjbGNrBVbf3mV4dG4DYWVtAjExAHB", PIXI_EVAL))
    );
    expect(key(server("Finalising the abandoned attack on 6892 failed: Error: Battle replay worker failed: SyntaxError: Unexpected keyword 'else'"))).toBe(
      key(server("Finalising the abandoned attack on 6893 failed: Error: Battle replay worker failed: SyntaxError: Unexpected keyword 'else'"))
    );
  });

  test("the same thing in different browsers' words folds under one title", () => {
    const module = [
      "TypeError: Failed to fetch dynamically imported module: https://play.bymrevamped.com/static/gameScenes-BNosXeza.js",
      "TypeError: error loading dynamically imported module: https://play.bymrevamped.com/static/gameScenes-rC_adzuu.js",
      "TypeError: Importing a module script failed.",
    ];
    expect(new Set(module.map((m) => key(browser(m)))).size).toBe(1);
  });

  test("different messages, sources and lists stay apart", () => {
    expect(key(browser("TypeError: Cannot read properties of undefined (reading 'value')", "/:13:21", PIXI_EVAL))).not.toBe(
      key(browser("TypeError: Cannot read properties of undefined (reading 'location')", "/:13:42", PIXI_EVAL))
    );
    // The same words from an add-on (Noise) and from the game (Needs action) are not one group.
    expect(key(browser("TypeError: Cannot read properties of undefined (reading 'value')", "/:13:21", "x@:1:2"))).not.toBe(
      key(browser("TypeError: Cannot read properties of undefined (reading 'value')", "/:13:21", PIXI_EVAL))
    );
    expect(foldKey("browser", "action", "boom")).not.toBe(foldKey("server", "action", "boom"));
  });
});
