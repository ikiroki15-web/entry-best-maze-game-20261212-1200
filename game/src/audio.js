// All of Lumenfall's sound is synthesised in the browser: a low observatory
// hum, glassy shard chimes, and the deep bell of the exit gate. No files,
// no network, and nothing starts until the player first interacts.

export class ObservatoryAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.muted = false;
    this.ambientNodes = [];
  }

  unlock() {
    if (this.context) {
      if (this.context.state === 'suspended') this.context.resume();
      return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    this.context = new AudioCtor();
    this.master = this.context.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(this.context.destination);
    this.startAmbient();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  }

  startAmbient() {
    const ctx = this.context;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.035;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    padGain.connect(filter).connect(this.master);
    for (const frequency of [110, 164.81, 220]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      osc.connect(padGain);
      osc.start();
      this.ambientNodes.push(osc);
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain).connect(filter.frequency);
    lfo.start();
    this.ambientNodes.push(lfo);
  }

  tone(frequency, { type = 'sine', seconds = 0.25, volume = 0.18, delay = 0, glideTo = null } = {}) {
    if (!this.context || this.muted) return;
    const ctx = this.context;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, start + seconds);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    osc.connect(gain).connect(this.master);
    osc.start(start);
    osc.stop(start + seconds + 0.05);
  }

  step(sprinting) {
    this.tone(sprinting ? 92 : 76, { type: 'triangle', seconds: 0.07, volume: 0.035 });
  }

  shard(index) {
    const scale = [659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
    this.tone(scale[index % scale.length], { seconds: 0.5, volume: 0.16 });
    this.tone(scale[index % scale.length] * 2, { seconds: 0.3, volume: 0.05, delay: 0.03 });
  }

  pickup() {
    this.tone(523.25, { type: 'triangle', seconds: 0.18, volume: 0.14 });
    this.tone(783.99, { type: 'triangle', seconds: 0.24, volume: 0.12, delay: 0.08 });
  }

  keyFound() {
    [392, 523.25, 659.25, 783.99].forEach((note, i) =>
      this.tone(note, { type: 'triangle', seconds: 0.45, volume: 0.16, delay: i * 0.09 }));
  }

  lockedGate() {
    this.tone(146.83, { type: 'square', seconds: 0.22, volume: 0.06 });
    this.tone(110, { type: 'square', seconds: 0.3, volume: 0.06, delay: 0.12 });
  }

  flare() {
    this.tone(320, { type: 'sawtooth', seconds: 0.55, volume: 0.05, glideTo: 1480 });
  }

  chalk() {
    this.tone(1900, { type: 'triangle', seconds: 0.06, volume: 0.05 });
  }

  sentinelHit() {
    this.tone(220, { type: 'sawtooth', seconds: 0.5, volume: 0.14, glideTo: 73.42 });
    this.tone(466.16, { seconds: 0.35, volume: 0.1, delay: 0.05 });
  }

  shrine() {
    [329.63, 493.88, 659.25].forEach((note, i) =>
      this.tone(note, { seconds: 0.7, volume: 0.11, delay: i * 0.12 }));
  }

  depthComplete() {
    [261.63, 392, 523.25, 659.25, 783.99].forEach((note, i) =>
      this.tone(note, { type: 'triangle', seconds: 0.9, volume: 0.15, delay: i * 0.13 }));
    this.tone(130.81, { seconds: 1.6, volume: 0.16, delay: 0.1 });
  }

  victory() {
    [261.63, 329.63, 392, 523.25, 659.25, 783.99, 1046.5].forEach((note, i) =>
      this.tone(note, { type: 'triangle', seconds: 1.1, volume: 0.15, delay: i * 0.16 }));
  }
}
