(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});

  // Mốc thời gian chuẩn giờ Hà Nội, Việt Nam (Asia/Ho_Chi_Minh, UTC+7)
  // Khóa tới 23:59:00 ngày 31/12/2026 (+07:00) -> bắt đầu đếm ngược 1 phút -> mở lúc 00:00:00 ngày 01/01/2027 (+07:00)
  const VN_OFFSET_MS = 7 * 3600 * 1000;
  const COUNTDOWN_START_UTC = Date.UTC(2026, 11, 31, 16, 59, 0);
  const UNLOCK_UTC = Date.UTC(2026, 11, 31, 17, 0, 0);
  const COUNTDOWN_MS = UNLOCK_UTC - COUNTDOWN_START_UTC; // 60000 ms
  const RING_CIRCUMFERENCE = 2 * Math.PI * 90;

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatHanoiClock(utcMs) {
    const vn = new Date(utcMs + VN_OFFSET_MS);
    const hh = pad2(vn.getUTCHours());
    const mm = pad2(vn.getUTCMinutes());
    const ss = pad2(vn.getUTCSeconds());
    const dd = pad2(vn.getUTCDate());
    const mo = pad2(vn.getUTCMonth() + 1);
    const yy = vn.getUTCFullYear();
    return hh + ':' + mm + ':' + ss + ' · ' + dd + '/' + mo + '/' + yy + ' (GMT+7)';
  }

  function fetchWithTimeout(url, opts, timeoutMs) {
    const hasAbort = typeof AbortController !== 'undefined';
    const ctrl = hasAbort ? new AbortController() : null;
    const timer = hasAbort ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    const reqOpts = Object.assign({}, opts || {}, ctrl ? { signal: ctrl.signal } : {});
    return fetch(url, reqOpts).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  function raceFirstSuccess(promises) {
    return new Promise((resolve, reject) => {
      let pending = promises.length;
      if (pending === 0) {
        reject(new Error('No time sources'));
        return;
      }
      let settled = false;
      promises.forEach((p) => {
        Promise.resolve(p).then(
          (val) => {
            if (!settled) {
              settled = true;
              resolve(val);
            }
          },
          () => {
            pending--;
            if (pending === 0 && !settled) {
              reject(new Error('All time sources failed'));
            }
          }
        );
      });
    });
  }

  // Lấy giờ UTC thực tế từ nhiều nguồn công khai (CORS-friendly) + header Date của host
  function fetchRealUtcMs() {
    const tasks = [];
    const minValid = Date.UTC(2025, 0, 1);

    // 1. timeapi.io (Asia/Ho_Chi_Minh)
    tasks.push(
      (function () {
        const t0 = performance.now();
        return fetchWithTimeout(
          'https://timeapi.io/api/time/current/zone?timeZone=Asia/Ho_Chi_Minh',
          { cache: 'no-store' },
          2400
        )
          .then((r) => {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
          })
          .then((d) => {
            const dt = d && d.dateTime;
            if (typeof dt !== 'string') throw new Error('Invalid timeapi payload');
            const trimmed = dt.replace(/(\.\d{3})\d+/, '$1');
            const parsed = Date.parse(trimmed + '+07:00');
            if (!isFinite(parsed) || parsed < minValid) throw new Error('Invalid timeapi date');
            const rtt = performance.now() - t0;
            return { utcMs: parsed + rtt * 0.5, source: 'Hanoi · Online' };
          });
      })()
    );

    // 2. worldtimeapi.org (Asia/Ho_Chi_Minh)
    tasks.push(
      (function () {
        const t0 = performance.now();
        return fetchWithTimeout(
          'https://worldtimeapi.org/api/timezone/Asia/Ho_Chi_Minh',
          { cache: 'no-store' },
          2400
        )
          .then((r) => {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
          })
          .then((d) => {
            let parsed = NaN;
            if (d && typeof d.utc_datetime === 'string') {
              parsed = Date.parse(d.utc_datetime);
            } else if (d && typeof d.unixtime === 'number') {
              parsed = d.unixtime * 1000;
            }
            if (!isFinite(parsed) || parsed < minValid) throw new Error('Invalid worldtimeapi date');
            const rtt = performance.now() - t0;
            return { utcMs: parsed + rtt * 0.5, source: 'Hanoi · Online' };
          });
      })()
    );

    // 3. HTTP Date header từ chính server đang host (nếu chạy qua http/https)
    if (window.location && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
      tasks.push(
        (function () {
          const t0 = performance.now();
          const url = window.location.href.split('#')[0];
          const sep = url.indexOf('?') >= 0 ? '&' : '?';
          return fetchWithTimeout(url + sep + '_ts=' + Date.now(), { method: 'HEAD', cache: 'no-store' }, 2000)
            .then((r) => {
              const dateHdr = r.headers && r.headers.get('date');
              if (!dateHdr) throw new Error('No Date header');
              const parsed = Date.parse(dateHdr);
              if (!isFinite(parsed) || parsed < minValid) throw new Error('Invalid Date header');
              const rtt = performance.now() - t0;
              return { utcMs: parsed + rtt * 0.5 + 500, source: 'Hanoi · Server' };
            });
        })()
      );
    }

    return raceFirstSuccess(tasks);
  }

  class HanoiTimeLock {
    constructor(overlayEl, opts) {
      this.el = overlayEl;
      this.opts = opts || {};
      this.onUnlock = typeof this.opts.onUnlock === 'function' ? this.opts.onUnlock : null;

      this.elClock = document.getElementById('timelock-clock');
      this.elSync = document.getElementById('timelock-sync');
      this.elHours = document.getElementById('tl-hours');
      this.elMins = document.getElementById('tl-mins');
      this.elSecs = document.getElementById('tl-secs');
      this.elBigSec = document.getElementById('tl-big-sec');
      this.elRing = document.getElementById('tl-ring-progress');
      this.elTicks = document.getElementById('tl-ring-ticks');
      this.bgCanvas = document.getElementById('timelock-canvas');
      this.bgCtx = this.bgCanvas ? this.bgCanvas.getContext('2d', { alpha: true }) : null;
      this.bgW = 0;
      this.bgH = 0;
      this.bgDpr = 1;
      this.bgParticles = [];

      if (this.elRing) {
        this.elRing.style.strokeDasharray = RING_CIRCUMFERENCE.toFixed(2);
        this.elRing.style.strokeDashoffset = '0';
      }
      this._buildRingTicks();
      this._resizeCanvas();

      this.synced = false;
      this.syncLabel = 'Syncing Hanoi time…';
      this.anchorUtcMs = Date.now();
      this.anchorPerf = performance.now();
      this.lastDateCheck = Date.now();
      this.lastPerfCheck = performance.now();
      this.precisionSynced = false;
      this.syncingNow = false;

      this.state = 'syncing'; // 'syncing' | 'locked' | 'countdown' | 'unlocked'
      this.unlocked = false;
      this.lastCountdownSec = -1;
      this.tickCtx = null;
      this.rafId = null;
      this.syncInterval = null;

      this._bindEvents();
      this._start();
    }

    _bindEvents() {
      const primeTickAudio = () => {
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          if (!this.tickCtx) this.tickCtx = new AC();
          if (this.tickCtx.state === 'suspended') this.tickCtx.resume().catch(() => {});
        } catch (_) {}
      };
      if (this.el) {
        this.el.addEventListener('pointerdown', primeTickAudio, { passive: true });
      }
      window.addEventListener('keydown', primeTickAudio, { passive: true });

      document.addEventListener('visibilitychange', () => {
        if (!this.unlocked && document.visibilityState === 'visible') {
          this._syncOnline();
        }
      });

      this._onResize = () => {
        if (!this.unlocked) this._resizeCanvas();
      };
      window.addEventListener('resize', this._onResize);
    }

    _buildRingTicks() {
      if (!this.elTicks || this.elTicks.childNodes.length > 0) return;
      const svgNS = 'http://www.w3.org/2000/svg';
      for (let i = 0; i < 60; i++) {
        const ang = (i / 60) * Math.PI * 2;
        const isMajor = i % 5 === 0;
        const rOut = 100.5;
        const rIn = isMajor ? 94.5 : 97.2;
        const line = document.createElementNS(svgNS, 'line');
        line.setAttribute('x1', (110 + Math.cos(ang) * rIn).toFixed(2));
        line.setAttribute('y1', (110 + Math.sin(ang) * rIn).toFixed(2));
        line.setAttribute('x2', (110 + Math.cos(ang) * rOut).toFixed(2));
        line.setAttribute('y2', (110 + Math.sin(ang) * rOut).toFixed(2));
        line.setAttribute('class', isMajor ? 'tl-tick-major' : 'tl-tick-minor');
        this.elTicks.appendChild(line);
      }
    }

    _resizeCanvas() {
      if (!this.bgCanvas || !this.el) return;
      const rect = this.el.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || window.innerWidth));
      const h = Math.max(420, Math.round(rect.height || window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (Math.abs(w - this.bgW) < 2 && Math.abs(h - this.bgH) < 2 && dpr === this.bgDpr) return;
      this.bgW = w;
      this.bgH = h;
      this.bgDpr = dpr;
      this.bgCanvas.width = Math.max(1, Math.floor(w * dpr));
      this.bgCanvas.height = Math.max(1, Math.floor(h * dpr));

      const count = w < 640 ? 64 : 118;
      const palette = [
        [255, 240, 214],
        [252, 214, 222],
        [242, 198, 138],
        [232, 166, 180]
      ];
      this.bgParticles = [];
      for (let i = 0; i < count; i++) {
        const c = palette[i % palette.length];
        this.bgParticles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          speed: 5 + Math.random() * 14,
          amp: 6 + Math.random() * 16,
          ph: Math.random() * Math.PI * 2,
          twPh: Math.random() * Math.PI * 2,
          twSpd: 1.0 + Math.random() * 1.9,
          sz: 1.4 + Math.random() * 2.2,
          alpha: 0.16 + Math.random() * 0.42,
          r: c[0],
          g: c[1],
          b: c[2]
        });
      }
    }

    _drawBg(nowPerf) {
      const ctx = this.bgCtx;
      if (!ctx || !this.bgCanvas || this.bgParticles.length === 0) return;
      const t = nowPerf * 0.001;
      const w = this.bgW;
      const h = this.bgH;
      const span = h + 40;
      ctx.setTransform(this.bgDpr, 0, 0, this.bgDpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      for (let i = 0; i < this.bgParticles.length; i++) {
        const p = this.bgParticles[i];
        const y = ((((p.y - t * p.speed) % span) + span) % span) - 20;
        const x = p.x + Math.sin(t * 0.52 + p.ph) * p.amp;
        const tw = 0.30 + 0.70 * Math.pow(0.5 + 0.5 * Math.sin(t * p.twSpd + p.twPh), 2);
        const edge = Math.min(1, Math.max(0, Math.min((y + 20) / 70, (h + 20 - y) / 70)));
        const a = p.alpha * tw * edge;
        if (a < 0.02) continue;
        ctx.fillStyle = 'rgba(' + p.r + ',' + p.g + ',' + p.b + ',' + a.toFixed(3) + ')';
        const half = p.sz * 0.5;
        ctx.fillRect(x - half, y - half, p.sz, p.sz);
      }
    }

    _playTick(isFinalTen, isZero) {
      const ctx = this.tickCtx;
      if (!ctx || ctx.state !== 'running') return;
      try {
        const now = ctx.currentTime + 0.005;
        if (isZero) {
          // Hợp âm mở khóa dịu sáng khi chạm 00:00:00
          [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.045);
            gain.gain.setValueAtTime(0.0001, now + idx * 0.045);
            gain.gain.linearRampToValueAtTime(0.055, now + idx * 0.045 + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.045 + 0.85);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + idx * 0.045);
            osc.stop(now + idx * 0.045 + 0.9);
          });
          return;
        }
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = isFinalTen ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(isFinalTen ? 980 : 660, now);
        osc.frequency.exponentialRampToValueAtTime(isFinalTen ? 720 : 520, now + 0.055);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(isFinalTen ? 0.065 : 0.028, now + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + (isFinalTen ? 0.14 : 0.075));
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);
      } catch (_) {}
    }

    nowUtcMs() {
      const pNow = performance.now();
      const dNow = Date.now();
      // Phát hiện máy vừa ngủ/ngủ đông khiến performance.now() lệch nhịp -> tái đồng bộ ngay
      if (Math.abs((dNow - this.lastDateCheck) - (pNow - this.lastPerfCheck)) > 3000) {
        if (!this.synced) {
          this.anchorUtcMs = dNow;
          this.anchorPerf = pNow;
        } else {
          this._syncOnline();
        }
      }
      this.lastDateCheck = dNow;
      this.lastPerfCheck = pNow;
      return this.anchorUtcMs + (pNow - this.anchorPerf);
    }

    _syncOnline() {
      if (this.syncingNow || this.unlocked) return Promise.resolve();
      this.syncingNow = true;
      return fetchRealUtcMs()
        .then((res) => {
          this.anchorUtcMs = res.utcMs;
          this.anchorPerf = performance.now();
          this.synced = true;
          this.syncLabel = res.source;
          if (this.elSync) {
            this.elSync.textContent = this.syncLabel;
            this.elSync.classList.add('is-synced');
          }
        })
        .catch(() => {
          if (!this.synced) {
            this.anchorUtcMs = Date.now();
            this.anchorPerf = performance.now();
            this.syncLabel = 'Hanoi · GMT+7';
            if (this.elSync) {
              this.elSync.textContent = this.syncLabel;
              this.elSync.classList.remove('is-synced');
            }
          }
        })
        .finally(() => {
          this.syncingNow = false;
        });
    }

    _start() {
      // Đồng bộ giờ Hà Nội thực tế trước khi quyết định mở khóa (tránh nháy màn hình nếu đồng hồ máy chạy sai)
      this._syncOnline().then(() => {
        if (this.unlocked) return;
        const now = this.nowUtcMs();
        if (now >= UNLOCK_UTC) {
          this._finishUnlock(false);
          return;
        }
        this._tick();
        this.syncInterval = setInterval(() => {
          if (!this.unlocked) this._syncOnline();
        }, 60000);
      });
    }

    _setVisualState(next) {
      if (this.state === next) return;
      this.state = next;
      if (!this.el) return;
      this.el.classList.toggle('is-syncing', next === 'syncing');
      this.el.classList.toggle('is-locked', next === 'locked');
      this.el.classList.toggle('is-countdown', next === 'countdown');
    }

    _finishUnlock(wasLiveCountdown) {
      if (this.unlocked) return;
      this.unlocked = true;
      this.state = 'unlocked';
      if (this.rafId) cancelAnimationFrame(this.rafId);
      if (this.syncInterval) clearInterval(this.syncInterval);
      if (this._onResize) window.removeEventListener('resize', this._onResize);

      if (wasLiveCountdown) {
        this._playTick(true, true);
        if (this.elBigSec) this.elBigSec.textContent = '00';
        if (this.elRing) this.elRing.style.strokeDashoffset = RING_CIRCUMFERENCE.toFixed(2);
        if (this.el) this.el.classList.add('is-opening');
        setTimeout(() => {
          document.body.classList.remove('is-time-locked');
          if (this.el) this.el.classList.add('is-hidden');
          if (this.onUnlock) this.onUnlock(true);
        }, 380);
      } else {
        document.body.classList.remove('is-time-locked');
        if (this.el) this.el.classList.add('is-hidden');
        if (this.onUnlock) this.onUnlock(false);
      }
    }

    _tick() {
      if (this.unlocked) return;
      this._drawBg(performance.now());
      const now = this.nowUtcMs();

      if (this.elClock) {
        this.elClock.textContent = formatHanoiClock(now);
      }

      if (now >= UNLOCK_UTC) {
        this._finishUnlock(true);
        return;
      }

      // Tái đồng bộ chính xác 25 giây trước mốc 23:59:00
      if (!this.precisionSynced && COUNTDOWN_START_UTC - now <= 25000 && now < COUNTDOWN_START_UTC) {
        this.precisionSynced = true;
        this._syncOnline();
      }

      if (now < COUNTDOWN_START_UTC) {
        this._setVisualState('locked');
        const remainSec = Math.max(0, Math.ceil((COUNTDOWN_START_UTC - now) / 1000));
        const hrs = Math.floor(remainSec / 3600);
        const mins = Math.floor((remainSec % 3600) / 60);
        const secs = remainSec % 60;
        if (this.elHours) this.elHours.textContent = pad2(hrs);
        if (this.elMins) this.elMins.textContent = pad2(mins);
        if (this.elSecs) this.elSecs.textContent = pad2(secs);
      } else {
        this._setVisualState('countdown');
        const remainMs = Math.max(0, UNLOCK_UTC - now);
        const secInt = Math.min(60, Math.max(1, Math.ceil(remainMs / 1000)));
        const frac = remainMs / COUNTDOWN_MS;

        if (this.elRing) {
          const offset = RING_CIRCUMFERENCE * (1 - frac);
          this.elRing.style.strokeDashoffset = offset.toFixed(2);
        }

        if (secInt !== this.lastCountdownSec) {
          this.lastCountdownSec = secInt;
          const isFinalTen = secInt <= 10;
          if (this.el) this.el.classList.toggle('is-final-ten', isFinalTen);
          if (this.elBigSec) {
            this.elBigSec.textContent = pad2(secInt);
            this.elBigSec.classList.remove('is-pop');
            void this.elBigSec.offsetWidth;
            this.elBigSec.classList.add('is-pop');
          }
          this._playTick(isFinalTen, false);
        }
      }

      this.rafId = requestAnimationFrame(() => this._tick());
    }
  }

  NS.TimeLock = {
    HanoiTimeLock,
    COUNTDOWN_START_UTC,
    UNLOCK_UTC
  };
})();
