import { onSoundSwitches, soundSwitches, type SoundSwitches } from "./soundSwitches";
import { sharedAudioContext, volumeGain } from "./soundVolume";
import { BED_NAMES, CALL_KINDS, type AmbientLoop, type AmbientSoundSet, type AmbientSprite, type BedName, type CallKind } from "./ambientSet";
import { SILENT_SCENE, callRule, type AmbientScene } from "./ambientScene";

/**
 * The living yard's sounds (owner, 5 Dec 2026): a calm background to leave on
 * for hours while working or studying (often in Yard view), with its own switch
 * ("Weather sounds" in Settings, this browser only, on unless turned off).
 *
 * They play at the sound-effects slider's level, so turning the sound down turns
 * them down; at 0 they are silent and nothing is downloaded. A hidden tab is
 * silent. Each file is fetched only the first time it is wanted, decoded once.
 *
 * - **Beds** (`AmbientSoundSet.beds`): never a fixed cycle. A bed plays a
 *   stretch of 25-50 s, then cross-fades (5 s, equal power) to a random point
 *   well away in its loop; the loop is seamless, so a stretch may run across its
 *   end. A bed's level glides (several seconds) with the weather and the light;
 *   a bed silent for a while stops its voice and starts again faded in.
 * - **Calls** (`AmbientSoundSet.calls`: birds, owl, frog, insects): rare, soft
 *   one-shots at random gaps (`callRule`), each at a random level, pitch (a few
 *   per cent), pan (mono calls) and, often, muffled as if far off; faded in;
 *   never the same call twice running. The scene's weight is the chance a due
 *   call plays, so birds thin out through dusk.
 */

/** Where this browser keeps the switch: "0" is off. */
export const AMBIENT_SOUND_KEY = "bymr.weatherSounds";

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** Whether the "Weather sounds" switch is on: on unless the player turned it off. */
export const savedAmbientSoundOn = (store: Storage | null = storage()): boolean => {
  try {
    return store?.getItem(AMBIENT_SOUND_KEY) !== "0";
  } catch {
    return true;
  }
};

let switchOn: boolean | null = null;
const switchListeners = new Set<(on: boolean) => void>();

export const ambientSoundOn = (): boolean => (switchOn ??= savedAmbientSoundOn());

/** The player flips the switch: kept, and heard at once. */
export const setAmbientSoundOn = (on: boolean, store: Storage | null = storage()): void => {
  switchOn = on;
  try {
    if (on) store?.removeItem(AMBIENT_SOUND_KEY);
    else store?.setItem(AMBIENT_SOUND_KEY, "0");
  } catch {
    // Site data blocked: the choice lasts this page only.
  }
  for (const listener of switchListeners) listener(on);
};

export const onAmbientSoundSwitch = (listener: (on: boolean) => void): (() => void) => {
  switchListeners.add(listener);
  return () => switchListeners.delete(listener);
};

/** The master gain: the switch, then the effects slider (silent until the switches are known). */
export const ambientMasterGain = (on: boolean, switches: SoundSwitches | null): number =>
  on && switches ? volumeGain(switches.effectsVolume) : 0;

/** The smallest level a bed is started (or kept fetching) for. */
const AUDIBLE = 0.01;
/** Seconds a bed's level takes to glide about two-thirds of the way (95 % in ~4.5 s). */
export const GLIDE = 1.5;
/** A bed's stretch before it moves to another point of its loop, seconds. */
export const STRETCH: readonly [number, number] = [25, 50];
/** The cross-fade between two stretches, seconds. */
export const CROSSFADE = 5;
/** A bed below {@link AUDIBLE} this long stops its voice. */
const QUIET_STOP = 20;
/** Every call fades in over this long, seconds. */
export const CALL_FADE_IN = 0.25;
const CALL_FADE_OUT = 0.3;
/** A muffled (far-off) call: low-pass and quieter. */
const MUFFLE_HZ = 3000;
const MUFFLE_DB = -4;

/** Equal-power fade curves. */
const curve = (rising: boolean): Float32Array => {
  const points = new Float32Array(64);
  for (let i = 0; i < points.length; i += 1) {
    const t = i / (points.length - 1);
    points[i] = rising ? Math.sin((t * Math.PI) / 2) : Math.cos((t * Math.PI) / 2);
  }
  return points;
};
const FADE_IN_CURVE = curve(true);
const FADE_OUT_CURVE = curve(false);

const canPlayOgg = (): boolean => {
  try {
    return typeof document !== "undefined" && document.createElement("audio").canPlayType('audio/ogg; codecs="vorbis"') !== "";
  } catch {
    return false;
  }
};

const buffers = new Map<string, Promise<AudioBuffer | null>>();

const fetchBuffer = (context: BaseAudioContext, url: string): Promise<AudioBuffer | null> => {
  let made = buffers.get(url);
  if (!made) {
    made = fetch(url)
      .then((answer) => (answer.ok ? answer.arrayBuffer() : Promise.reject(new Error(String(answer.status)))))
      .then((bytes) => context.decodeAudioData(bytes))
      .catch(() => {
        buffers.delete(url);
        return null;
      });
    buffers.set(url, made);
  }
  return made;
};

/** Forget fetched sounds (tests). */
export const clearAmbientBuffers = (): void => buffers.clear();

/**
 * The part of a decoded loop to loop over: without the near-silence a decoder may
 * pad at either end (mp3 encoder delay), which would be a gap at the loop point.
 * The beds have no silence of their own, so any is padding.
 */
export const loopRegion = (samples: Float32Array, sampleRate: number): [start: number, end: number] => {
  const quiet = 1e-4;
  const limit = Math.min(samples.length, Math.round(sampleRate * 2));
  let start = 0;
  while (start < limit && Math.abs(samples[start]!) < quiet) start += 1;
  let end = samples.length;
  while (end > samples.length - limit && Math.abs(samples[end - 1]!) < quiet) end -= 1;
  if (end - start < sampleRate) return [0, samples.length / sampleRate];
  return [start / sampleRate, end / sampleRate];
};

interface Voice {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  /** Context time it started, and from which point of the loop. */
  readonly startedAt: number;
  readonly offset: number;
}

interface Bed {
  readonly name: BedName;
  readonly gain: GainNode;
  loop: AmbientLoop | null;
  buffer: AudioBuffer | null;
  region: [number, number];
  loading: boolean;
  level: number;
  voice: Voice | null;
  /** Context time of the next move to another stretch. */
  nextMove: number;
  quietSince: number | null;
}

interface Calls {
  readonly kind: CallKind;
  sprite: AmbientSprite | null;
  buffer: AudioBuffer | null;
  loading: boolean;
  /** Context time the next call is due (null: not counting, e.g. none wanted). */
  nextAt: number | null;
  last: number;
}

/** What the player is doing, for tests and the dev hook (`window.__yardSound()` in a development build). */
export interface AmbientSnapshot {
  readonly beds: Readonly<Record<BedName, { level: number; playing: boolean; loading: boolean }>>;
  readonly calls: Readonly<Record<CallKind, { weight: number; loaded: boolean; nextIn: number | null }>>;
  readonly season: string;
  /** The latest events, newest last: "bed rain start", "bed rain move", "call birds 3", ... with context time. */
  readonly log: readonly string[];
}

export class AmbientSound {
  private readonly context: AudioContext | null;
  private readonly master: GainNode | null;
  private readonly callBus: GainNode | null;
  private readonly beds = new Map<BedName, Bed>();
  private readonly calls = new Map<CallKind, Calls>();
  private readonly stops: (() => void)[] = [];
  private scene: AmbientScene = SILENT_SCENE;
  private gestureBound = false;
  /** After `silence()` the calls' bus is faded down; the next scene brings it back. */
  private hushed = false;
  private readonly events: string[] = [];

  constructor(
    context: AudioContext | null = sharedAudioContext(),
    private readonly random: () => number = Math.random,
  ) {
    this.context = context;
    this.master = context ? context.createGain() : null;
    this.callBus = context ? context.createGain() : null;
    if (!context || !this.master || !this.callBus) return;
    this.master.gain.value = 0;
    this.master.connect(context.destination);
    this.callBus.connect(this.master);
    for (const name of BED_NAMES) {
      const gain = context.createGain();
      gain.gain.value = 0;
      gain.connect(this.master);
      const bed: Bed = { name, gain, loop: null, buffer: null, region: [0, 0], loading: false, level: 0, voice: null, nextMove: 0, quietSince: null };
      this.beds.set(name, bed);
    }
    for (const kind of CALL_KINDS) this.calls.set(kind, { kind, sprite: null, buffer: null, loading: false, nextAt: null, last: -1 });
    this.stops.push(onSoundSwitches(() => this.tuneMaster()), onAmbientSoundSwitch(() => this.tuneMaster()));
    if (typeof document !== "undefined") {
      const onVisibility = (): void => this.tuneMaster();
      document.addEventListener("visibilitychange", onVisibility);
      this.stops.push(() => document.removeEventListener("visibilitychange", onVisibility));
    }
    this.tuneMaster();
  }

  /** The scene asked for last. */
  get current(): AmbientScene {
    return this.scene;
  }

  /** The sound set (the look take's) and the scene wanted now; called every frame of the living yard. */
  set(set: AmbientSoundSet, scene: AmbientScene): void {
    this.scene = scene;
    const context = this.context;
    if (!context) return;
    const now = context.currentTime;
    const heard = this.masterGain() > 0;
    if (this.hushed) {
      this.hushed = false;
      this.callBus?.gain.setTargetAtTime(1, now, GLIDE / 2);
    }
    for (const bed of this.beds.values()) this.tuneBed(bed, set.beds[bed.name], scene.beds[bed.name], heard, now);
    for (const calls of this.calls.values()) this.tuneCalls(calls, set.calls[calls.kind], scene, heard, now);
    if (heard && context.state === "suspended") this.resumeOnGesture();
  }

  /** Everything fades out (leaving the yard); voices stop once quiet. */
  silence(): void {
    this.scene = SILENT_SCENE;
    const context = this.context;
    if (!context) return;
    for (const bed of this.beds.values()) {
      bed.level = 0;
      bed.gain.gain.setTargetAtTime(0, context.currentTime, GLIDE / 2);
      bed.quietSince ??= context.currentTime;
    }
    for (const calls of this.calls.values()) calls.nextAt = null;
    this.hushed = true;
    this.callBus?.gain.setTargetAtTime(0, context.currentTime, GLIDE / 2);
  }

  destroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    for (const bed of this.beds.values()) this.stopVoice(bed, 0);
    this.master?.disconnect();
  }

  snapshot(): AmbientSnapshot {
    const now = this.context?.currentTime ?? 0;
    const beds = {} as Record<BedName, { level: number; playing: boolean; loading: boolean }>;
    for (const name of BED_NAMES) {
      const bed = this.beds.get(name);
      beds[name] = { level: bed?.level ?? 0, playing: Boolean(bed?.voice), loading: bed?.loading ?? false };
    }
    const calls = {} as Record<CallKind, { weight: number; loaded: boolean; nextIn: number | null }>;
    for (const kind of CALL_KINDS) {
      const one = this.calls.get(kind);
      calls[kind] = { weight: this.scene.calls[kind], loaded: Boolean(one?.buffer), nextIn: one?.nextAt == null ? null : one.nextAt - now };
    }
    return { beds, calls, season: this.scene.season, log: [...this.events] };
  }

  /* ── Beds ──────────────────────────────────────────────────────────── */

  private tuneBed(bed: Bed, loop: AmbientLoop, wanted: number, heard: boolean, now: number): void {
    if (bed.loop !== loop) {
      this.stopVoice(bed, 0);
      bed.loop = loop;
      bed.buffer = null;
      bed.loading = false;
    }
    const level = Math.min(1, Math.max(0, wanted)) * loop.volume;
    if (Math.abs(level - bed.level) > 0.002) {
      bed.level = level;
      bed.gain.gain.setTargetAtTime(level, now, GLIDE);
    }
    if (level < AUDIBLE) {
      bed.quietSince ??= now;
      if (bed.voice && now - bed.quietSince > QUIET_STOP) {
        this.stopVoice(bed, 0);
        this.note(`bed ${bed.name} stop`);
      }
      return;
    }
    bed.quietSince = null;
    if (!heard) return;
    if (!bed.buffer) {
      if (!bed.loading) this.load(bed, loop);
      return;
    }
    if (!bed.voice) {
      // A fresh start comes in under the bed's own glide (its gain rises from where it was).
      const [start, end] = bed.region;
      this.startVoice(bed, start + this.random() * (end - start), 0, now);
      this.note(`bed ${bed.name} start`);
    } else if (now >= bed.nextMove) {
      const [start, end] = bed.region;
      const length = end - start;
      const at = bed.voice.offset - start + (now - bed.voice.startedAt);
      const jump = length * (0.2 + this.random() * 0.6);
      const next = start + ((((at + jump) % length) + length) % length);
      this.stopVoice(bed, CROSSFADE);
      this.startVoice(bed, next, CROSSFADE, now);
      this.note(`bed ${bed.name} move`);
    }
  }

  private load(bed: Bed, loop: AmbientLoop): void {
    const context = this.context!;
    bed.loading = true;
    void fetchBuffer(context, canPlayOgg() ? loop.ogg : loop.mp3).then((buffer) => {
      if (bed.loop !== loop || !bed.loading) return;
      bed.loading = false;
      if (!buffer) return;
      bed.buffer = buffer;
      bed.region = loopRegion(buffer.getChannelData(0), buffer.sampleRate);
    });
  }

  private startVoice(bed: Bed, offset: number, fade: number, now: number): void {
    const context = this.context!;
    const source = context.createBufferSource();
    source.buffer = bed.buffer;
    source.loop = true;
    source.loopStart = bed.region[0];
    source.loopEnd = bed.region[1];
    const gain = context.createGain();
    if (fade > 0) {
      gain.gain.setValueAtTime(0, now);
      gain.gain.setValueCurveAtTime(FADE_IN_CURVE, now, fade);
    } else {
      gain.gain.value = 1;
    }
    source.connect(gain);
    gain.connect(bed.gain);
    source.start(now, offset);
    bed.voice = { source, gain, startedAt: now, offset };
    bed.nextMove = now + STRETCH[0] + this.random() * (STRETCH[1] - STRETCH[0]);
  }

  /** Fades the bed's voice out over `fade` s (0: at once) and lets it go. */
  private stopVoice(bed: Bed, fade: number): void {
    const voice = bed.voice;
    bed.voice = null;
    if (!voice || !this.context) return;
    const now = this.context.currentTime;
    try {
      if (fade > 0) {
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueCurveAtTime(FADE_OUT_CURVE, now, fade);
      }
      voice.source.stop(now + fade + 0.05);
    } catch {
      // Never started.
    }
    voice.source.onended = () => {
      voice.source.disconnect();
      voice.gain.disconnect();
    };
  }

  /* ── Calls ─────────────────────────────────────────────────────────── */

  private tuneCalls(calls: Calls, sprite: AmbientSprite, scene: AmbientScene, heard: boolean, now: number): void {
    if (calls.sprite !== sprite) {
      calls.sprite = sprite;
      calls.buffer = null;
      calls.loading = false;
      calls.nextAt = null;
      calls.last = -1;
    }
    const weight = scene.calls[calls.kind];
    if (weight <= 0 || !heard) {
      calls.nextAt = null;
      return;
    }
    if (!calls.buffer) {
      if (!calls.loading) {
        const context = this.context!;
        calls.loading = true;
        void fetchBuffer(context, canPlayOgg() ? sprite.ogg : sprite.mp3).then((buffer) => {
          if (calls.sprite !== sprite) return;
          calls.loading = false;
          calls.buffer = buffer;
        });
      }
      return;
    }
    const rule = callRule(calls.kind, scene.season);
    const gap = (): number => rule.gap[0] + this.random() * (rule.gap[1] - rule.gap[0]);
    // A first call comes after part of a gap, never the moment the yard opens.
    if (calls.nextAt === null) calls.nextAt = now + gap() * (0.3 + 0.4 * this.random());
    if (now < calls.nextAt) return;
    calls.nextAt = now + gap();
    if (this.random() < weight) this.playCall(calls, sprite, scene, now);
  }

  private playCall(calls: Calls, sprite: AmbientSprite, scene: AmbientScene, now: number): void {
    const context = this.context!;
    let index = Math.floor(this.random() * sprite.calls.length);
    if (index === calls.last && sprite.calls.length > 1) index = (index + 1) % sprite.calls.length;
    calls.last = index;
    const [start, length] = sprite.calls[index]!;
    const rule = callRule(calls.kind, scene.season);
    const rate = 0.96 + this.random() * 0.08;
    const muffled = this.random() < rule.muffle;
    const db = rule.level[0] + this.random() * (rule.level[1] - rule.level[0]) + (muffled ? MUFFLE_DB : 0);
    const peak = 10 ** (db / 20);
    const seconds = length / rate;

    const source = context.createBufferSource();
    source.buffer = calls.buffer;
    source.playbackRate.value = rate;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + CALL_FADE_IN);
    gain.gain.setValueAtTime(peak, Math.max(now + CALL_FADE_IN, now + seconds - CALL_FADE_OUT));
    gain.gain.linearRampToValueAtTime(0, now + seconds);
    const chain: AudioNode[] = [source];
    if (muffled) {
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = MUFFLE_HZ;
      chain.push(filter);
    }
    chain.push(gain);
    if (!sprite.stereo && typeof context.createStereoPanner === "function") {
      const panner = context.createStereoPanner();
      panner.pan.value = (this.random() * 2 - 1) * 0.6;
      chain.push(panner);
    }
    for (let i = 0; i < chain.length - 1; i += 1) chain[i]!.connect(chain[i + 1]!);
    chain[chain.length - 1]!.connect(this.callBus!);
    source.onended = () => {
      for (const node of chain) node.disconnect();
    };
    source.start(now, start, length);
    this.note(`call ${calls.kind} ${index}${muffled ? " far" : ""}`);
  }

  /* ── Master ────────────────────────────────────────────────────────── */

  private masterGain(): number {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return 0;
    return ambientMasterGain(ambientSoundOn(), soundSwitches());
  }

  private tuneMaster(): void {
    if (!this.context || !this.master) return;
    this.master.gain.setTargetAtTime(this.masterGain(), this.context.currentTime, GLIDE / 2);
  }

  private note(event: string): void {
    this.events.push(`${(this.context?.currentTime ?? 0).toFixed(1)} ${event}`);
    if (this.events.length > 60) this.events.shift();
  }

  private resumeOnGesture(): void {
    if (this.gestureBound || typeof window === "undefined") return;
    this.gestureBound = true;
    const events = ["pointerdown", "keydown", "touchend"] as const;
    const resume = (): void => {
      this.context?.resume().catch(() => {});
      for (const type of events) window.removeEventListener(type, resume, true);
      this.gestureBound = false;
    };
    for (const type of events) window.addEventListener(type, resume, true);
  }
}

let shared: AmbientSound | null = null;

/** The page's one ambient player, made on first use. */
export const ambientSound = (): AmbientSound => {
  if (!shared) {
    shared = new AmbientSound();
    // Development builds: `__yardSound()` in the console shows which beds play and which calls fired.
    if (import.meta.env.DEV && typeof window !== "undefined") {
      (window as unknown as { __yardSound?: () => AmbientSnapshot }).__yardSound = () => shared!.snapshot();
    }
  }
  return shared;
};

/** Whether the page has made it yet (a yard that never lived makes none). */
export const ambientSoundMade = (): boolean => shared !== null;
