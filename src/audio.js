/**
 * Pure Web Audio API procedural soundscape, singing-bowl chime, and soft broadcast alert.
 */
export class StageAudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.sceneId = 'break';
    this.intensity = 0.55;

    this.masterGain = null;
    this.noiseFilter = null;
    this.noiseGain = null;
    this.droneOscA = null;
    this.droneOscB = null;
    this.droneGain = null;
  }

  ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);
    this.masterGain = master;

    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.03 * white) / 1.03;
        data[i] = lastOut * 2.4;
      }
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = buffer;
    noiseSrc.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = 520;
    noiseFilter.Q.value = 0.7;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.25;

    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noiseSrc.start();

    this.noiseFilter = noiseFilter;
    this.noiseGain = noiseGain;

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.03;
    droneGain.connect(master);
    this.droneGain = droneGain;

    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 320;
    droneFilter.connect(droneGain);

    const oscA = ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.value = 110;
    oscA.connect(droneFilter);
    oscA.start();

    const oscB = ctx.createOscillator();
    oscB.type = 'sine';
    oscB.frequency.value = 164.81;
    oscB.connect(droneFilter);
    oscB.start();

    this.droneOscA = oscA;
    this.droneOscB = oscB;

    this.applySceneTuning(true);
    return ctx;
  }

  toggle() {
    this.enabled = !this.enabled;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    this.applySceneTuning(false);
    return this.enabled;
  }

  setScene(sceneId) {
    this.sceneId = sceneId;
    if (this.ctx) {
      this.applySceneTuning(false);
    }
  }

  setIntensity(norm) {
    this.intensity = Math.max(0, Math.min(1, norm));
    if (this.ctx) {
      this.applySceneTuning(false);
    }
  }

  applySceneTuning(immediate) {
    if (!this.ctx || !this.masterGain || !this.noiseFilter || !this.noiseGain || !this.droneGain) return;
    const now = this.ctx.currentTime;
    const tc = immediate ? 0.02 : 0.45;

    const profiles = {
      break: { cutoff: 420 + this.intensity * 360, noise: 0.28, freqA: 110, freqB: 164.81, drone: 0.028 },
      lab: { cutoff: 340 + this.intensity * 620, noise: 0.24, freqA: 98, freqB: 146.83, drone: 0.036 },
      discussion: { cutoff: 580 + this.intensity * 420, noise: 0.2, freqA: 130.81, freqB: 196, drone: 0.022 },
      warmup: { cutoff: 460 + this.intensity * 380, noise: 0.22, freqA: 123.47, freqB: 185, drone: 0.03 },
    };

    const p = profiles[this.sceneId] ?? profiles.break;
    const targetMaster = this.enabled ? 0.08 + this.intensity * 0.26 : 0.0001;

    this.masterGain.gain.setTargetAtTime(targetMaster, now, tc);
    this.noiseFilter.frequency.setTargetAtTime(p.cutoff, now, tc);
    this.noiseGain.gain.setTargetAtTime(p.noise, now, tc);
    this.droneGain.gain.setTargetAtTime(p.drone * (0.5 + this.intensity * 0.8), now, tc);
    this.droneOscA.frequency.setTargetAtTime(p.freqA, now, tc);
    this.droneOscB.frequency.setTargetAtTime(p.freqB, now, tc);
  }

  playPulseTone() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const base = this.sceneId === 'lab' ? 528 : this.sceneId === 'discussion' ? 440 : 396;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.008, now + 0.9);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.05, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.1);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 1.15);
  }

  playBroadcastPing() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (const [offset, freq] of [
      [0, 587.33],
      [0.14, 880],
    ]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(0.06, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.7);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.75);
    }
  }

  playCompletionChime() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const triggerBowl = (startOffset, fundamental) => {
      const now = ctx.currentTime + startOffset;
      const partials = [
        { ratio: 1, amp: 0.14, dur: 4.2 },
        { ratio: 2.756, amp: 0.05, dur: 2.8 },
        { ratio: 5.404, amp: 0.018, dur: 1.6 },
      ];

      for (const p of partials) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(fundamental * p.ratio, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(p.amp, now + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + p.dur + 0.05);
      }
    };

    triggerBowl(0, 432);
    triggerBowl(0.85, 528);
  }
}
