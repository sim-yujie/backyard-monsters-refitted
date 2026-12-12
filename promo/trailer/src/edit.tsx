import React from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { useFont } from "./theme";
import { Flashes, FlashSpec, Hit, Shake, Shot, ShotSpec, SlamAt, SlamSpec, Vignette, lerp } from "./fx";
import { PanelShot, PhoneShot, Title } from "./scenes";

// One edit = a list of clips on the timeline plus word slams, flashes, shakes and sounds (as in beta 3).

export type Clip = { from: number; len: number } & (
  | { k: "shot"; shot: ShotSpec }
  | { k: "phone"; src: string; bg: string }
  | { k: "panel"; src: string; focus: [number, number]; z: [number, number] }
  | { k: "title" }
);

export type SfxName = "whoosh" | "boom" | "riser" | "hit" | "punch";
export type SfxCue = { at: number; name: SfxName; n?: number; gain?: number };

/** A run of a game tune: video frames [from, from+len) play the file from `songAt` seconds. */
export type MusicRun = { file: string; from: number; len: number; songAt: number; gain: number; fadeIn?: number; fadeOut?: number };

export type EditSpec = {
  total: number;
  clips: Clip[];
  slams: SlamSpec[];
  flashes: FlashSpec[];
  shakes: Hit[];
  sfx: SfxCue[];
  music: MusicRun[];
  fadeOut: [number, number];
};

// Mix levels (linear). The finished mix is normalised to -14 LUFS (scripts/finish.mjs).
const SFX: Record<SfxName, { files: string[]; vol: number }> = {
  whoosh: { files: ["whoosh.wav"], vol: 0.25 },
  boom: { files: ["boom.wav"], vol: 0.8 },
  riser: { files: ["riser.wav"], vol: 0.35 },
  hit: { files: ["hit.wav"], vol: 0.45 },
  punch: { files: [0, 1, 2].map((i) => `punch${i}.ogg`), vol: 0.45 },
};

const ClipView: React.FC<{ c: Clip }> = ({ c }) => {
  switch (c.k) {
    case "shot":
      return (<><Shot {...c.shot} len={c.len} /><Vignette /></>);
    case "phone":
      return <PhoneShot src={c.src} bg={c.bg} len={c.len} />;
    case "panel":
      return (<><PanelShot src={c.src} len={c.len} focus={c.focus} z={c.z} /><Vignette strength={0.35} /></>);
    case "title":
      return <Title len={c.len} />;
  }
};

const FadeOut: React.FC<{ span: [number, number] }> = ({ span }) => {
  const f = useCurrentFrame();
  const o = lerp(f, span[0], span[1], 0, 1);
  return o > 0 ? <AbsoluteFill style={{ background: "#000", opacity: o }} /> : null;
};

const Sound: React.FC<{ spec: EditSpec }> = ({ spec }) => {
  const { total, fadeOut } = spec;
  return (
    <>
      {spec.music.map((m, i) => (
        <Sequence key={`m${i}`} from={m.from} durationInFrames={m.len} layout="none">
          <Audio src={staticFile(`audio/${m.file}`)} trimBefore={Math.round(m.songAt * 30)}
            volume={(f) => {
              const g = m.from + f;
              const end = interpolate(g, [fadeOut[0], fadeOut[1]], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
              const fin = m.fadeIn ? interpolate(f, [0, m.fadeIn], [0, 1], { extrapolateRight: "clamp" }) : 1;
              const fout = m.fadeOut ? interpolate(f, [m.len - m.fadeOut, m.len], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1;
              return m.gain * end * fin * fout;
            }} />
        </Sequence>
      ))}
      {spec.sfx.map((s, i) => {
        const def = SFX[s.name];
        const at = Math.max(0, Math.round(s.at));
        return (
          <Sequence key={i} from={at} durationInFrames={Math.min(90, total - at)} layout="none">
            <Audio src={staticFile(`audio/${def.files[(s.n ?? 0) % def.files.length]}`)} volume={def.vol * (s.gain ?? 1)} />
          </Sequence>
        );
      })}
    </>
  );
};

export const Edit: React.FC<{ spec: EditSpec }> = ({ spec }) => {
  useFont();
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Shake hits={spec.shakes}>
        {spec.clips.map((c, i) => (
          <Sequence key={i} from={c.from} durationInFrames={c.len}>
            <ClipView c={c} />
          </Sequence>
        ))}
        {spec.slams.map((s, i) => <SlamAt key={i} {...s} />)}
      </Shake>
      <Flashes list={spec.flashes} />
      <FadeOut span={spec.fadeOut} />
      <Sound spec={spec} />
    </AbsoluteFill>
  );
};
