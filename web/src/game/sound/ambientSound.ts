import { onSoundSwitches, soundSwitches, type SoundSwitches } from "./soundSwitches";
import { sharedAudioContext, volumeGain } from "./soundVolume";
import type { AmbientLoop } from "@/game/yard/ambient/lookTake";

/**
 * The living yard's weather sounds (owner, 5 Dec 2026): soft rain, wind and
 * night crickets looping under the yard music, with their own switch
 * ("Weather sounds" in Settings, this browser only, on unless turned off).
 *
 * They play at the sound-effects slider's level (the game's other "sound"),
 * so turning the sound down turns them down; at 0 they are silent and nothing
 * is downloaded. Each loop is fetched only the first time it is wanted
 * (about 60-80 kB each), decoded once, and looped by Web Audio, which loops
 * without a gap where an `<audio>` element clicks. Levels glide (about 1.5 s)
 * so a change of weather fades rather than cuts. A hidden tab is silent.
 */

export type AmbientName = "rain" | "wind" | "night";
export type AmbientLevels = Readonly<Record<AmbientName, number>>;

export const SILENT: AmbientLevels = { rain: 0, wind: 0, night: 0 };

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

/** The master gain for the loops: the switch, then the effects slider (silent until the switches are known). */
export const ambientMasterGain = (on: boolean, switches: SoundSwitches | null): number =>
  on && switches ? volumeGain(switches.effectsVolume) : 0;

/** The smallest level a loop is started (or kept fetching) for. */
const AUDIBLE = 0.01;
/** Seconds a level takes to glide about two-thirds of the way. */
const GLIDE = 0.6;

interface Channel {
  readonly gain: GainNode;
  loop: AmbientLoop | null;
  source: AudioBufferSourceNode | null;
  loading: boolean;
  level: number;
}

const canPlayOgg = (): boolean => {
  try {
    return typeof document !== "undefined" && document.createElement("audio").canPlayType('audio/ogg; codecs="vorbis"') !== "";
  } catch {
    return false;
  }
};

const buffers = new Map<string, Promise<AudioBuffer | null>>();

const fetchBuffer = (context: AudioContext, url: string): Promise<AudioBuffer | null> => {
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

export class AmbientSound {
  private readonly context: AudioContext | null;
  private readonly master: GainNode | null;
  private readonly channels = new Map<AmbientName, Channel>();
  private readonly stops: (() => void)[] = [];
  private levels: AmbientLevels = SILENT;
  private gestureBound = false;

  constructor(context: AudioContext | null = sharedAudioContext()) {
    this.context = context;
    this.master = context ? context.createGain() : null;
    if (!context || !this.master) return;
    this.master.gain.value = 0;
    this.master.connect(context.destination);
    for (const name of ["rain", "wind", "night"] as const) {
      const gain = context.createGain();
      gain.gain.value = 0;
      gain.connect(this.master);
      this.channels.set(name, { gain, loop: null, source: null, loading: false, level: 0 });
    }
    this.stops.push(onSoundSwitches(() => this.tuneMaster()), onAmbientSoundSwitch(() => this.tuneMaster()));
    if (typeof document !== "undefined") {
      const onVisibility = (): void => this.tuneMaster();
      document.addEventListener("visibilitychange", onVisibility);
      this.stops.push(() => document.removeEventListener("visibilitychange", onVisibility));
    }
    this.tuneMaster();
  }

  /** The loops' levels now, 0-1 each (before the loop's own volume and the master). */
  get current(): AmbientLevels {
    return this.levels;
  }

  /** The loop files for each name (the look take's), and the levels wanted now. */
  set(loops: Readonly<Record<AmbientName, AmbientLoop>>, levels: AmbientLevels): void {
    this.levels = levels;
    const context = this.context;
    if (!context) return;
    const heard = this.masterGain() > 0;
    for (const [name, channel] of this.channels) {
      const loop = loops[name];
      if (channel.loop !== loop) this.swap(channel, loop);
      const level = Math.min(1, Math.max(0, levels[name])) * loop.volume;
      if (Math.abs(level - channel.level) > 0.002) {
        channel.level = level;
        channel.gain.gain.setTargetAtTime(level, context.currentTime, GLIDE);
      }
      if (heard && level >= AUDIBLE && !channel.source && !channel.loading) this.start(channel, loop);
    }
    if (heard && context.state === "suspended") this.resumeOnGesture();
  }

  /** Every loop fades out (leaving the yard). */
  silence(): void {
    this.levels = SILENT;
    const context = this.context;
    if (!context) return;
    for (const channel of this.channels.values()) {
      channel.level = 0;
      channel.gain.gain.setTargetAtTime(0, context.currentTime, GLIDE / 2);
    }
  }

  destroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    for (const channel of this.channels.values()) this.swap(channel, null);
    this.master?.disconnect();
  }

  private masterGain(): number {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return 0;
    return ambientMasterGain(ambientSoundOn(), soundSwitches());
  }

  private tuneMaster(): void {
    if (!this.context || !this.master) return;
    this.master.gain.setTargetAtTime(this.masterGain(), this.context.currentTime, GLIDE / 2);
  }

  private swap(channel: Channel, loop: AmbientLoop | null): void {
    try {
      channel.source?.stop();
    } catch {
      // Never started.
    }
    channel.source?.disconnect();
    channel.source = null;
    channel.loop = loop;
    channel.loading = false;
  }

  private start(channel: Channel, loop: AmbientLoop): void {
    const context = this.context;
    if (!context) return;
    channel.loading = true;
    void fetchBuffer(context, canPlayOgg() ? loop.ogg : loop.mp3).then((buffer) => {
      if (channel.loop !== loop || !channel.loading) return;
      channel.loading = false;
      if (!buffer) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(channel.gain);
      // Each loop starts somewhere in its 12 s, so two never line up.
      source.start(0, Math.random() * buffer.duration);
      channel.source = source;
    });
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
export const ambientSound = (): AmbientSound => (shared ??= new AmbientSound());

/** Whether the page has made it yet (a yard that never lived makes none). */
export const ambientSoundMade = (): boolean => shared !== null;
