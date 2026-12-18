import type { Surface } from '../engine/data/structures';
import type { WeaponId } from '../engine/types';

type Cue = WeaponId | Surface | 'shockwave' | 'hit' | 'crit' | 'scrap' | 'dash' | 'level' | 'hurt' | 'shop' | 'boss' | 'pickup' | 'boom';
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
};

// Minimum time between shots from equipped copies of the same weapon.
const FIRE: Partial<Record<Cue, { interval: number; noise: number; volume: number; frequency: number }>> = {
  pulse: { interval: 0.051, noise: 0.045, volume: 0.23, frequency: 3200 },
  scatter: { interval: 0.065, noise: 0.105, volume: 0.34, frequency: 2300 },
  arc: { interval: 0.047, noise: 0.033, volume: 0.19, frequency: 3500 },
  rail: { interval: 0.065, noise: 0.12, volume: 0.33, frequency: 4100 },
  cryo: { interval: 0.06, noise: 0.058, volume: 0.16, frequency: 1250 },
  coil: { interval: 0.052, noise: 0.052, volume: 0.28, frequency: 2800 },
};

const MASTER_VOLUME = 0.24;
const MAX_VOICES = 24;
const COMBAT_VOICE_LIMIT = 16;

export class Synth {
  private context?: AudioContext;
  private master?: GainNode;
  private acoustics?: BiquadFilterNode;
  private noise?: AudioBuffer;
  private indoors = false;
  private muted = false;
  private resuming = false;
  private voices = 0;
  private readonly lastPlayed = new Map<Cue, number>();
  private scrapChain = 0;

  // Call synchronously from a user gesture. Playback never creates or resumes a context.
  unlock(): void {
    if (!this.context) {
      if (typeof AudioContext === 'undefined') return;
      try {
        const context = new AudioContext();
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
        const acoustics = context.createBiquadFilter();
        acoustics.type = 'lowpass';
        acoustics.Q.value = 0.45;
        acoustics.frequency.value = this.indoors ? 2900 : 13500;
        acoustics.connect(limiter);
        this.acoustics = acoustics;
        this.noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.18), context.sampleRate);
        const samples = this.noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        this.context = context;
        this.master = master;
      } catch {
        return;
      }
    }

    const context = this.context;
    if (context.state === 'running' || context.state === 'closed' || this.resuming) return;
    this.resuming = true;
    void context.resume().catch(() => {
      // Audio may be blocked; a later gesture can retry.
    }).finally(() => { this.resuming = false; });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.context && this.master) {
      this.master.gain.setValueAtTime(muted ? 0 : MASTER_VOLUME, this.context.currentTime);
    }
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

  play(cue: Cue): void {
    const context = this.context;
    const output = this.acoustics;
    if (this.muted || !context || !output || context.state !== 'running') return;

    const now = context.currentTime;
    const last = this.lastPlayed.get(cue) ?? -Infinity;
    const elapsed = now - last;
    const priority = cue === 'level' || cue === 'hurt' || cue === 'shop' || cue === 'boss';
    const tones = CUES[cue];
    const limit = priority ? MAX_VOICES : COMBAT_VOICE_LIMIT;
    const report = FIRE[cue];
    if (elapsed < (report?.interval ?? (priority ? 0.15 : 0.045))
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
