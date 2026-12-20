import type { Surface } from '../engine/data/structures';
import type { WeaponId } from '../engine/types';

export type Cue = WeaponId | Surface | 'shockwave' | 'hit' | 'crit' | 'scrap' | 'dash' | 'level' | 'hurt' | 'shop' | 'boss'
  | 'pickup' | 'boom' | 'lock' | 'whistle' | 'klaxon' | 'heartbeat' | 'clink' | 'buy' | 'merge' | 'relic' | 'sentry' | 'badge' | 'countdown';
/** Music intensity: calm in menus and the Armory, a driving pulse in combat, tense for Boss Phase 2 and a wave's last 10 s. */
export type MusicMode = 'off' | 'calm' | 'combat' | 'tense';
type Tone = readonly [
  wave: OscillatorType, from: number, to: number, duration: number, volume: number, delay?: number,
];

const CUES: Record<Cue, readonly Tone[]> = {
  pulse: [['triangle', 310, 102, 0.055, 0.13]],
  scatter: [['triangle', 155, 42, 0.14, 0.24], ['triangle', 580, 220, 0.033, 0.07, 0.09]],
  arc: [['triangle', 345, 118, 0.04, 0.12]],
  rail: [['triangle', 670, 130, 0.06, 0.17], ['sine', 125, 44, 0.17, 0.22]],
  cryo: [['sine', 225, 82, 0.105, 0.19]],
  coil: [['triangle', 250, 70, 0.08, 0.18]],
  thermite: [['sine', 180, 70, 0.16, 0.2], ['sawtooth', 420, 180, 0.12, 0.05, 0.04]],
  axe: [['triangle', 900, 260, 0.07, 0.09], ['sine', 140, 60, 0.09, 0.18, 0.02]],
  turret: [['square', 520, 320, 0.05, 0.06], ['triangle', 880, 1320, 0.08, 0.07, 0.06]],
  metal: [['sine', 1970, 1620, 0.07, 0.08], ['sine', 2760, 2445, 0.045, 0.045]],
  wood: [['triangle', 310, 104, 0.064, 0.1]],
  concrete: [['triangle', 145, 82, 0.04, 0.065]],
  shockwave: [['sine', 164, 44, 0.2, 0.23], ['triangle', 510, 120, 0.07, 0.08]],
  hit: [['triangle', 220, 92, 0.045, 0.13]],
  crit: [['square', 740, 500, 0.05, 0.1], ['triangle', 1160, 880, 0.11, 0.15, 0.025]],
  scrap: [['sine', 880, 1320, 0.075, 0.14]],
  dash: [['triangle', 150, 780, 0.14, 0.16]],
  level: [['triangle', 523, 523, 0.15, 0.15], ['triangle', 659, 659, 0.16, 0.15, 0.07],
    ['triangle', 784, 784, 0.19, 0.15, 0.14], ['sine', 1047, 1047, 0.26, 0.16, 0.21]],
  hurt: [['sawtooth', 280, 65, 0.18, 0.17], ['sine', 90, 45, 0.2, 0.15]],
  shop: [['triangle', 392, 392, 0.18, 0.13], ['sine', 587, 587, 0.23, 0.14, 0.09]],
  boss: [['sawtooth', 65, 50, 0.46, 0.16], ['triangle', 98, 73, 0.4, 0.18, 0.15],
    ['sawtooth', 55, 34, 0.55, 0.2, 0.32]],
  pickup: [['triangle', 660, 880, 0.1, 0.14], ['sine', 990, 1320, 0.14, 0.14, 0.055]],
  boom: [['sawtooth', 120, 32, 0.26, 0.22], ['triangle', 78, 28, 0.32, 0.2, 0.02]],
  // Readability cues.
  lock: [['sine', 1400, 2900, 0.5, 0.05], ['sine', 2800, 5200, 0.5, 0.02]],
  whistle: [['sine', 2300, 700, 0.42, 0.07]],
  klaxon: [['sawtooth', 110, 104, 0.5, 0.15], ['sawtooth', 165, 156, 0.5, 0.1], ['square', 82, 78, 0.6, 0.08, 0.05]],
  countdown: [['sine', 710, 520, 0.052, 0.065]],
  heartbeat: [['sine', 64, 42, 0.12, 0.26], ['sine', 58, 40, 0.14, 0.2, 0.2]],
  clink: [['sine', 4200, 3900, 0.04, 0.03, 0.14], ['sine', 3600, 3300, 0.05, 0.025, 0.23]],
  sentry: [['square', 640, 380, 0.03, 0.035]],
  // Armory and relic foley.
  buy: [['square', 210, 120, 0.035, 0.12], ['triangle', 1800, 900, 0.025, 0.08, 0.02], ['square', 160, 90, 0.05, 0.12, 0.11]],
  merge: [['triangle', 220, 220, 0.3, 0.12], ['triangle', 277, 277, 0.3, 0.1, 0.03], ['triangle', 330, 330, 0.34, 0.1, 0.06],
    ['square', 110, 70, 0.08, 0.12]],
  relic: [['sine', 1046, 1046, 0.08, 0.1], ['sine', 1568, 1568, 0.1, 0.09, 0.08], ['square', 523, 520, 0.05, 0.04, 0.17],
    ['sine', 2093, 2093, 0.2, 0.06, 0.2]],
  badge: [['triangle', 659, 659, 0.12, 0.12], ['triangle', 880, 880, 0.14, 0.12, 0.09], ['sine', 1318, 1318, 0.3, 0.12, 0.18]],
};

// Minimum time between shots from equipped copies of the same weapon.
const FIRE: Partial<Record<Cue, { interval: number; noise: number; volume: number; frequency: number }>> = {
  pulse: { interval: 0.051, noise: 0.045, volume: 0.23, frequency: 3200 },
  scatter: { interval: 0.065, noise: 0.105, volume: 0.34, frequency: 2300 },
  arc: { interval: 0.047, noise: 0.033, volume: 0.19, frequency: 3500 },
  rail: { interval: 0.065, noise: 0.12, volume: 0.33, frequency: 4100 },
  cryo: { interval: 0.06, noise: 0.058, volume: 0.16, frequency: 1250 },
  coil: { interval: 0.052, noise: 0.052, volume: 0.28, frequency: 2800 },
  thermite: { interval: 0.08, noise: 0.09, volume: 0.2, frequency: 900 },
  axe: { interval: 0.06, noise: 0.06, volume: 0.12, frequency: 5200 },
};
/** Cues with their own repeat floor (seconds), e.g. the heartbeat's pace. */
const MIN_GAP: Partial<Record<Cue, number>> = { countdown: 0.8, heartbeat: 0.85, lock: 0.35, whistle: 0.12, clink: 0.09, sentry: 0.07, klaxon: 1.2 };
const PRIORITY = new Set<Cue>(['level', 'hurt', 'shop', 'boss', 'klaxon', 'relic', 'merge', 'buy', 'badge', 'heartbeat']);

const MASTER_VOLUME = 0.24;
const MAX_VOICES = 24;
const COMBAT_VOICE_LIMIT = 16;
const MUSIC_VOICE_LIMIT = 14;
export const DEFAULT_SFX_VOLUME = 0.8;
export const DEFAULT_MUSIC_VOLUME = 0.45;

/** One bar of 16 sixteenth steps per mode: bass notes (semitones above A1, or null) and drum hits. */
interface Pattern { bpm: number; bass: readonly (number | null)[]; kick: number; hat: number; pad: number }
const _ = null;
const PATTERNS: Record<Exclude<MusicMode, 'off'>, Pattern> = {
  // Bit 15 is step 0: calm thumps on beats 1 and 3, combat four on the floor, tense straight eighths.
  calm: { bpm: 84, bass: [0, _, _, _, _, _, _, _, 7, _, _, _, _, _, 3, _], kick: 0b1000000010000000, hat: 0, pad: 0.05 },
  combat: { bpm: 112, bass: [0, _, 0, _, _, 3, _, 0, _, _, 7, _, 5, _, 3, _], kick: 0b1000100010001000, hat: 0b0010001000100010, pad: 0.03 },
  tense: { bpm: 126, bass: [0, 0, 12, 0, 0, 1, 0, 12, 0, 0, 13, 0, 3, 0, 1, 0], kick: 0b1010101010101010, hat: 0b1111111111111111, pad: 0.06 },
};

export class Synth {
  private context?: AudioContext;
  private master?: GainNode;
  private sfx?: GainNode;
  private music?: GainNode;
  private acoustics?: BiquadFilterNode;
  private noise?: AudioBuffer;
  private indoors = false;
  private muted = false;
  private resumeRequest?: Promise<void>;
  private primed = false;
  private musicRunning = false;
  private voices = 0;
  private readonly musicVoices = new Set<AudioScheduledSourceNode>();
  private sfxVolume = DEFAULT_SFX_VOLUME;
  private musicVolume = DEFAULT_MUSIC_VOLUME;
  private mode: MusicMode = 'off';
  private nextStep = 0;
  private stepIndex = 0;
  private readonly lastPlayed = new Map<Cue, number>();
  private scrapChain = 0;

  /** Call directly from a user gesture so WebKit sees activation for construction, resume and priming. */
  unlock(): void {
    const context = this.context ?? this.initialize();
    if (!context) return;
    this.resumeContext(context, true);
    if (!this.primed && context.state !== 'closed') {
      try {
        const silence = context.createBufferSource();
        silence.buffer = context.createBuffer(1, 1, context.sampleRate);
        silence.connect(context.destination);
        silence.onended = () => silence.disconnect();
        silence.start(0);
        this.primed = true;
      } catch {
        // Some browser policies deny priming. The next gesture can try again.
      }
    }
    this.syncMusicClock(context);
  }

  private initialize(): AudioContext | undefined {
    const host = window as Window & {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Context = host.AudioContext ?? host.webkitAudioContext;
    if (!Context) return undefined;
    try {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'playback';
    } catch {
      // The experimental Audio Session API may be unavailable or restricted.
    }

    let context: AudioContext | undefined;
    try {
      context = new Context();
      const master = context.createGain();
      master.gain.value = this.muted ? 0 : MASTER_VOLUME;
      master.connect(context.destination);
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -15;
      limiter.knee.value = 15;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.14;
      limiter.connect(master);
      // SFX and music have their own volume buses, both feeding the one limiter.
      const sfx = context.createGain();
      sfx.gain.value = this.sfxVolume;
      sfx.connect(limiter);
      const music = context.createGain();
      music.gain.value = this.musicVolume;
      music.connect(limiter);
      const acoustics = context.createBiquadFilter();
      acoustics.type = 'lowpass';
      acoustics.Q.value = 0.45;
      acoustics.frequency.value = this.indoors ? 2900 : 13500;
      acoustics.connect(sfx);
      this.acoustics = acoustics;
      this.sfx = sfx;
      this.music = music;
      this.noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.18), context.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const activeContext = context;
      context.onstatechange = () => {
        this.syncMusicClock(activeContext);
        if (document.visibilityState === 'visible') this.resumeContext(activeContext, false);
      };
      this.context = context;
      this.master = master;
      return context;
    } catch {
      // Release a partially built graph so a later gesture can initialize again.
      try { void context?.close().catch(() => undefined); } catch { /* Best effort. */ }
      return undefined;
    }
  }

  /** Foreground lifecycle events can recover an existing context without creating one. */
  recover(): void {
    const context = this.context;
    if (!context || document.visibilityState !== 'visible') return;
    this.syncMusicClock(context);
    this.resumeContext(context, true);
  }

  private resumeContext(context: AudioContext, retryPending: boolean): void {
    if (context.state === 'running' || context.state === 'closed' || (!retryPending && this.resumeRequest)) return;
    try {
      // A blocked request can stay pending. A later gesture must reach resume itself.
      const request = context.resume();
      this.resumeRequest = request;
      const settled = () => {
        if (this.resumeRequest === request) this.resumeRequest = undefined;
        this.syncMusicClock(context);
      };
      void request.then(settled, settled);
    } catch {
      // A subsequent gesture or foreground event can retry.
    }
  }

  private syncMusicClock(context: AudioContext): void {
    const running = context.state === 'running';
    if (running === this.musicRunning) return;
    this.musicRunning = running;
    if (!running) {
      for (const voice of this.musicVoices) {
        voice.disconnect();
        try { voice.stop(); } catch { /* The source may have already ended. */ }
      }
      this.musicVoices.clear();
      return;
    }
    this.resumeRequest = undefined;
    this.nextStep = context.currentTime;
    this.scheduleMusic(context);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.context && this.master) {
      this.master.gain.setValueAtTime(muted ? 0 : MASTER_VOLUME, this.context.currentTime);
    }
  }

  /** Bus volumes in [0, 1]; the HUD mute still silences both. */
  setVolumes(sfx: number, music: number): void {
    this.sfxVolume = clamp01(sfx);
    this.musicVolume = clamp01(music);
    if (!this.context) return;
    const now = this.context.currentTime;
    this.sfx?.gain.setTargetAtTime(this.sfxVolume, now, 0.03);
    this.music?.gain.setTargetAtTime(this.musicVolume, now, 0.05);
  }

  setIndoors(indoors: boolean): void {
    if (indoors === this.indoors) return;
    this.indoors = indoors;
    if (!this.context || !this.acoustics) return;
    const now = this.context.currentTime;
    this.acoustics.frequency.setTargetAtTime(indoors ? 2900 : 13500, now, 0.09);
  }

  /** Clear pickup pitch and cue cooldowns when starting a new run. */
  reset(): void {
    this.scrapChain = 0;
    this.lastPlayed.clear();
    this.setIndoors(false);
  }

  /**
   * Call once per frame. Schedules the procedural tension pulse about 0.2 s ahead on the audio
   * clock, so frame hitches never make it stutter. Silent until the first gesture unlocks audio.
   */
  updateMusic(mode: MusicMode): void {
    const context = this.context;
    if (mode !== this.mode) {
      this.mode = mode;
      if (this.musicRunning && context?.state === 'running') {
        this.nextStep = Math.max(this.nextStep, context.currentTime + 0.05);
      }
    }
    if (!context) return;
    this.syncMusicClock(context);
    if (this.musicRunning) this.scheduleMusic(context);
  }

  private scheduleMusic(context: AudioContext): void {
    const mode = this.mode, out = this.music;
    if (!out) return;
    const now = context.currentTime;
    if (mode === 'off' || this.muted || this.musicVolume <= 0.001) { this.nextStep = now + 0.05; return; }
    const pattern = PATTERNS[mode];
    const step = 60 / pattern.bpm / 4;
    this.nextStep = Math.max(this.nextStep, now);
    while (this.nextStep < now + 0.2) {
      this.scheduleStep(context, out, pattern, this.stepIndex, this.nextStep, step);
      this.stepIndex = (this.stepIndex + 1) % 16;
      this.nextStep += step;
    }
  }

  private scheduleStep(context: AudioContext, out: AudioNode, pattern: Pattern, index: number, time: number, step: number): void {
    if (this.musicVoices.size > MUSIC_VOICE_LIMIT) return;
    const note = pattern.bass[index];
    if (note !== null) {
      // Dark filtered bass: a triangle under a quiet detuned saw.
      const frequency = 55 * 2 ** (note / 12);
      this.musicNote(context, out, 'triangle', frequency, frequency, time, step * 1.8, 0.22);
      this.musicNote(context, out, 'sawtooth', frequency * 1.005, frequency, time, step * 1.4, 0.035);
    }
    if (pattern.kick & (1 << (15 - index))) this.musicNote(context, out, 'sine', 92, 38, time, 0.16, 0.3);
    if (pattern.hat & (1 << (15 - index))) this.musicHat(context, out, time, index % 4 === 2 ? 0.05 : 0.025);
    // Once per bar, a low pad swell sets the mood (louder when tense).
    if (index === 0) this.musicNote(context, out, 'sawtooth', 110, 110, time, step * 16, pattern.pad, 1200);
  }

  private musicNote(context: AudioContext, out: AudioNode, wave: OscillatorType, from: number, to: number,
    start: number, duration: number, volume: number, lowpass = 700): void {
    const oscillator = context.createOscillator();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + duration);
    filter.type = 'lowpass';
    filter.frequency.value = lowpass;
    const attack = duration > 1 ? duration * 0.35 : 0.006;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(filter).connect(gain).connect(out);
    this.musicVoices.add(oscillator);
    oscillator.onended = () => {
      oscillator.disconnect(); filter.disconnect(); gain.disconnect();
      this.musicVoices.delete(oscillator);
    };
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  private musicHat(context: AudioContext, out: AudioNode, start: number, volume: number): void {
    const source = context.createBufferSource();
    source.buffer = this.noise!;
    const filter = context.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 6500;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.035);
    source.connect(filter).connect(gain).connect(out);
    this.musicVoices.add(source);
    source.onended = () => {
      source.disconnect(); filter.disconnect(); gain.disconnect();
      this.musicVoices.delete(source);
    };
    source.start(start, Math.random() * 0.1, 0.04);
  }

  play(cue: Cue): void {
    const context = this.context;
    const output = this.acoustics;
    if (this.muted || this.sfxVolume <= 0.001 || !context || !output || context.state !== 'running') return;

    const now = context.currentTime;
    const last = this.lastPlayed.get(cue) ?? -Infinity;
    const elapsed = now - last;
    const priority = PRIORITY.has(cue);
    const tones = CUES[cue];
    const limit = priority ? MAX_VOICES : COMBAT_VOICE_LIMIT;
    const report = FIRE[cue];
    if (elapsed < (MIN_GAP[cue] ?? report?.interval ?? (priority ? 0.15 : 0.045))
      || this.voices + tones.length + Number(Boolean(report)) > limit) return;
    this.lastPlayed.set(cue, now);

    let pitch = report ? 0.965 + Math.random() * 0.07 : 1;
    const volume = report ? 0.92 + Math.random() * 0.16 : 1;
    if (cue === 'scrap') {
      this.scrapChain = elapsed < 0.35 ? Math.min(this.scrapChain + 1, 5) : 0;
      pitch = 2 ** (this.scrapChain / 6);
    }
    if (report) this.playNoise(context, output, now, report.noise, report.volume * volume, report.frequency * pitch);
    for (const tone of tones) this.playTone(context, output, tone, now, pitch, volume);
  }

  private playNoise(context: AudioContext, output: AudioNode, now: number, duration: number, volume: number, frequency: number): void {
    const source = context.createBufferSource();
    source.buffer = this.noise!;
    const color = context.createBiquadFilter();
    color.type = 'bandpass';
    color.frequency.value = frequency;
    color.Q.value = 0.48;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    source.connect(color).connect(gain).connect(output);
    this.voices++;
    source.onended = () => {
      source.disconnect(); color.disconnect(); gain.disconnect();
      this.voices--;
    };
    source.start(now, Math.random() * 0.05, duration);
  }

  private playTone(context: AudioContext, output: AudioNode, tone: Tone, now: number, pitch: number, scale: number): void {
    const [wave, from, to, duration, volume, delay = 0] = tone;
    const start = now + delay;
    const end = start + duration;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(from * pitch, start);
    oscillator.frequency.exponentialRampToValueAtTime(to * pitch, end);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume * scale, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, end - 0.005);
    gain.gain.linearRampToValueAtTime(0, end);
    oscillator.connect(gain);
    gain.connect(output);
    this.voices++;
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
      this.voices--;
    };
    oscillator.start(start);
    oscillator.stop(end);
  }
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}
