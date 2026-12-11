import { useEffect, useState } from "react";
import { continueRender, delayRender, staticFile } from "remotion";

// Titan One (SIL OFL 1.1, public/fonts/titan-one-OFL.txt), the game's own display face, as in the beta 3 trailer.
export const FONT = "Titan One";
const face = typeof FontFace === "undefined" ? null : new FontFace(FONT, `url(${staticFile("fonts/titan-one-latin.woff2")}) format("woff2")`);
const fontReady = face ? face.load().then((f) => (document.fonts as unknown as { add: (f: FontFace) => void }).add(f)) : Promise.resolve();

/** Holds the render until Titan One is loaded, so no frame shows a fallback font. */
export const useFont = () => {
  const [handle] = useState(() => delayRender("Titan One"));
  useEffect(() => {
    fontReady.then(() => continueRender(handle));
  }, [handle]);
};
