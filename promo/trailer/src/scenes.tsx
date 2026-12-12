import React from "react";
import { Video } from "@remotion/media";
import { AbsoluteFill, Easing, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { FONT } from "./theme";
import { lerp } from "./fx";

/** Background: a saturated radial glow with slowly turning light rays (the beta 3 logo card). */
export const Burst: React.FC<{ c1: string; c2: string; spin?: number }> = ({ c1, c2, spin = 0.6 }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 48%, ${c1} 0%, ${c2} 72%)`, overflow: "hidden" }}>
      <AbsoluteFill style={{
        transform: `scale(2.2) rotate(${f * spin}deg)`,
        background: "repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.13) 0deg 7deg, rgba(255,255,255,0) 7deg 18deg)",
      }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 70% 65% at 50% 50%, rgba(0,0,0,0) 45%, rgba(0,0,0,0.5) 100%)" }} />
    </AbsoluteFill>
  );
};

export const nameStyle = (size: number): React.CSSProperties => ({
  fontFamily: FONT, fontSize: size, lineHeight: 1, color: "#fff6d0", whiteSpace: "nowrap",
  WebkitTextStroke: `${Math.round(size * 0.08)}px #170c03`, paintOrder: "stroke fill",
  textShadow: `0 ${size * 0.08}px 0 #170c03`,
});

/**
 * The game on a phone: the 390x844 (x3) capture in a plain phone frame, which rises in and tilts a little,
 * over a dimmed, blurred copy of the yard.
 */
export const PhoneShot: React.FC<{ src: string; bg: string; len: number }> = ({ src, bg, len }) => {
  const f = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const k = lerp(f, 0, 8, 0, 1, Easing.out(Easing.back(1.6)));
  const ph = 940, pw = Math.round((ph * 1170) / 2532);
  const bez = 18;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ overflow: "hidden" }}>
        <Video src={staticFile(bg)} muted trimBefore={30} style={{ width: W, height: H, objectFit: "cover", filter: "blur(18px) brightness(0.55) saturate(1.2)", transform: "scale(1.1)" }} />
      </AbsoluteFill>
      <div style={{
        position: "absolute", left: W / 2 - pw / 2 - bez, top: H / 2 - ph / 2 - bez, width: pw + bez * 2, height: ph + bez * 2,
        borderRadius: 64, background: "#111", boxShadow: "0 30px 60px rgba(0,0,0,0.6), inset 0 0 0 3px #3a3a3a",
        transform: `translateY(${(1 - k) * 500}px) rotate(${-4 + 2 * lerp(f, 0, len, 0, 1)}deg) scale(${1 + 0.04 * lerp(f, 0, len, 0, 1)})`,
      }}>
        <div style={{ position: "absolute", left: bez, top: bez, width: pw, height: ph, borderRadius: 48, overflow: "hidden", background: "#000" }}>
          <Video src={staticFile(src)} muted style={{ width: pw, height: ph, display: "block" }} />
        </div>
        <div style={{ position: "absolute", left: "50%", top: bez + 14, width: 110, height: 30, marginLeft: -55, borderRadius: 15, background: "#000" }} />
      </div>
    </AbsoluteFill>
  );
};

/** A game panel shown as it is (here the alliance's Members tab): a slow push-in on the real screen. */
export const PanelShot: React.FC<{ src: string; len: number; focus: [number, number]; z: [number, number] }> = ({ src, len, focus, z }) => {
  const f = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const s = (W / 3840) * (z[0] + (z[1] - z[0]) * lerp(f, 0, len, 0, 1, Easing.inOut(Easing.cubic)));
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: "#000" }}>
      <div style={{ position: "absolute", width: 3840, height: 2160, transformOrigin: "0 0",
        transform: `translate(${W / 2 - focus[0] * s}px, ${H / 2 - focus[1] * s}px) scale(${s})` }}>
        <Video src={staticFile(src)} muted style={{ width: 3840, height: 2160, display: "block" }} />
      </div>
    </AbsoluteFill>
  );
};

/** The logo card: the title slams in on the music's last hit, the BETA 11 badge stamps in, then the play lines. */
export const Title: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const { height: H } = useVideoConfig();
  const k1 = lerp(f, 0, 4, 0, 1, Easing.in(Easing.quad));
  const settle = f >= 4 ? 1 + 0.1 * Math.exp(-(f - 4) / 2.5) * Math.cos((f - 4) * 1.2) : 1;
  const t1 = (2.8 - 1.8 * k1) * settle * (1 + 0.04 * lerp(f, 4, len, 0, 1));
  const k2 = lerp(f, 9, 14, 0, 1, Easing.out(Easing.back(2.5)));
  const k3 = lerp(f, 34, 40, 0, 1, Easing.out(Easing.back(1.8)));
  const k4 = lerp(f, 46, 52, 0, 1, Easing.out(Easing.back(1.8)));
  const k5 = lerp(f, 60, 75, 0, 1);
  return (
    <AbsoluteFill>
      <Burst c1="#58c43a" c2="#0b2a10" spin={0.5} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", top: -190 }}>
        <div style={{ transform: `rotate(-3deg) scale(${t1})`, filter: f < 4 ? `blur(${(1 - k1) * 12}px)` : undefined, textAlign: "center" }}>
          <div style={{ ...nameStyle(190), lineHeight: 0.95 }}>BACKYARD</div>
          <div style={{ ...nameStyle(190), lineHeight: 0.95 }}>MONSTERS</div>
        </div>
        <div style={{ marginTop: 16, transform: `rotate(-3deg) scale(${k2})`, opacity: k2 }}>
          <div style={{ ...nameStyle(115), color: "#ffd23f" }}>REVAMPED</div>
        </div>
      </AbsoluteFill>
      <Badge f={f} H={H} />
      <div style={{ position: "absolute", left: 0, right: 0, top: H - 268, textAlign: "center", transform: `scale(${k3})`, opacity: k3 }}>
        <div style={{ ...nameStyle(54), WebkitTextStroke: "6px #170c03" }}>Play free in your browser</div>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: H - 196, textAlign: "center", transform: `scale(${k4})`, opacity: k4 }}>
        <div style={{ ...nameStyle(66), color: "#ffd23f", WebkitTextStroke: "7px #170c03" }}>play.bymrevamped.com</div>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: H - 92, textAlign: "center", opacity: k5,
        fontFamily: FONT, fontSize: 28, color: "rgba(255,255,255,0.85)", textShadow: "0 2px 6px rgba(0,0,0,0.8)" }}>
        Unofficial fan project. Not affiliated with Kixeye.
      </div>
    </AbsoluteFill>
  );
};

/** The release badge stamps in on the next beat after the title (frame 15), with its own shockwave. */
const Badge: React.FC<{ f: number; H: number }> = ({ f, H }) => {
  const t = f - 15;
  if (t < 0) return null;
  const k = lerp(t, 0, 4, 0, 1, Easing.in(Easing.quad));
  const settle = t >= 4 ? 1 + 0.14 * Math.exp(-(t - 4) / 2.2) * Math.cos((t - 4) * 1.3) : 1;
  const ring = lerp(t, 4, 16, 0, 1, Easing.out(Easing.cubic));
  return (
    <div style={{ position: "absolute", left: 0, right: 0, top: H - 410, display: "flex", justifyContent: "center" }}>
      {t >= 4 && ring < 1 && (
        <div style={{ position: "absolute", top: "50%", left: "50%", width: 1100 * ring + 200, height: 300 * ring + 60, transform: "translate(-50%, -50%)",
          borderRadius: "50%", border: `${Math.max(1, 14 * (1 - ring))}px solid rgba(255,255,255,${0.8 * (1 - ring)})` }} />
      )}
      <div style={{ transform: `rotate(-3deg) scale(${(3 - 2 * k) * settle})`, opacity: lerp(t, 0, 2, 0, 1), filter: t < 4 ? `blur(${(1 - k) * 10}px)` : undefined,
        background: "#ff4a3d", borderRadius: 22, padding: "10px 44px 18px", border: "7px solid #170c03", boxShadow: "0 10px 0 #170c03" }}>
        <div style={{ ...nameStyle(80), color: "#fff6d0" }}>BETA 11</div>
      </div>
    </div>
  );
};
