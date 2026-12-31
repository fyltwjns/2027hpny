(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function rand(lo, hi) {
    return lo + Math.random() * (hi - lo);
  }

  class FireworkAudio {
    constructor(onStateChange) {
      this.ctx = null;
      this.master = null;
      this.compressor = null;
      this.reverb = null;
      this.reverbGain = null;
      this.whiteBuf = null;
      this.brownBuf = null;
      this.pinkBuf = null;

      this.enabled = true;   // Mặc định bật, tự mở khóa khi người dùng chạm lần đầu
      this.userMuted = false;
      this.unlocked = false;
      this.onStateChange = typeof onStateChange === 'function' ? onStateChange : null;

      // Giới hạn polyphony nhẹ để loạt bắn lớn không bị vỡ tiếng hay giật lag
      this._burstTimestamps = [];
      this._crackleTimestamps = [];
      this._hasPanner = false;
      this.baseGain = 0.82;
    }

    isActive() {
      return this.enabled && !this.userMuted && this.unlocked && this.ctx && this.ctx.state === 'running';
    }

    setMusicDuck(isMusicPlaying) {
      this.baseGain = isMusicPlaying ? 0.62 : 0.82;
      if (this.master && !this.userMuted && this.ctx) {
        this.master.gain.setTargetAtTime(this.baseGain, this.ctx.currentTime, 0.25);
      }
    }

    _notify() {
      if (this.onStateChange) {
        this.onStateChange({
          enabled: this.enabled && !this.userMuted,
          unlocked: this.unlocked,
          active: this.isActive()
        });
      }
    }

    _initContext() {
      if (this.ctx) return true;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;

      try {
        const ctx = new AudioCtx();
        this.ctx = ctx;
        this._hasPanner = typeof ctx.createStereoPanner === 'function';

        // Master + Compressor chống rè khi nhiều quả pháo nổ cùng lúc
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-14, ctx.currentTime);
        compressor.knee.setValueAtTime(18, ctx.currentTime);
        compressor.ratio.setValueAtTime(5.5, ctx.currentTime);
        compressor.attack.setValueAtTime(0.004, ctx.currentTime);
        compressor.release.setValueAtTime(0.22, ctx.currentTime);

        const master = ctx.createGain();
        master.gain.setValueAtTime(this.userMuted ? 0 : this.baseGain, ctx.currentTime);

        compressor.connect(master);
        master.connect(ctx.destination);

        this.compressor = compressor;
        this.master = master;

        // Tạo các buffer nhiễu tái sử dụng (white, pink, brown)
        const sr = ctx.sampleRate;
        const len = Math.floor(sr * 2.5);
        this.whiteBuf = ctx.createBuffer(1, len, sr);
        this.brownBuf = ctx.createBuffer(1, len, sr);
        this.pinkBuf = ctx.createBuffer(1, len, sr);

        const wd = this.whiteBuf.getChannelData(0);
        const bd = this.brownBuf.getChannelData(0);
        const pd = this.pinkBuf.getChannelData(0);
        let lastOut = 0;
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;

        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          wd[i] = w;

          // Brown noise (tiếng ầm trầm sâu)
          lastOut = (lastOut + 0.028 * w) / 1.028;
          bd[i] = lastOut * 3.4;

          // Pink noise (Paul Kellet)
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        }

        // Tạo Impulse Response mô phỏng tiếng vọng bầu trời đêm ngoài trời (2.6s)
        const revLen = Math.floor(sr * 2.6);
        const revBuf = ctx.createBuffer(2, revLen, sr);
        for (let ch = 0; ch < 2; ch++) {
          const rd = revBuf.getChannelData(ch);
          let lp = 0;
          for (let i = 0; i < revLen; i++) {
            const t = i / revLen;
            // Suy giảm theo hàm mũ + chút dao động phản xạ từ xa
            const env = Math.pow(1 - t, 2.35) * (0.78 + 0.22 * Math.sin(t * 29 + ch * 1.7));
            const w = (Math.random() * 2 - 1) * env;
            // Càng về cuối càng trầm ấm như tiếng rền ngoài trời
            const alpha = 0.18 * (1 - t * 0.72) + 0.025;
            lp += alpha * (w - lp);
            rd[i] = lp * 2.6;
          }
        }

        const convolver = ctx.createConvolver();
        convolver.buffer = revBuf;

        const revFilter = ctx.createBiquadFilter();
        revFilter.type = 'lowpass';
        revFilter.frequency.setValueAtTime(980, ctx.currentTime);

        const revGain = ctx.createGain();
        revGain.gain.setValueAtTime(0.46, ctx.currentTime);

        convolver.connect(revFilter);
        revFilter.connect(revGain);
        revGain.connect(compressor);

        this.reverb = convolver;
        this.reverbGain = revGain;
        return true;
      } catch (err) {
        console.warn('Web Audio không khả dụng:', err);
        return false;
      }
    }

    unlock() {
      if (this.userMuted) return false;
      if (!this._initContext()) return false;
      const ctx = this.ctx;
      const wasUnlocked = this.unlocked && ctx.state === 'running';
      if (ctx.state === 'suspended') {
        ctx.resume().then(() => {
          this.unlocked = ctx.state === 'running';
          this._notify();
        }).catch(() => {});
      }
      this.unlocked = ctx.state === 'running';
      if (!wasUnlocked) {
        this._notify();
      }
      return !wasUnlocked;
    }

    toggle() {
      if (!this.ctx) {
        this.userMuted = false;
        this.enabled = true;
        this.unlock();
        return true;
      }
      if (!this.unlocked || this.ctx.state === 'suspended') {
        this.userMuted = false;
        this.enabled = true;
        this.ctx.resume().then(() => {
          this.unlocked = this.ctx.state === 'running';
          this._notify();
        }).catch(() => {});
        this.master.gain.setTargetAtTime(this.baseGain, this.ctx.currentTime, 0.03);
        this._notify();
        return true;
      }

      this.userMuted = !this.userMuted;
      const targetGain = this.userMuted ? 0.0 : this.baseGain;
      this.master.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.035);
      this._notify();
      return !this.userMuted;
    }

    _makePan(normX) {
      const ctx = this.ctx;
      if (this._hasPanner) {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(clamp((normX - 0.5) * 1.45, -0.82, 0.82), ctx.currentTime);
        return panner;
      }
      const g = ctx.createGain();
      return g;
    }

    _route(node, panner, revSendLevel, when) {
      node.connect(panner);
      panner.connect(this.compressor);
      if (revSendLevel > 0 && this.reverb) {
        const send = this.ctx.createGain();
        send.gain.setValueAtTime(revSendLevel, when);
        panner.connect(send);
        send.connect(this.reverb);
      }
    }

    _noise(buf, offset) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      return src;
    }

    // 1. Tiếng phóng quả pháo (mortar thump + whoosh / tiếng rít nghệ thuật)
    playLaunch(normX, style) {
      if (!this.isActive()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime + 0.005;
      const panner = this._makePan(normX);
      const isHeavy = style === 'heavy';
      const isWhistle = style === 'whistle';

      // Cú đẩy "bụp" từ nòng pháo
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isHeavy ? 128 : 158, now);
      osc.frequency.exponentialRampToValueAtTime(isHeavy ? 34 : 46, now + 0.13);

      const thumpGain = ctx.createGain();
      thumpGain.gain.setValueAtTime(0.0001, now);
      thumpGain.gain.linearRampToValueAtTime(isHeavy ? 0.24 : 0.16, now + 0.008);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

      osc.connect(thumpGain);
      this._route(thumpGain, panner, 0.12, now);
      osc.start(now);
      osc.stop(now + 0.17);

      // Tiếng gió rít khi bay lên
      const dur = isWhistle ? rand(0.55, 0.82) : rand(0.36, 0.58);
      const nSrc = this._noise(this.pinkBuf);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(isHeavy ? 1.4 : 2.6, now);
      bp.frequency.setValueAtTime(isHeavy ? 340 : 720, now);
      bp.frequency.exponentialRampToValueAtTime(isHeavy ? 1050 : 2300, now + dur);

      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.0001, now);
      wGain.gain.linearRampToValueAtTime(isHeavy ? 0.075 : 0.052, now + 0.06);
      wGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      nSrc.connect(bp);
      bp.connect(wGain);
      this._route(wGain, panner, 0.10, now);
      nSrc.start(now, Math.random() * 1.5, dur + 0.02);

      // Tiếng huýt sáo đặc trưng của pháo hoa trình diễn (~25% số quả)
      if (isWhistle) {
        const wOsc = ctx.createOscillator();
        wOsc.type = 'sine';
        const f0 = rand(1150, 1550);
        const f1 = f0 * rand(1.65, 2.05);
        wOsc.frequency.setValueAtTime(f0, now + 0.03);
        wOsc.frequency.exponentialRampToValueAtTime(f1, now + dur * 0.72);
        wOsc.frequency.exponentialRampToValueAtTime(f1 * 0.88, now + dur);

        // Rung nhẹ (vibrato) cho giống pháo huýt thật
        const lfo = ctx.createOscillator();
        lfo.frequency.setValueAtTime(rand(14, 21), now);
        const lfoGain = ctx.createGain();
        lfoGain.gain.setValueAtTime(rand(32, 58), now);
        lfo.connect(lfoGain);
        lfoGain.connect(wOsc.frequency);

        const sGain = ctx.createGain();
        sGain.gain.setValueAtTime(0.0001, now + 0.03);
        sGain.gain.linearRampToValueAtTime(0.026, now + 0.14);
        sGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        wOsc.connect(sGain);
        this._route(sGain, panner, 0.22, now);
        lfo.start(now + 0.03);
        lfo.stop(now + dur + 0.02);
        wOsc.start(now + 0.03);
        wOsc.stop(now + dur + 0.02);
      }
    }

    // 2. Tiếng nổ chính (crack đanh + boom trầm + sub-bass + tiếng vang bầu trời)
    playBurst(normX, size, kind) {
      if (!this.isActive()) return;
      const nowMs = performance.now();
      this._burstTimestamps = this._burstTimestamps.filter((t) => nowMs - t < 1000);
      if (this._burstTimestamps.length >= 11) return;
      this._burstTimestamps.push(nowMs);

      const ctx = this.ctx;
      const s = clamp(size || 1.0, 0.65, 1.45);
      // Độ trễ khoảng cách rất nhỏ để các quả nổ đồng loạt nghe tự nhiên, rộng không gian
      const t0 = ctx.currentTime + rand(0.015, 0.055);
      const panner = this._makePan(normX);
      const isSoft = kind === 'willow' || kind === 'kamuro';
      const isBig = kind === 'big' || kind === 'kamuro' || s > 1.15;

      // (a) Tiếng nổ đanh ban đầu (sharp crack)
      const crackDur = rand(0.055, 0.095) * s;
      const crackSrc = this._noise(this.whiteBuf);
      const crackBp = ctx.createBiquadFilter();
      crackBp.type = 'bandpass';
      crackBp.frequency.setValueAtTime(rand(1500, 2900), t0);
      crackBp.Q.setValueAtTime(0.75, t0);

      const crackGain = ctx.createGain();
      crackGain.gain.setValueAtTime(0.0001, t0);
      crackGain.gain.linearRampToValueAtTime((isSoft ? 0.18 : 0.34) * s, t0 + 0.003);
      crackGain.gain.exponentialRampToValueAtTime(0.0001, t0 + crackDur);

      crackSrc.connect(crackBp);
      crackBp.connect(crackGain);
      this._route(crackGain, panner, 0.28, t0);
      crackSrc.start(t0, Math.random() * 2.0, crackDur + 0.02);

      // (b) Tiếng "ĐÙNG" trầm rền (filtered noise sweep)
      const boomDur = (isBig ? rand(1.15, 1.55) : rand(0.75, 1.1)) * s;
      const boomSrc = this._noise(this.whiteBuf);
      const boomLp = ctx.createBiquadFilter();
      boomLp.type = 'lowpass';
      boomLp.Q.setValueAtTime(0.95, t0);
      boomLp.frequency.setValueAtTime(clamp(540 * s * rand(0.85, 1.15), 260, 820), t0);
      boomLp.frequency.exponentialRampToValueAtTime(58, t0 + boomDur * 0.85);

      const boomGain = ctx.createGain();
      boomGain.gain.setValueAtTime(0.0001, t0);
      boomGain.gain.linearRampToValueAtTime((isBig ? 0.54 : 0.38) * s, t0 + 0.012);
      boomGain.gain.exponentialRampToValueAtTime(0.0001, t0 + boomDur);

      boomSrc.connect(boomLp);
      boomLp.connect(boomGain);
      this._route(boomGain, panner, isBig ? 0.82 : 0.58, t0);
      boomSrc.start(t0, Math.random() * 1.2, boomDur + 0.04);

      // (c) Lớp sub-bass đập nhẹ (tạo lực ấm sâu như pháo hoa thật)
      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      const subStart = isBig ? rand(72, 90) : rand(88, 112);
      subOsc.frequency.setValueAtTime(subStart, t0);
      subOsc.frequency.exponentialRampToValueAtTime(24, t0 + 0.30 * s);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.0001, t0);
      subGain.gain.linearRampToValueAtTime((isBig ? 0.34 : 0.24) * s, t0 + 0.009);
      subGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34 * s);

      subOsc.connect(subGain);
      this._route(subGain, panner, 0.32, t0);
      subOsc.start(t0);
      subOsc.stop(t0 + 0.38 * s);

      // (d) Tiếng rì rào mảnh khi tia vàng liễu rủ / hoàng kim rơi xuống
      if (isSoft || kind === 'palm') {
        const sizzleDur = rand(1.25, 2.0);
        const sSrc = this._noise(this.whiteBuf);
        const sHp = ctx.createBiquadFilter();
        sHp.type = 'bandpass';
        sHp.frequency.setValueAtTime(3400, t0 + 0.08);
        sHp.frequency.exponentialRampToValueAtTime(1600, t0 + sizzleDur);
        sHp.Q.setValueAtTime(0.55, t0);

        const sGain = ctx.createGain();
        sGain.gain.setValueAtTime(0.0001, t0 + 0.06);
        sGain.gain.linearRampToValueAtTime(0.065 * s, t0 + 0.22);
        sGain.gain.exponentialRampToValueAtTime(0.0001, t0 + sizzleDur);

        sSrc.connect(sHp);
        sHp.connect(sGain);
        this._route(sGain, panner, 0.25, t0);
        sSrc.start(t0 + 0.05, Math.random() * 0.6, sizzleDur + 0.05);
      }

      // (e) Tiếng nổ tí tách râm ran (dragon eggs / time-rain)
      if (kind === 'crackle' || kind === 'big') {
        const delay = rand(0.32, 0.58);
        const count = kind === 'crackle' ? Math.round(rand(22, 34)) : Math.round(rand(12, 18));
        this.playCrackle(normX, count, delay, 0.85);
      }
    }

    // 3. Tiếng nổ phân nhánh (Crossette)
    playSubPop(normX, scale) {
      if (!this.isActive()) return;
      const nowMs = performance.now();
      this._burstTimestamps = this._burstTimestamps.filter((t) => nowMs - t < 1000);
      if (this._burstTimestamps.length >= 16) return;
      this._burstTimestamps.push(nowMs);

      const ctx = this.ctx;
      const t0 = ctx.currentTime + rand(0.0, 0.04);
      const s = clamp(scale || 0.45, 0.2, 0.7);
      const panner = this._makePan(normX + rand(-0.08, 0.08));

      const src = this._noise(this.whiteBuf);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(rand(1800, 3600), t0);
      bp.Q.setValueAtTime(0.9, t0);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.22 * s, t0 + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.085);

      src.connect(bp);
      bp.connect(g);
      this._route(g, panner, 0.25, t0);
      src.start(t0, Math.random() * 2.0, 0.1);
    }

    // 4. Chuỗi tiếng nổ tí tách (crackle)
    playCrackle(normX, count, startDelay, spreadDur) {
      if (!this.isActive()) return;
      const nowMs = performance.now();
      this._crackleTimestamps = this._crackleTimestamps.filter((t) => nowMs - t < 1000);
      const allowed = Math.max(0, 48 - this._crackleTimestamps.length);
      const n = Math.min(allowed, count || 18);
      if (n <= 0) return;

      const ctx = this.ctx;
      const baseT = ctx.currentTime + (startDelay || 0.05);
      const span = spreadDur || 0.75;

      for (let i = 0; i < n; i++) {
        this._crackleTimestamps.push(nowMs);
        const dt = Math.pow(Math.random(), 0.85) * span;
        const t = baseT + dt;
        const dur = rand(0.010, 0.024);
        const panner = this._makePan(normX + rand(-0.18, 0.18));

        const src = this._noise(this.whiteBuf);
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(rand(2600, 7600), t);
        hp.Q.setValueAtTime(rand(1.1, 2.4), t);

        const g = ctx.createGain();
        const peak = rand(0.035, 0.095);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.0015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        src.connect(hp);
        hp.connect(g);
        this._route(g, panner, 0.18, t);
        src.start(t, Math.random() * 2.2, dur + 0.008);
      }
    }
  }

  NS.Audio = { FireworkAudio };
})();
