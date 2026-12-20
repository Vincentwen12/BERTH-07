'use strict';
/* ============================================================
 *  audio.js — 实时合成音效（无外部音频文件）
 *  户外枪声用延迟回声总线，不依赖高开销卷积混响。
 * ============================================================ */
class SFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.comp = null;
    this.noiseBuf = null;
    this.volume = 0.7;
    this.paused = false;
    this.spaceIn = null;
    this._ambient = false;
    this.samples = {};
    this.samplesLoaded = false;
    this._soundsPromise = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      this._ensureSamples();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch (e) { return; }
    const ctx = this.ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.volume * (this.paused ? 0.3 : 1);
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16;
    this.comp.knee.value = 22;
    this.comp.ratio.value = 5;
    this.comp.attack.value = 0.003;
    this.comp.release.value = 0.22;
    this.comp.connect(this.master);
    this.master.connect(ctx.destination);

    // 户外回声：两条短延迟
    this.spaceIn = ctx.createGain();
    this.spaceIn.gain.value = 1;
    const echoes = [
      { time: 0.085, freq: 1900, gain: 0.5 },
      { time: 0.18, freq: 950, gain: 0.26 }
    ];
    for (const e of echoes) {
      const d = ctx.createDelay(1);
      d.delayTime.value = e.time;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = e.freq;
      const g = ctx.createGain();
      g.gain.value = e.gain;
      this.spaceIn.connect(d);
      d.connect(f);
      f.connect(g);
      g.connect(this.comp);
    }

    // 1 秒白噪声
    const len = Math.floor(ctx.sampleRate * 1.0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this._ensureSamples();
    this.startAmbient();
    if (ctx.state === 'suspended') ctx.resume();
  }

  /** 声音采样脚本很大，放到主菜单出现之后再后台拉取。 */
  preloadSamples() {
    return this._ensureSamples();
  }

  _ensureSamples() {
    if (window.BERTH_SOUNDS) {
      if (this.ctx) this.loadSamples();
      return Promise.resolve();
    }
    if (this._soundsPromise) return this._soundsPromise;
    this._soundsPromise = new Promise(resolve => {
      const s = document.createElement('script');
      s.src = 'assets/sounds.js';
      s.async = true;
      s.onload = () => {
        this._soundsPromise = null;
        if (this.ctx) this.loadSamples();
        resolve();
      };
      s.onerror = () => { this._soundsPromise = null; resolve(); };
      document.head.appendChild(s);
    });
    return this._soundsPromise;
  }

  setVolume(v01) {
    this.volume = U.clamp(v01, 0, 1);
    if (this.master) this.master.gain.value = this.volume * (this.paused ? 0.3 : 1);
  }

  setPaused(p) {
    this.paused = !!p;
    if (this.master) this.master.gain.value = this.volume * (p ? 0.3 : 1);
  }

  _b64ToBuffer(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  loadSamples() {
    const A = window.BERTH_SOUNDS;
    if (!this.ctx || !A || this.samplesLoaded) return;
    this.samplesLoaded = true;
    for (const key of Object.keys(A)) {
      try {
        const buf = this._b64ToBuffer(A[key]);
        const p = this.ctx.decodeAudioData(buf);
        if (p && p.then) {
          p.then(b => { this.samples[key] = b; }).catch(() => {});
        } else {
          this.ctx.decodeAudioData(buf, b => { this.samples[key] = b; }, () => {});
        }
      } catch (e) { /* ignore */ }
    }
  }

  _sample(key, gain, pan, rate, wet) {
    const buf = this.samples && this.samples[key];
    if (!buf || !this.ctx) return false;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate || 1;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    const dur = buf.duration / (rate || 1);
    g.gain.setValueAtTime(gain, t);
    g.gain.setValueAtTime(gain, t + Math.max(0, dur - 0.035));
    g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(g);
    this._connect(g, wet || 0, pan === undefined ? 0 : pan);
    src.start(t);
    return true;
  }

  startAmbient() {
    const ctx = this.ctx;
    if (!ctx || this._ambient) return;
    this._ambient = true;
    // 低风声
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuf;
    wind.loop = true;
    const wf = ctx.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = 180;
    wf.Q.value = 0.4;
    const wg = ctx.createGain();
    wg.gain.value = 0.045;
    wind.connect(wf); wf.connect(wg); wg.connect(this.master);
    wind.start(0, 0.13);
    // 细雨
    const rain = ctx.createBufferSource();
    rain.buffer = this.noiseBuf;
    rain.loop = true;
    const rf = ctx.createBiquadFilter();
    rf.type = 'bandpass';
    rf.frequency.value = 1700;
    rf.Q.value = 0.35;
    const rg = ctx.createGain();
    rg.gain.value = 0.024;
    rain.connect(rf); rf.connect(rg); rg.connect(this.master);
    rain.start(0, 0.47);
    // 远处机械低鸣
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = 46;
    const og = ctx.createGain();
    og.gain.value = 0.012;
    o.connect(og); og.connect(this.master);
    o.start();
  }

  _connect(g, wet, pan) {
    const ctx = this.ctx;
    let node = g;
    if (pan !== null && pan !== undefined && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p);
      node = p;
    }
    node.connect(this.comp);
    if (wet > 0 && this.spaceIn) {
      const s = ctx.createGain();
      s.gain.value = wet;
      g.connect(s);
      s.connect(this.spaceIn);
    }
  }

  _noise(dur, type, freq, q, gain, delay, freqEnd, wet, pan) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    delay = delay || 0;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(Math.max(20, freq), t);
    f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g);
    this._connect(g, wet || 0, pan);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.06);
  }

  _tone(type, f0, f1, dur, gain, delay, wet, pan) {
    const ctx = this.ctx;
    if (!ctx) return;
    delay = delay || 0;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(10, f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    this._connect(g, wet || 0, pan);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  /* ---------------- 枪声 ---------------- */
  shot(kind, vol, pan) {
    if (!this.ctx) return;
    const v = U.clamp(vol === undefined ? 1 : vol, 0.05, 1);
    pan = pan || 0;
    if (kind === 'rifle') {
      const played = this._sample('rifle', 0.85 * v, pan, 0.96 + Math.random() * 0.08, 0.26);
      this._tone('triangle', 165, 48, 0.13, 0.3 * v, 0, 0.18, pan);
      this._noise(0.32, 'lowpass', 700, 0.5, 0.07 * v, 0.06, 240, 0.25, pan);
      if (!played) {
        this._noise(0.14, 'lowpass', 3000, 0.7, 0.55 * v, 0, 700, 0.22, pan);
        this._noise(0.045, 'highpass', 3000, 0.7, 0.2 * v, 0, 0, 0.12, pan);
      }
    } else if (kind === 'pistol') {
      const played = this._sample('handgun', 0.8 * v, pan, 0.95 + Math.random() * 0.08, 0.22);
      this._tone('triangle', 220, 58, 0.09, 0.3 * v, 0, 0.16, pan);
      if (!played) {
        this._noise(0.11, 'bandpass', 1600, 0.6, 0.5 * v, 0, 600, 0.2, pan);
        this._noise(0.04, 'highpass', 3300, 0.7, 0.17 * v, 0, 0, 0.1, pan);
      }
    } else if (kind === 'shotgun') {
      const played = this._sample('rifle', 0.95 * v, pan, 0.64 + Math.random() * 0.05, 0.3);
      this._tone('sine', 96, 32, 0.24, 0.62 * v, 0, 0.25, pan);
      this._noise(0.32, 'lowpass', 1100, 0.55, 0.38 * v, 0, 210, 0.35, pan);
      this._noise(0.12, 'highpass', 2200, 0.6, 0.14 * v, 0, 0, 0.2, pan);
      if (!played) {
        this._noise(0.26, 'lowpass', 900, 0.6, 0.7 * v, 0, 160, 0.3, pan);
        this._noise(0.12, 'lowpass', 250, 0.6, 0.45 * v, 0, 80, 0.3, pan);
      }
    } else if (kind === 'sniper') {
      const played = this._sample('rifle', 0.7 * v, pan, 1.18 + Math.random() * 0.05, 0.45);
      this._tone('triangle', 260, 70, 0.13, 0.3 * v, 0, 0.35, pan);
      this._noise(0.16, 'highpass', 1900, 0.6, 0.16 * v, 0, 0, 0.35, pan);
      if (!played) {
        this._noise(0.16, 'lowpass', 1300, 0.6, 0.45 * v, 0, 360, 0.4, pan);
      }
    } else if (kind === 'heavy') {
      const played = this._sample('rifle', 0.65 * v, pan, 0.86 + Math.random() * 0.05, 0.3);
      this._tone('triangle', 115, 40, 0.15, 0.3 * v, 0, 0.25, pan);
      this._noise(0.38, 'lowpass', 500, 0.5, 0.09 * v, 0.07, 150, 0.3, pan);
      if (!played) {
        this._noise(0.17, 'lowpass', 1500, 0.6, 0.34 * v, 0, 360, 0.35, pan);
        this._noise(0.05, 'highpass', 1900, 0.7, 0.08 * v, 0, 0, 0.18, pan);
      }
    } else {
      // enemy / distant
      const played = this._sample('rifle', 0.55 * v, pan, 0.94 + Math.random() * 0.08, 0.35);
      this._tone('triangle', 135, 50, 0.1, 0.14 * v, 0, 0.3, pan);
      if (!played) {
        this._noise(0.13, 'lowpass', 1100, 0.6, 0.26 * v, 0, 380, 0.38, pan);
        this._noise(0.04, 'highpass', 2100, 0.7, 0.07 * v, 0, 0, 0.18, pan);
      }
    }
  }

  reload(dur, vol) {
    if (!this.ctx) return;
    const v = vol === undefined ? 1 : vol;
    const d = Math.max(0.5, dur);
    this._noise(0.03, 'highpass', 3200, 0.6, 0.07 * v, 0.04, 0, 0.04, 0);
    this._noise(0.07, 'bandpass', 1000, 0.8, 0.14 * v, d * 0.32, 0, 0.05, 0);
    this._tone('sine', 240, 130, 0.06, 0.11 * v, d * 0.32, 0.05, 0);
    this._noise(0.09, 'lowpass', 480, 0.7, 0.2 * v, d * 0.7, 0, 0.06, 0);
    this._tone('sine', 150, 70, 0.07, 0.15 * v, d * 0.7, 0.05, 0);
    this._noise(0.045, 'bandpass', 2300, 0.8, 0.13 * v, d * 0.9, 0, 0.05, 0);
    this._noise(0.04, 'bandpass', 1700, 0.8, 0.09 * v, d * 0.9 + 0.06, 0, 0.04, 0);
  }

  /** 霰弹枪的两段泵动声。 */
  pump(delay) {
    if (!this.ctx) return;
    const d = delay === undefined ? 0.18 : delay;
    this._noise(0.045, 'bandpass', 1200, 1.3, 0.13, d, 0, 0.08, 0);
    this._tone('sine', 190, 95, 0.05, 0.07, d, 0.08, 0);
    this._noise(0.05, 'bandpass', 900, 1.3, 0.11, d + 0.17, 0, 0.08, 0);
    this._tone('sine', 160, 80, 0.04, 0.055, d + 0.17, 0.08, 0);
  }

  enemyStep(vol, pan) {
    if (!this.ctx) return;
    const v = U.clamp(vol === undefined ? 0.4 : vol, 0.01, 1);
    const played = this._sample('step' + (1 + Math.floor(Math.random() * 2)), 0.42 * v, pan, 0.92 + Math.random() * 0.14, 0.1);
    if (!played) {
      const f = 225 + Math.random() * 90;
      this._noise(0.075, 'lowpass', f, 0.5, 0.11 * v, 0, 0, 0.16, pan);
      this._tone('sine', 76, 40, 0.055, 0.06 * v, 0, 0.12, pan);
    } else {
      this._tone('sine', 76, 40, 0.055, 0.035 * v, 0, 0.12, pan);
    }
  }

  whiz(pan) {
    if (!this.ctx) return;
    this._noise(0.13, 'bandpass', 2800, 2.2, 0.14, 0, 800, 0.1, pan);
    this._tone('sine', 2000, 1100, 0.09, 0.018, 0, 0.1, pan);
  }

  radio() {
    if (!this.ctx) return;
    this._noise(0.07, 'highpass', 1600, 0.6, 0.045);
    this._tone('square', 760, 760, 0.045, 0.018, 0.02);
    this._tone('square', 560, 560, 0.05, 0.014, 0.1);
  }

  hit(head) {
    if (!this.ctx) return;
    this._noise(0.035, 'lowpass', 600, 0.6, 0.12, 0, 0, 0.04);
    this._tone('square', head ? 1750 : 1120, head ? 1350 : 800, 0.03, 0.05, 0, 0.05);
    if (head) {
      this._tone('triangle', 2350, 1850, 0.05, 0.04, 0.01, 0.06);
      this._sample('hit', 0.16, 0, 1.0, 0.05);
    }
  }

  kill(head) {
    if (!this.ctx) return;
    this._noise(0.1, 'lowpass', 380, 0.6, 0.16, 0, 0, 0.1);
    this._tone('triangle', head ? 620 : 480, head ? 380 : 300, 0.1, 0.065, 0, 0.1);
  }

  hurt() {
    if (!this.ctx) return;
    this._tone('sine', 120, 42, 0.24, 0.5, 0, 0.05);
    this._noise(0.18, 'lowpass', 420, 0.5, 0.3, 0, 0, 0.06);
    this._noise(0.05, 'highpass', 1800, 0.6, 0.05);
  }

  death() {
    if (!this.ctx) return;
    this._tone('sawtooth', 260, 40, 1.0, 0.2, 0, 0.06);
    this._noise(0.9, 'lowpass', 500, 0.4, 0.28, 0, 120, 0.08);
  }

  pickup() {
    if (!this.ctx) return;
    this._tone('sine', 620, 880, 0.07, 0.06);
    this._tone('sine', 880, 1080, 0.09, 0.045, 0.07);
  }

  step(alt) {
    if (!this.ctx) return;
    const played = this._sample('step' + (1 + Math.floor(Math.random() * 2)), 0.55, 0, 0.94 + Math.random() * 0.12, 0.1);
    if (!played) {
      const f = alt ? 300 : 240;
      this._noise(0.065, 'lowpass', f, 0.5, 0.11, 0, 0, 0.12);
      this._tone('sine', alt ? 86 : 74, 42, 0.05, 0.07, 0, 0.1);
    } else {
      this._tone('sine', alt ? 86 : 74, 42, 0.05, 0.04, 0, 0.1);
    }
  }

  jump() {
    if (!this.ctx) return;
    this._noise(0.07, 'bandpass', 500, 0.5, 0.05);
  }

  land() {
    if (!this.ctx) return;
    this._noise(0.1, 'lowpass', 240, 0.5, 0.16, 0, 0, 0.1);
    this._tone('sine', 90, 40, 0.08, 0.12, 0, 0.08);
  }

  empty() {
    if (!this.ctx) return;
    this._noise(0.028, 'highpass', 3600, 0.6, 0.09);
  }

  explosion() {
    if (!this.ctx) return;
    this._noise(1.1, 'lowpass', 900, 0.4, 0.95, 0, 110, 0.4);
    this._noise(0.35, 'highpass', 1300, 0.5, 0.28, 0, 0, 0.3);
    this._tone('sine', 95, 24, 0.8, 0.8, 0, 0.35);
    this._noise(0.9, 'lowpass', 500, 0.4, 0.18, 0.16, 100, 0.35);
  }

  wave() {
    if (!this.ctx) return;
    this._tone('square', 400, 400, 0.12, 0.03);
    this._tone('square', 300, 300, 0.12, 0.03, 0.16);
    this._noise(0.3, 'bandpass', 900, 0.8, 0.035, 0.1, 0, 0.15);
  }

  heal() {
    if (!this.ctx) return;
    this._tone('sine', 420, 640, 0.14, 0.05);
    this._tone('sine', 640, 840, 0.16, 0.04, 0.12);
  }

  ui() {
    if (!this.ctx) return;
    this._tone('sine', 900, 700, 0.045, 0.035);
  }

  thunder() {
    if (!this.ctx) return;
    this._noise(1.8, 'lowpass', 150, 0.3, 0.12, 0, 60, 0.1);
  }
}
