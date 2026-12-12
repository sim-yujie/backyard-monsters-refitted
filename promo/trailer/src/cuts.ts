import { Clip, EditSpec, MusicRun, SfxCue } from "./edit";
import { FlashSpec, Hit, ShotSpec, SlamSpec } from "./fx";

// The v2.0.0-beta.11 trailer: 35 s, 30 fps. Game music only:
// - 0-5 s: the Modern yard tune (yard-theme, 112 BPM, beats on frames 17, 33, 49 ... every 16 frames),
// - 5-27 s: Flash's attack tune (Music_Attack.mp3, 123 BPM) from its downbeat at song 12.05 s, so a beat is
//   14.63 frames and beat k lands on frame 150 + 14.63k,
// - 27-35 s: the attack tune's last bars (song 48.25 s to its end) under the logo card.
// Footage: promo/trailer/raw/clips (filmed 11 Dec 2026 from revamp, yardtester in a local copy, Modern, Quality
// High, 1920x1080 x2 = 3840x2160, frame-stepped at 30 fps), plus promo-clips' champion cuts (1920x1080).

export const FPS = 30;
const BEAT = (60 / 123.05) * FPS;
/** Frame of the attack tune's beat k (k = 0 is the drop on frame 150). */
const B = (k: number) => Math.round(150 + k * BEAT);

type Src = { src: string; srcW: number; srcH: number };
const K4 = (n: string): Src => ({ src: `clips/${n}.mp4`, srcW: 3840, srcH: 2160 });
const RAIN = K4("yard-rain"), NIGHT = K4("yard-night"), SUNNY = K4("yard-sunny");
const KOR = K4("korath-raid2"), INF = K4("inferno-yard"), MR2 = K4("mr2"), GORGO2 = K4("gorgo-b");
const HD = (n: string): Src => ({ src: `clips/${n}.mp4`, srcW: 1920, srcH: 1080 });
// promo-clips' champion cuts (archive/promo-facebook/champion-clips-hd, 1920x1080): Gorgo's slam (its first cut),
// Korath's 3D Breath of Fire and Drull's Twin Bite.
const GORGO = HD("pc-gorgo"), KORHD = HD("pc-korath"), DRULL = HD("pc-drull");

class Cut {
  clips: Clip[] = []; slams: SlamSpec[] = []; flashes: FlashSpec[] = []; shakes: Hit[] = []; sfx: SfxCue[] = [];
  shot(from: number, len: number, s: Src, at: number, o: Omit<ShotSpec, "src" | "srcW" | "srcH" | "at"> = {}) {
    this.clips.push({ from, len, k: "shot", shot: { ...s, at, ...o } });
    return this;
  }
  slam(at: number, text: string, o: Partial<SlamSpec> = {}) {
    this.slams.push({ at, text, ...o });
    this.sfx.push({ at: at - 9, name: "whoosh" }, { at, name: "punch", n: at }, { at, name: "hit", gain: 0.6 });
    this.shakes.push({ at, amp: 14, dur: 12 });
    return this;
  }
  boom(at: number, amp = 30) {
    this.sfx.push({ at, name: "boom" });
    this.flashes.push({ at, dur: 10 });
    this.shakes.push({ at, amp, dur: 22 });
    return this;
  }
}

export const BETA11: EditSpec = (() => {
  const c = new Cut();
  // ---- The living yard, on the yard tune: rain, night, sun.
  c.shot(0, 65, RAIN, 0.3, { z: [1.25, 1.4], f0: [1920, 1080], f1: [1920, 1000] });
  c.slam(33, "RAIN.", { len: 28, y: 0.3 });
  c.shot(65, 48, NIGHT, 1.0, { z: [1.15, 1.3], f0: [1800, 1150] });
  c.slam(81, "NIGHT.", { len: 28, y: 0.3, color: "#bfe3ff" });
  c.shot(113, 37, SUNNY, 1.0, { z: [1.05, 1.15], f0: [2000, 1250] });
  c.slam(129, "ALIVE.", { len: 20, y: 0.3, color: "#ffd23f" });
  // ---- DROP: the attack tune. Champions in 3D.
  c.boom(B(0), 34);
  c.shot(B(0), B(4) - B(0), GORGO, 10.0, { z: [1.35, 1.5], f0: [760, 560], punches: [B(2) - B(0)] });
  c.slam(B(2), "SLAM.", { len: 26, color: "#4fd2ff" });
  c.shakes.push({ at: B(2), amp: 24, dur: 16 });
  // Drull's Twin Bite lands at clip 4.5 s, on the slam.
  c.shot(B(4), B(8) - B(4), DRULL, 4.0, { z: [1.1, 1.22], f0: [1100, 640], punches: [B(5) - B(4)] });
  c.slam(B(5), "DRULL.", { len: 40, size: 210, y: 0.22, color: "#ffd23f" });
  // Korath's 3D Breath of Fire: the plume peaks at clip 6.0 s, just after the slam lands.
  c.shot(B(8), B(12) - B(8), KORHD, 5.4, { z: [1.12, 1.25], f0: [940, 600], punches: [B(9) - B(8)] });
  c.slam(B(9), "KORATH.", { len: 40, size: 210, y: 0.22, color: "#ff6a3d" });
  // ---- The raid on the yard, wide.
  c.shot(B(12), B(16) - B(12), KOR, 9.0, { z: [1.0, 1.15], f0: [1920, 1080], punches: [0] });
  c.slam(B(12), "RAID.", { len: 26, color: "#ff4a3d" });
  // ---- The Inferno.
  c.boom(B(16), 24).shot(B(16), B(20) - B(16), INF, 0.5, { z: [1.15, 1.35], f0: [1920, 1000] });
  c.slam(B(17), "INFERNO.", { len: 40, size: 210, color: "#ff9a3d" });
  // ---- Map Room 2.
  c.shot(B(20), B(24) - B(20), MR2, 0.5, { z: [1.1, 1.25], f0: [2150, 980], f1: [2250, 960] });
  c.slam(B(21), "CONQUER.", { len: 40, size: 210 });
  // ---- Alliances.
  c.clips.push({ from: B(24), len: B(28) - B(24), k: "panel", src: "clips/ally-members.mp4", focus: [1920, 1260], z: [1.5, 1.62] });
  c.slam(B(25), "TEAM UP.", { len: 40, size: 200, y: 0.22, color: "#ffd23f" });
  // ---- The phone.
  c.clips.push({ from: B(28), len: B(32) - B(28), k: "phone", src: "clips/phone.mp4", bg: "clips/yard-sunny.mp4" });
  c.slam(B(29), "PHONE.", { len: 40, size: 200, y: 0.5, color: "#4fd2ff" });
  // ---- No Flash: the real game in the browser.
  c.boom(B(32), 22).shot(B(32), B(36) - B(32), RAIN, 3.5, { z: [1.15, 1.25], f0: [1920, 1080] });
  c.slam(B(33), "NO FLASH.", { len: 44, size: 210, color: "#ffd23f" });
  // ---- One shot per beat, then a 5-frame flicker into the logo.
  c.shot(B(36), B(37) - B(36), GORGO, 11.0, { z: [1.4, 1.5], f0: [600, 560], punches: [0] });
  c.shot(B(37), B(38) - B(37), KOR, 13.0, { z: [1.7, 1.8], f0: [1920, 1270], punches: [0] });
  c.shot(B(38), B(39) - B(38), MR2, 5.0, { z: [1.3, 1.4], f0: [2300, 960] });
  c.shot(B(39), B(40) - B(39), INF, 4.0, { z: [1.4, 1.5], f0: [1920, 950], punches: [0] });
  c.shot(B(40), B(41) - B(40), GORGO2, 3.0, { z: [1.5, 1.6], f0: [1920, 1100] });
  for (let i = 0; i < 4; i++) c.shakes.push({ at: B(36 + i), amp: 10, dur: 8 });
  const fl = B(41), title = B(45);
  const flick: [Src, number, [number, number], number][] = [
    [GORGO, 11.2, [600, 560], 1.6], [NIGHT, 4.0, [1800, 1150], 1.3], [KOR, 6.0, [1920, 1270], 1.8],
    [SUNNY, 4.0, [2000, 1250], 1.2], [INF, 5.0, [1920, 1000], 1.5], [RAIN, 6.0, [1920, 1080], 1.3],
    [MR2, 6.5, [2200, 960], 1.4], [DRULL, 9.0, [1100, 640], 1.3], [GORGO, 11.6, [600, 560], 1.7],
    [KORHD, 7.5, [940, 600], 1.3], [NIGHT, 5.0, [1800, 1150], 1.4], [INF, 5.5, [1920, 1000], 1.6],
  ];
  const step = (title - fl) / flick.length;
  flick.forEach(([s, at, f0, z], i) => {
    const from = Math.round(fl + i * step), to = Math.round(fl + (i + 1) * step);
    c.shot(from, to - from, s, at, { z: [z, z * 1.04], f0 });
    c.flashes.push({ at: from, dur: 2, peak: 0.35 });
  });
  c.sfx.push({ at: title - 60, name: "riser" });
  // ---- Logo card on the tune's last bars.
  c.clips.push({ from: title, len: 1050 - title, k: "title" });
  c.boom(title, 34);
  c.sfx.push({ at: title + 19, name: "punch", n: 1 }, { at: title + 19, name: "hit", gain: 0.8 });
  c.shakes.push({ at: title + 19, amp: 14, dur: 10 });

  const music: MusicRun[] = [
    { file: "yard.wav", from: 0, len: 152, songAt: 0, gain: 1.0, fadeIn: 4, fadeOut: 4 },
    { file: "attack.wav", from: 150, len: title - 150, songAt: 12.05, gain: 0.9, fadeOut: 2 },
    { file: "attack.wav", from: title, len: 1050 - title, songAt: 48.25, gain: 0.95 },
  ];
  return { total: 1050, clips: c.clips, slams: c.slams, flashes: c.flashes, shakes: c.shakes, sfx: c.sfx, music, fadeOut: [1015, 1050] };
})();
