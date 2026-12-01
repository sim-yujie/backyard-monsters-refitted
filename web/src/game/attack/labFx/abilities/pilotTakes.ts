import type { LabFxSheet } from "../kit";
import type { FinkKit } from "./C4";
import type { WhirlKit } from "./C7";

/**
 * The pilot's other two takes for Fink and Bandito (owner's grilling, 30 Nov
 * 2026), kept so `?labfx=a` and `?labfx=c` still show them beside the
 * owner's pick, take B. Frozen: no other ability has a kit in them. Art
 * direction by neon, painted by Codex sol (`art-samples/labfx/prompts.md`),
 * each take one combined sheet, `server/public/assets/fx/labfx/<take>.<look>.webp`.
 *
 * Take A, "Razor & Gore": serrated light slashes with painted gore: a scythe
 * slash and a claw tear on each of Fink's extra targets, ichor or gore thrown
 * off from level 2; Bandito's twin torn wind blades and a bloody bone-claw
 * rake whirling at his feet, grit and gore slung out from level 2.
 *
 * Take C, "Savage Sculpted": chunky painted weapons in the Chest Pound's
 * vein: chitin pincers biting shut on each of Fink's extra targets with a
 * white-hot core, a comet darting from Fink from level 2; Bandito's two
 * ivory sabres whirling over a turning vortex, dust and turf kicked out from
 * level 2.
 */

const SHEET_A: LabFxSheet = {
  cells: ["scythe", "tear", "wind", "sparks", "ichor", "gore", "rake", "grit"],
  columns: 6,
  reach: { scythe: 1.002, tear: 1.223, wind: 0.991, sparks: 0.943, ichor: 1.179, gore: 1.194, rake: 1.095, grit: 1.157 },
  path: (classic) => `/assets/fx/labfx/a.${classic ? "classic" : "modern"}.webp`,
};

export const FINK_A: FinkKit = {
  sheet: SHEET_A,
  pieces: [
    { cell: "scythe", light: true, tint: "main", blend: "normal", alpha: 0.8, from: 1, low: true, at: "target", size: [40, 56], delay: 0, life: 200, hold: 0.5, aim: 90, spin: 35 },
    { cell: "tear", light: true, tint: "core", from: 1, low: false, at: "target", size: [22, 40], delay: 25, life: 155, hold: 0.35 },
    { cell: "ichor", light: false, tint: "solid", from: 2, low: true, at: "target", size: [26, 36], delay: 20, life: 260, hold: 0.55, push: 14, arc: 6 },
    { cell: "gore", light: false, tint: "solid", from: 3, low: false, at: "target", size: [18, 24], delay: 45, life: 220, hold: 0.5, push: 18, arc: 10, aim: 0 },
  ],
  modern: { main: [0x19d3e8, 0x14a8c0], core: [0xffffff, 0x3af5ec], accent: [0xff6ad5], hit: 0x3af5ec },
  classic: { main: [0x4c9a96, 0x3e807c], core: [0xd8e0dc, 0x5fa8a3], accent: [0xa8648f], hit: 0x5fa8a3 },
};

export const BANDITO_A: WhirlKit = {
  sheet: SHEET_A,
  pieces: [
    { cell: "wind", light: true, tint: "main", blend: "normal", alpha: 0.55, from: 1, low: true, plane: "flat", copies: 2, size: [0.8, 0.92], delay: 0, life: 280, hold: 0.55, spin: 300 },
    { cell: "rake", light: false, tint: "solid", from: 1, low: true, plane: "flat", orbit: 0.36, size: [0.45, 0.55], delay: 35, life: 260, hold: 0.5, spin: 240 },
    { cell: "grit", light: false, tint: "solid", from: 2, low: false, plane: "fling", size: [20, 32], delay: 30, life: 260, hold: 0.4, radial: [0.3, 0.62], arc: 8 },
    { cell: "gore", light: false, tint: "solid", from: 3, low: false, plane: "fling", size: [16, 22], delay: 50, life: 240, hold: 0.4, radial: [0.35, 0.7], arc: 12 },
  ],
  modern: { main: [0x8a1820, 0x6e1118], core: [0xfff4ea, 0xe8dcc4], accent: [0xff3a3a], hit: 0xe83e46 },
  classic: { main: [0x6a2224, 0x59181a], core: [0xd8d2c4], accent: [0xa33d42], hit: 0xa33d42 },
};

const SHEET_C: LabFxSheet = {
  cells: ["pincers", "starburst", "spike", "sabre", "dust", "rocks", "core", "comet", "swirl"],
  columns: 6,
  reach: { pincers: 0.928, starburst: 1.034, spike: 1.209, sabre: 1.253, dust: 1.122, rocks: 1.078, core: 0.948, comet: 0.886, swirl: 0.94 },
  path: (classic) => `/assets/fx/labfx/c.${classic ? "classic" : "modern"}.webp`,
};

export const FINK_C: FinkKit = {
  sheet: SHEET_C,
  pieces: [
    { cell: "pincers", light: false, tint: "solid", from: 1, low: true, at: "target", size: [24, 54], delay: 0, life: 220, hold: 0.55, aim: -90, jitter: 50 },
    { cell: "core", light: true, tint: "core", alpha: 0.55, from: 1, low: false, at: "target", size: [20, 32], delay: 25, life: 140, hold: 0.3 },
    { cell: "comet", light: true, tint: "main", from: 2, low: false, at: "from", size: [34, 48], delay: 0, life: 90, hold: 0.6, aim: 0, toTarget: true },
  ],
  modern: { main: [0xc8fff8, 0x22e0d4], core: [0xffffff, 0xff2a6d], accent: [0xff3896], hit: 0x2ee8de },
  classic: { main: [0xb0ccc6, 0x3e7d80], core: [0xe8e2d2, 0x994066], accent: [0x994066], hit: 0x569496 },
};

export const BANDITO_C: WhirlKit = {
  sheet: SHEET_C,
  pieces: [
    { cell: "swirl", light: true, tint: "main", blend: "normal", alpha: 0.48, from: 1, low: true, plane: "flat", ground: true, size: [0.7, 0.77], delay: 0, life: 260, hold: 0.5, spin: 260 },
    { cell: "sabre", light: false, tint: "solid", from: 1, low: true, plane: "flat", copies: 2, orbit: 0.38, size: [0.44, 0.5], delay: 0, life: 260, hold: 0.6, spin: 360 },
    { cell: "dust", light: false, tint: "solid", from: 2, low: false, plane: "fling", size: [22, 34], delay: 30, life: 280, hold: 0.45, radial: [0.3, 0.6], arc: 6 },
    { cell: "rocks", light: false, tint: "solid", from: 3, low: false, plane: "fling", size: [16, 24], delay: 45, life: 250, hold: 0.45, radial: [0.35, 0.68], arc: 12 },
  ],
  modern: { main: [0x7a2028, 0x5c161e], core: [0xffffff], accent: [0xcc1620], hit: 0xe04838 },
  classic: { main: [0x5e2a2c, 0x4a1a1e], core: [0xe0dace], accent: [0x731b1f], hit: 0x9e463d },
};
