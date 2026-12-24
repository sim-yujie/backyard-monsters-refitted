import type { RaidResult } from "@/api/raid";
import type { WaveStatus } from "@/api/waves";
import { classicLook, setClassicLook } from "@/game/classicLook";
import { showWaveResult } from "./WaveScreens";

/**
 * DEV and the layout check: what Brukkarg says after wave `wave`, then the
 * wave's result, in the look asked for. Nothing is sent to the server.
 * Returns its close, which puts the look back.
 */
export const previewBrukkargTalk = (
  host: HTMLElement,
  wave = 10,
  kind: "beaten" | "lost" | "gloat" = "beaten",
  look?: "modern" | "classic",
): (() => void) => {
  const root = document.documentElement;
  const was = { classic: classicLook(), skin: root.dataset["skin"] };
  if (look) {
    setClassicLook(look === "classic");
    root.dataset["skin"] = "scrap";
  }
  const before = new Set(host.children);
  const beaten = kind === "beaten";
  const result = {
    id: "preview", tribe: "wave", at: 0, defended: false, health: beaten ? 0.8 : 0.06, stolen: { r1: 0, r2: 0, r3: 0, r4: 0 }, shiny: 0, damaged: [1, 2, 3], housedLost: 0,
    wave: {
      event: "brukwar", run: "preview", wave, waves: 25, firstBonusWave: 26, totemType: null, beaten, surrendered: false,
      next: beaten ? (wave < 25 ? wave + 1 : null) : wave, glimmers: beaten ? 5 : 0,
      ...(kind === "lost" || (beaten && wave % 5 === 0 && wave < 25) ? { talk: kind === "lost" ? "lost" : "beaten" } : {}),
    },
  } as RaidResult;
  void showWaveResult(host, result, { onNext: () => undefined }, {
    answer: async (_run, _wave, answer) => ({ error: 0, taken: true, wave: { harder: answer === "trash" } as WaveStatus }),
  });
  return () => {
    for (const child of [...host.children]) if (!before.has(child)) child.remove();
    if (!look) return;
    setClassicLook(was.classic);
    if (was.skin === undefined) delete root.dataset["skin"];
    else root.dataset["skin"] = was.skin;
  };
};
