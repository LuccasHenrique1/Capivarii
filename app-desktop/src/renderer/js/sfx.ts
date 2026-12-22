import { DEFAULT_SFX_VOLUME } from '../../shared/defaults.js';

export type SfxName = 'hover' | 'click' | 'confirm' | 'pop' | 'notify' | 'toggle' | 'tick';

/** Sounds of the Home and the box, synthesized with Web Audio (from the approved prototype, etapa 3). */
export type SynthName =
  | 'nav' // a tick whose note climbs a pentatonic scale with the position in the row
  | 'dock' // the same, softer and lower, for the dock
  | 'enter' // confirm
  | 'back'
  | 'boxOpen' // the case opening on its hinge
  | 'lift' // pulling the game out
  | 'touch' // the game touching the slot
  | 'seat' // the game clicking home
  | 'launch' // the start chord
  | 'popUp' // a sheet or popover appearing
  | 'invite' // someone calls you to the squad
  | 'count' // each number of the countdown
  | 'go' // "Já!"
  | 'sparkle'; // the crown landing on someone

const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

class SfxEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers: Map<SfxName, AudioBuffer> = new Map();
  private enabled = true;
  private volume = DEFAULT_SFX_VOLUME;

  private soundUrls: Record<SfxName, string> = {
    hover: './assets/sounds/sfx_hover.mp3',
    click: './assets/sounds/sfx_click.mp3',
    confirm: './assets/sounds/sfx_confirm.mp3',
    pop: './assets/sounds/sfx_pop.mp3',
    notify: './assets/sounds/sfx_notify.mp3',
    toggle: './assets/sounds/sfx_toggle.mp3',
    tick: './assets/sounds/sfx_tick.mp3',
  };

  private volumes: Record<SfxName, number> = {
    hover: 0.55,
    click: 1.0,
    confirm: 0.9,
    pop: 0.85,
    notify: 0.8,
    toggle: 0.85,
    tick: 0.7,
  };

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
  }

  /** Master volume for every interface sound, 0..1 (Settings › Appearance). */
  setVolume(volume: number) {
    this.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : DEFAULT_SFX_VOLUME;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
  }

  getVolume() {
    return this.volume;
  }

  async init() {
    if (this.ctx) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);

      // Preload all sounds
      for (const [name, url] of Object.entries(this.soundUrls) as [SfxName, string][]) {
        fetch(url)
          .then((res) => res.arrayBuffer())
          .then((buf) => this.ctx!.decodeAudioData(buf))
          .then((decoded) => this.buffers.set(name, decoded))
          .catch(() => {});
      }
    } catch {
      // AudioContext unavailable
    }
  }

  private ready(): AudioContext | null {
    if (!this.enabled || !this.ctx || !this.master || this.volume <= 0) return null;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  play(name: SfxName) {
    const ctx = this.ready();
    if (!ctx) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;

    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = this.volumes[name] ?? 1.0;
      source.connect(gain);
      gain.connect(this.master!);
      source.start(0);
    } catch {
      // Playback failed
    }
  }

  /** A synthesized sound. `index` picks the note for 'nav' and 'dock'. */
  synth(name: SynthName, index = 0) {
    const ctx = this.ready();
    if (!ctx) return;
    const note = (base: number) => base * 2 ** (SCALE[((index % SCALE.length) + SCALE.length) % SCALE.length] / 12);
    try {
      switch (name) {
        case 'nav':
          this.tone(ctx, note(660), 0.07, 'triangle', 0.09);
          break;
        case 'dock':
          this.tone(ctx, note(520), 0.06, 'sine', 0.08);
          break;
        case 'enter':
          this.tone(ctx, 880, 0.09, 'triangle', 0.1);
          this.tone(ctx, 1320, 0.14, 'sine', 0.08, 0.06);
          break;
        case 'back':
          this.tone(ctx, 660, 0.08, 'triangle', 0.09);
          this.tone(ctx, 440, 0.12, 'sine', 0.07, 0.05);
          break;
        case 'boxOpen':
          this.noise(ctx, 0.05, 0.25, 2500, 1200, 0, 3);
          this.tone(ctx, 180, 0.12, 'sine', 0.12, 0.01, 0.6);
          this.noise(ctx, 0.04, 0.15, 4000, 2500, 0.12, 4);
          break;
        case 'lift':
          this.noise(ctx, 0.35, 0.08, 600, 3500, 0, 0.8);
          break;
        case 'touch':
          this.noise(ctx, 0.025, 0.2, 5000, 3000, 0, 6);
          break;
        case 'seat':
          this.noise(ctx, 0.03, 0.35, 3500, 1500, 0, 5);
          this.tone(ctx, 140, 0.1, 'sine', 0.18, 0, 0.7);
          break;
        case 'launch':
          [0, 4, 7, 12].forEach((s, i) => this.tone(ctx, 523 * 2 ** (s / 12), 0.22, 'triangle', 0.08, i * 0.07));
          break;
        case 'popUp':
          this.tone(ctx, 740, 0.1, 'sine', 0.1, 0, 1.6);
          break;
        case 'invite':
          [0, 5, 9].forEach((s, i) => this.tone(ctx, 587 * 2 ** (s / 12), 0.2, 'sine', 0.12, i * 0.11));
          break;
        case 'count':
          this.tone(ctx, 440 * 2 ** (index / 12), 0.12, 'triangle', 0.16);
          this.noise(ctx, 0.02, 0.12, 4200, 3000, 0, 5);
          break;
        case 'go':
          [0, 7, 12].forEach((s) => this.tone(ctx, 440 * 2 ** (s / 12), 0.55, 'triangle', 0.1));
          this.noise(ctx, 0.3, 0.06, 900, 5200, 0, 0.8);
          break;
        case 'sparkle':
          [0, 4, 7, 12, 16].forEach((s, i) => this.tone(ctx, 1318 * 2 ** (s / 12), 0.16, 'sine', 0.05, i * 0.045));
          break;
      }
    } catch {
      // Playback failed
    }
  }

  private tone(ctx: AudioContext, freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slide = 0) {
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noiseBuffers = new Map<number, AudioBuffer>();

  private noise(ctx: AudioContext, dur: number, vol: number, from: number, to: number, when = 0, q = 1) {
    const t = ctx.currentTime + when;
    const length = Math.max(1, Math.round(ctx.sampleRate * dur));
    let buffer = this.noiseBuffers.get(length);
    if (!buffer) {
      buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const d = buffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuffers.set(length, buffer);
    }
    const n = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.buffer = buffer;
    n.connect(f).connect(g).connect(this.master!);
    n.start(t);
  }
}

export const sfx = new SfxEngine();
