import React from "react";
import { Video } from "@remotion/media";
import { AbsoluteFill, Easing, Sequence, interpolate, random, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { FONT } from "./theme";

// Building blocks of the edit, carried over from the beta 3 trailer: camera-moved footage with speed ramps,
// one-word slams, screen shake and flash frames. Footage plays through @remotion/media's <Video>
// (Remotion's agent skill, remotion-markup/embedding-videos.md).

const CLAMP = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const lerp = (f: number, a: number, b: number, v0: number, v1: number, easing?: (t: number) => number) =>
  interpolate(f, [a, b], [v0, v1], { ...CLAMP, easing });
const inOut = Easing.inOut(Easing.cubic);

/** A run of `len` frames played at `rate` x source speed (0.4 = slow motion, 2 = fast). */
export type Seg = { len: number; rate: number };

export type ShotSpec = {
  src: string;
  srcW: number;
  srcH: number;
  /** Source second at the start of the shot. */
  at: number;
  segs?: Seg[];
  /** Zoom at the start and end, on top of the "cover the frame" scale. */
  z?: [number, number];
  /** Source point (px) held at the frame centre, at the start and at the end. */
  f0?: [number, number];
  f1?: [number, number];
  /** Local frames that get a quick zoom punch. */
  punches?: number[];
};

/** One gameplay shot: a camera move (zoom/pan, eased) over footage, optionally speed-ramped. */
export const Shot: React.FC<ShotSpec & { len: number }> = ({ src, at, segs, z = [1, 1], f0, f1, punches = [], srcW, srcH, len }) => {
  const f = useCurrentFrame();
  const { width: W, height: H, fps } = useVideoConfig();
  const runs = segs ?? [{ len, rate: 1 }];
  const p = lerp(f, 0, len, 0, 1, inOut);
  const a = f0 ?? [srcW / 2, srcH / 2];
  const b = f1 ?? a;
  const punch = punches.reduce((s, pf) => s + (f >= pf ? 0.09 * Math.exp(-(f - pf) / 3.5) : 0), 0);
  const S = Math.max(W / srcW, H / srcH) * (z[0] + (z[1] - z[0]) * p) * (1 + punch);
  const fx = a[0] + (b[0] - a[0]) * p, fy = a[1] + (b[1] - a[1]) * p;
  const tx = Math.min(0, Math.max(W - srcW * S, W / 2 - fx * S));
  const ty = Math.min(0, Math.max(H - srcH * S, H / 2 - fy * S));
  let start = 0, t = at;
  const parts = runs.map((r, i) => {
    const el = (
      <Sequence key={i} from={start} durationInFrames={r.len} layout="none">
        <Video src={staticFile(src)} trimBefore={Math.round(t * fps)} playbackRate={r.rate} muted
          style={{ width: srcW, height: srcH, display: "block" }} />
      </Sequence>
    );
    start += r.len; t += (r.len * r.rate) / fps;
    return el;
  });
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: "#000" }}>
      <div style={{ position: "absolute", width: srcW, height: srcH, transformOrigin: "0 0",
        transform: `translate(${tx}px, ${ty}px) scale(${S})`, filter: "contrast(1.08) saturate(1.2) brightness(1.02)" }}>
        {parts}
      </div>
    </AbsoluteFill>
  );
};

/** Dark edges, so the eye goes to the middle. */
export const Vignette: React.FC<{ strength?: number }> = ({ strength = 0.5 }) => (
  <AbsoluteFill style={{ pointerEvents: "none",
    background: `radial-gradient(ellipse 75% 70% at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,${strength}) 100%)` }} />
);

export type Hit = { at: number; amp?: number; dur?: number };

/** Screen shake: each hit jolts the frame and settles over `dur` frames. */
export const Shake: React.FC<{ hits: Hit[]; children: React.ReactNode }> = ({ hits, children }) => {
  const f = useCurrentFrame();
  let x = 0, y = 0, r = 0;
  for (const h of hits) {
    const d = h.dur ?? 12, k = f - h.at;
    if (k < 0 || k >= d) continue;
    const e = (h.amp ?? 18) * (1 - k / d) ** 2;
    x += (random(`x${h.at}-${f}`) * 2 - 1) * e;
    y += (random(`y${h.at}-${f}`) * 2 - 1) * e;
    r += (random(`r${h.at}-${f}`) * 2 - 1) * e * 0.04;
  }
  return <AbsoluteFill style={{ transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${x || y ? 1.04 : 1})` }}>{children}</AbsoluteFill>;
};

export type FlashSpec = { at: number; dur?: number; color?: string; peak?: number };

/** Flash frames: a full-screen colour that snaps on and fades out. */
export const Flashes: React.FC<{ list: FlashSpec[] }> = ({ list }) => {
  const f = useCurrentFrame();
  const on = list.find((s) => f >= s.at && f < s.at + (s.dur ?? 6));
  if (!on) return null;
  const k = (f - on.at) / (on.dur ?? 6);
  return <AbsoluteFill style={{ background: on.color ?? "#fff", opacity: (on.peak ?? 1) * (1 - k) ** 1.6, pointerEvents: "none" }} />;
};

export type SlamSpec = { at: number; text: string; len?: number; size?: number; color?: string; y?: number; tilt?: number };

const IN = 4;

/** A one-word slam: flies in big and blurred, lands hard on the beat (shockwave ring), creeps, then bursts away. */
const Slam: React.FC<Omit<SlamSpec, "at">> = ({ text, len = 30, size = 230, color = "#fff6d0", y = 0.5, tilt = -4 }) => {
  const f = useCurrentFrame();
  const { height: H } = useVideoConfig();
  const enter = lerp(f, 0, IN, 0, 1, Easing.in(Easing.quad));
  const settle = f >= IN ? 1 + 0.12 * Math.exp(-(f - IN) / 2.2) * Math.cos((f - IN) * 1.3) : 1;
  const exitK = lerp(f, len - 4, len, 0, 1, Easing.in(Easing.quad));
  const scale = (3.2 - 2.2 * enter) * settle * (1 + 0.06 * lerp(f, IN, len, 0, 1)) * (1 + 0.5 * exitK);
  const opacity = Math.min(lerp(f, 0, 2, 0, 1), 1 - exitK);
  const blur = f < IN ? (1 - enter) * 14 : exitK * 12;
  const stroke = Math.round(size * 0.075);
  const style: React.CSSProperties = {
    fontFamily: FONT, fontSize: size, lineHeight: 1, color, whiteSpace: "nowrap", letterSpacing: size * 0.01,
    WebkitTextStroke: `${stroke}px #170c03`, paintOrder: "stroke fill",
    textShadow: `0 ${size * 0.07}px 0 #170c03, 0 0 ${size * 0.35}px rgba(0,0,0,0.55)`,
  };
  const ringK = lerp(f, IN, IN + 10, 0, 1, Easing.out(Easing.cubic));
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
      <div style={{ position: "absolute", top: H * y, left: 0, right: 0, display: "flex", justifyContent: "center", transform: "translateY(-50%)" }}>
        {f >= IN && ringK < 1 && (
          <div style={{ position: "absolute", top: "50%", left: "50%", width: size * 4 * ringK + 40, height: size * 1.6 * ringK + 20,
            transform: "translate(-50%, -50%)", borderRadius: "50%", border: `${Math.max(1, 14 * (1 - ringK))}px solid rgba(255,255,255,${0.85 * (1 - ringK)})` }} />
        )}
        {f < IN + 1 && [3, 2, 1].map((g) => (
          <div key={g} style={{ ...style, position: "absolute", opacity: 0.18 / g, filter: `blur(${4 + g * 3}px)`,
            transform: `rotate(${tilt}deg) scale(${scale * (1 + g * 0.22)})` }}>{text}</div>
        ))}
        <div style={{ ...style, opacity, filter: blur > 0.3 ? `blur(${blur}px)` : undefined, transform: `rotate(${tilt}deg) scale(${scale})` }}>{text}</div>
      </div>
    </AbsoluteFill>
  );
};

/** Place a slam so that it lands on `at`. */
export const SlamAt: React.FC<SlamSpec> = ({ at, len = 30, ...rest }) => (
  <Sequence from={at - IN} durationInFrames={len + IN} layout="none">
    <Slam len={len + IN} {...rest} />
  </Sequence>
);
