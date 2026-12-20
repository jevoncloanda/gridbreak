import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Synth } from '../synth';

function audioParam() {
  return { value: 0, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn() };
}

function node() {
  return {
    connect: vi.fn((destination: unknown) => destination), disconnect: vi.fn(),
    gain: audioParam(), Q: audioParam(), frequency: audioParam(),
    threshold: audioParam(), knee: audioParam(), ratio: audioParam(), attack: audioParam(), release: audioParam(),
  };
}

function voice() {
  return { ...node(), buffer: undefined as { samples: Float32Array } | undefined, start: vi.fn(), stop: vi.fn() };
}

class MockContext {
  state: AudioContextState | 'interrupted' = 'suspended';
  currentTime = 0;
  readonly sampleRate = 48000;
  readonly destination = node();
  readonly sources: ReturnType<typeof voice>[] = [];
  onstatechange?: () => void;
  // Some blocked Safari resume requests stay pending until another gesture.
  readonly resume = vi.fn(() => new Promise<void>(() => {}));
  readonly close = vi.fn(async () => {});
  readonly createGain = node;
  readonly createDynamicsCompressor = node;
  readonly createBiquadFilter = node;
  readonly createBuffer = vi.fn((_channels: number, length: number, _sampleRate: number) => ({
    samples: new Float32Array(length),
    getChannelData() { return this.samples; },
  }));

  createOscillator = () => this.makeSource();
  createBufferSource = () => this.makeSource();

  private makeSource() {
    const source = voice();
    this.sources.push(source);
    return source;
  }

  transition(state: MockContext['state'], time = this.currentTime) {
    this.state = state;
    this.currentTime = time;
    this.onstatechange?.();
  }
}

let context: MockContext;
let host: { AudioContext?: typeof MockContext; webkitAudioContext?: typeof MockContext };
let page: { visibilityState: 'visible' | 'hidden' };

beforeEach(() => {
  context = new MockContext();
  const Context = class extends MockContext { constructor() { super(); return context; } };
  host = { AudioContext: Context, webkitAudioContext: Context };
  page = { visibilityState: 'visible' };
  vi.stubGlobal('window', host);
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('document', page);
});

afterEach(() => vi.unstubAllGlobals());

it('selects the playback audio session and primes WebKit once with a silent sample', () => {
  const audioSession = { type: 'auto' };
  vi.stubGlobal('navigator', { audioSession });
  delete host.AudioContext;
  const synth = new Synth();
  synth.unlock();
  expect(audioSession.type).toBe('playback');
  expect(context.resume).toHaveBeenCalledOnce();
  expect(context.createBuffer).toHaveBeenCalledWith(1, 1, context.sampleRate);
  const [silent] = context.sources;
  expect(silent.buffer).toMatchObject({ samples: new Float32Array([0]) });
  expect(silent.connect).toHaveBeenCalledWith(context.destination);
  expect(silent.start).toHaveBeenCalledWith(0);
  synth.unlock();
  expect(context.sources).toHaveLength(1);
  expect(context.resume).toHaveBeenCalledTimes(2);
});

it('prefers the standard constructor and tolerates an unavailable Audio Session API', () => {
  host.webkitAudioContext = class extends MockContext { constructor() { super(); throw new Error('unused fallback'); } };
  expect(() => new Synth().unlock()).not.toThrow();
  expect(context.resume).toHaveBeenCalledOnce();
});

it('continues unlocking when the Audio Session type setter throws', () => {
  vi.stubGlobal('navigator', { audioSession: { set type(_type: string) { throw new Error('restricted'); } } });
  expect(() => new Synth().unlock()).not.toThrow();
  expect(context.resume).toHaveBeenCalledOnce();
});

it('does nothing when both audio constructors are unavailable', () => {
  delete host.AudioContext;
  delete host.webkitAudioContext;
  const synth = new Synth();
  expect(() => { synth.unlock(); synth.recover(); synth.updateMusic('tense'); }).not.toThrow();
  expect(context.resume).not.toHaveBeenCalled();
});

it.each(['suspended', 'interrupted'] as const)('retries a %s context on a new gesture even while a resume is pending', state => {
  context.state = state;
  const synth = new Synth();
  synth.unlock();
  expect(context.resume).toHaveBeenCalledOnce();
  synth.unlock();
  expect(context.resume).toHaveBeenCalledTimes(2);
  context.transition('running');
  synth.unlock();
  expect(context.resume).toHaveBeenCalledTimes(2);
  expect(context.sources).toHaveLength(1);
});

it('recovers automatically when visible and retries when returning from a hidden page', () => {
  const synth = new Synth();
  synth.recover();
  expect(context.resume).not.toHaveBeenCalled();
  context.state = 'running';
  synth.unlock();
  context.transition('interrupted');
  expect(context.resume).toHaveBeenCalledOnce();
  context.transition('running');
  page.visibilityState = 'hidden';
  context.transition('interrupted');
  synth.recover();
  expect(context.resume).toHaveBeenCalledOnce();
  page.visibilityState = 'visible';
  synth.recover();
  expect(context.resume).toHaveBeenCalledTimes(2);
});

it.each(['suspended', 'interrupted'] as const)('starts and resumes stored tension music from %s without stale notes', state => {
  context.state = state;
  const synth = new Synth();
  synth.updateMusic('tense');
  synth.unlock();
  expect(context.sources).toHaveLength(1);

  context.transition('running', 10);
  const initialNotes = context.sources.slice(1);
  expect(initialNotes.length).toBeGreaterThan(0);
  expect(initialNotes[0].start.mock.calls[0][0]).toBe(10);

  context.transition(state);
  for (const note of initialNotes) expect(note.disconnect).toHaveBeenCalledOnce();
  synth.updateMusic('combat');
  synth.updateMusic('tense');
  const firstNewNote = context.sources.length;
  context.transition('running', 80);
  const restarted = context.sources.slice(firstNewNote);
  expect(restarted.length).toBeGreaterThan(0);
  expect(restarted.length).toBeLessThanOrEqual(initialNotes.length);
  for (const note of restarted) {
    const start = note.start.mock.calls[0][0];
    expect(start).toBeGreaterThanOrEqual(80);
    expect(start).toBeLessThan(80.2);
  }
  synth.updateMusic('tense');
  expect(context.sources.slice(firstNewNote)).toHaveLength(restarted.length);
});
