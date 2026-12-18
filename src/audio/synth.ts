import type { WeaponId } from '../engine/types';

type Cue = WeaponId | 'hit' | 'crit' | 'scrap' | 'dash' | 'level' | 'hurt' | 'shop' | 'boss' | 'pickup' | 'boom';
type Tone = readonly [
  wave: OscillatorType, from: number, to: number, duration: number, volume: number, delay?: number,
];

const CUES: Record<Cue, readonly Tone[]> = {
  pulse: [['triangle', 520, 210, 0.08, 0.15]],
  scatter: [['sawtooth', 170, 45, 0.11, 0.12], ['square', 290, 95, 0.045, 0.06, 0.018]],
  arc: [['square', 350, 890, 0.055, 0.07], ['triangle', 940, 310, 0.09, 0.11, 0.032]],
  rail: [['sawtooth', 1200, 95, 0.16, 0.12], ['sine', 105, 43, 0.19, 0.18]],
  cryo: [['sine', 1850, 1260, 0.13, 0.1], ['triangle', 1380, 940, 0.11, 0.07, 0.045]],
  coil: [['triangle', 170, 580, 0.15, 0.14], ['sine', 340, 1160, 0.14, 0.08]],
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

const MASTER_VOLUME = 0.24;
const MAX_VOICES = 24;
const COMBAT_VOICE_LIMIT = 16;

export class Synth {
  private context?: AudioContext;
  private master?: GainNode;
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

  /** Clear pickup pitch and cue cooldowns when starting a new run. */
  reset(): void {
    this.scrapChain = 0;
    this.lastPlayed.clear();
  }

  play(cue: Cue): void {
    const context = this.context;
    const master = this.master;
    if (this.muted || !context || !master || context.state !== 'running') return;

    const now = context.currentTime;
    const last = this.lastPlayed.get(cue) ?? -Infinity;
    const elapsed = now - last;
    const priority = cue === 'level' || cue === 'hurt' || cue === 'shop' || cue === 'boss';
    const tones = CUES[cue];
    const limit = priority ? MAX_VOICES : COMBAT_VOICE_LIMIT;
    if (elapsed < (priority ? 0.15 : 0.045) || this.voices + tones.length > limit) return;
    this.lastPlayed.set(cue, now);

    let pitch = 1;
    if (cue === 'scrap') {
      this.scrapChain = elapsed < 0.35 ? Math.min(this.scrapChain + 1, 5) : 0;
      pitch = 2 ** (this.scrapChain / 6);
    }
    for (const tone of tones) this.playTone(context, master, tone, now, pitch);
  }

  private playTone(context: AudioContext, master: GainNode, tone: Tone, now: number, pitch: number): void {
    const [wave, from, to, duration, volume, delay = 0] = tone;
    const start = now + delay;
    const end = start + duration;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(from * pitch, start);
    oscillator.frequency.exponentialRampToValueAtTime(to * pitch, end);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, end - 0.005);
    gain.gain.linearRampToValueAtTime(0, end);
    oscillator.connect(gain);
    gain.connect(master);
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
