(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});
  const M = NS.Math;

  const SPARK_COLORS = [
    [255, 244, 232],
    [255, 214, 222],
    [248, 174, 190],
    [242, 206, 146],
    [224, 190, 152]
  ];

  class PixelIntro {
    constructor(overlayEl, canvasEl, btnEl) {
      this.overlay = overlayEl;
      this.canvas = canvasEl;
      this.btnEl = btnEl;
      this.ctx = canvasEl ? canvasEl.getContext('2d', { alpha: true }) : null;

      this.reducedMotion =
        window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.time = 0;
      this.exiting = false;
      this.exitProgress = 0;
      this.active = true;
      this.w = 0;
      this.h = 0;
      this.dpr = 1;
      this.onExitComplete = null;
      this.buttonLabel = 'Open bouquet';
      this.particles = [];

      const labelEl = document.getElementById('btn-enter-label');
      if (labelEl && labelEl.textContent.trim()) {
        this.buttonLabel = labelEl.textContent.trim();
      }

      this.resize();
      this._triggerEnterAnim();
    }

    _triggerEnterAnim() {
      if (!this.overlay) return;
      this.overlay.classList.remove('is-exiting');
      this.overlay.classList.remove('is-hidden');
      this.overlay.classList.remove('is-entered');
      void this.overlay.offsetWidth;
      requestAnimationFrame(() => {
        if (this.overlay && !this.exiting) {
          this.overlay.classList.add('is-entered');
        }
      });
    }

    _initParticles() {
      const rng = M.createRng(20270101);
      const count = this.w < 640 ? 90 : 170;
      this.particles = [];
      for (let i = 0; i < count; i++) {
        const c = SPARK_COLORS[(rng.random() * SPARK_COLORS.length) | 0];
        this.particles.push({
          x: rng.uniform(0, this.w),
          y: rng.uniform(0, this.h),
          speed: rng.uniform(8, 24),
          driftAmp: rng.uniform(6, 20),
          driftPh: rng.uniform(0, M.TAU),
          twPh: rng.uniform(0, M.TAU),
          twSpd: rng.uniform(1.4, 2.8),
          size: rng.uniform(1.6, 3.2),
          alpha: rng.uniform(0.24, 0.68),
          r: c[0],
          g: c[1],
          b: c[2]
        });
      }
    }

    setButtonLabel(label) {
      if (this.buttonLabel === label) return;
      this.buttonLabel = label;
      const labelEl = document.getElementById('btn-enter-label');
      if (labelEl) labelEl.textContent = label;
      if (this.btnEl) this.btnEl.setAttribute('aria-label', label);
    }

    resize() {
      if (!this.overlay) return;
      const rect = this.overlay.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || window.innerWidth));
      const h = Math.max(420, Math.round(rect.height || window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (Math.abs(w - this.w) >= 2 || Math.abs(h - this.h) >= 2 || dpr !== this.dpr) {
        this.w = w;
        this.h = h;
        this.dpr = dpr;
        if (this.canvas) {
          this.canvas.width = Math.max(1, Math.floor(w * dpr));
          this.canvas.height = Math.max(1, Math.floor(h * dpr));
        }
        this._initParticles();
      }
    }

    startExit(onComplete) {
      if (this.exiting) return;
      this.exiting = true;
      this.exitProgress = 0;
      this.onExitComplete = onComplete || null;
      if (this.overlay) {
        this.overlay.classList.remove('is-entered');
        this.overlay.classList.add('is-exiting');
      }
    }

    replay() {
      this.exiting = false;
      this.exitProgress = 0;
      this.time = 0;
      this.active = true;
      this.resize();
      this._triggerEnterAnim();
    }

    updateAndRender(dt) {
      if (!this.active) return;
      this.time += dt;

      if (this.exiting) {
        const exitDur = this.reducedMotion ? 0.28 : 0.72;
        this.exitProgress = Math.min(1, this.exitProgress + dt / exitDur);
        if (this.exitProgress >= 1) {
          this.active = false;
          this.exiting = false;
          if (this.overlay) {
            this.overlay.classList.add('is-hidden');
            this.overlay.classList.remove('is-exiting');
          }
          if (this.ctx) {
            this.ctx.setTransform(1, 0, 0, 1, 0, 0);
            this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
          }
          if (this.onExitComplete) {
            const cb = this.onExitComplete;
            this.onExitComplete = null;
            cb();
          }
          return;
        }
      }

      if (!this.ctx || !this.canvas) return;
      const ctx = this.ctx;
      const w = this.w;
      const h = this.h;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const fadeIn = this.reducedMotion ? 1 : M.smoothstep(0, 0.9, this.time);
      const fadeOut = 1 - this.exitProgress;
      const globalA = fadeIn * fadeOut;
      if (globalA <= 0.01) return;

      const t = this.time;
      const spanY = h + 40;
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const y = ((((p.y - t * p.speed) % spanY) + spanY) % spanY) - 20;
        const x = p.x + Math.sin(t * 0.6 + p.driftPh) * p.driftAmp;
        const tw = 0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(t * p.twSpd + p.twPh), 2);
        const edgeY = M.smoothstep(-20, 60, y) * M.smoothstep(h + 20, h - 60, y);
        const a = p.alpha * tw * edgeY * globalA;
        if (a < 0.02) continue;

        ctx.fillStyle = 'rgba(' + p.r + ',' + p.g + ',' + p.b + ',' + a.toFixed(3) + ')';
        const half = p.size * 0.5;
        ctx.fillRect(x - half, y - half, p.size, p.size);
      }
    }
  }

  NS.IntroPixel = { PixelIntro };
})();
