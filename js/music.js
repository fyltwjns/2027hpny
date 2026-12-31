(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});

  class BackgroundMusic {
    constructor(audioEl, fileInputEl, onStateChange, onToast) {
      this.el = audioEl;
      this.fileInput = fileInputEl;
      this.onStateChange = typeof onStateChange === 'function' ? onStateChange : null;
      this.onToast = typeof onToast === 'function' ? onToast : null;

      this.hasTrack = false;
      this.defaultMissing = false;
      this.playing = false;
      this.userPaused = false;
      this.trackTitle = 'Happy New Year — ABBA';
      this.targetVolume = 0.56;
      this.fadeRaf = null;
      this.objectUrl = null;

      if (this.el) {
        this.el.loop = true;
        this.el.volume = 0;
        this.el.preload = 'auto';

        this.el.addEventListener('canplay', () => {
          this.hasTrack = true;
          this.defaultMissing = false;
          this._notify();
        });

        this.el.addEventListener('loadedmetadata', () => {
          this.hasTrack = true;
          this.defaultMissing = false;
          this._notify();
        });

        this.el.addEventListener('error', () => {
          // Không báo lỗi ầm ĩ nếu người dùng chưa chép file audio/happy-new-year.mp3 vào thư mục
          if (!this.objectUrl) {
            this.hasTrack = false;
            this.defaultMissing = true;
            this.playing = false;
            this._notify();
          }
        });

        this.el.addEventListener('play', () => {
          this.playing = true;
          this._notify();
        });

        this.el.addEventListener('pause', () => {
          this.playing = false;
          this._notify();
        });

        // Tự nạp file mặc định nếu người dùng đã đặt trong audio/happy-new-year.mp3
        this.el.src = 'audio/happy-new-year.mp3';
        this.el.load();
      }

      if (this.fileInput) {
        this.fileInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          this.loadLocalFile(file);
          this.fileInput.value = '';
        });
      }

      this._notify();
    }

    _notify() {
      if (this.onStateChange) {
        this.onStateChange({
          hasTrack: this.hasTrack,
          playing: this.playing,
          missing: this.defaultMissing && !this.hasTrack,
          title: this.trackTitle
        });
      }
    }

    _fadeTo(target, durationMs, onDone) {
      if (!this.el) return;
      if (this.fadeRaf) cancelAnimationFrame(this.fadeRaf);
      const startVol = this.el.volume;
      const startTs = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - startTs) / Math.max(1, durationMs));
        this.el.volume = Math.max(0, Math.min(1, startVol + (target - startVol) * t));
        if (t < 1) {
          this.fadeRaf = requestAnimationFrame(step);
        } else {
          this.fadeRaf = null;
          if (onDone) onDone();
        }
      };
      this.fadeRaf = requestAnimationFrame(step);
    }

    tryAutoPlay() {
      if (!this.el || this.userPaused || this.playing || this.defaultMissing) return;
      this.el.volume = 0;
      const p = this.el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          this.hasTrack = true;
          this.playing = true;
          this._fadeTo(this.targetVolume, 1800);
          this._notify();
        }).catch(() => {
          // Chặn autoplay hoặc file chưa có -> bỏ qua êm ái
        });
      }
    }

    loadLocalFile(file) {
      if (!this.el) return;
      if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = URL.createObjectURL(file);
      this.trackTitle = file.name.replace(/\.[^/.]+$/, '');
      this.hasTrack = true;
      this.defaultMissing = false;
      this.userPaused = false;
      this.el.src = this.objectUrl;
      this.el.volume = 0;
      this.el.play().then(() => {
        this.playing = true;
        this._fadeTo(this.targetVolume, 1400);
        this._notify();
        if (this.onToast) this.onToast('♪ Đang phát: ' + this.trackTitle, 2600);
      }).catch((err) => {
        console.warn('Không phát được file nhạc:', err);
        if (this.onToast) this.onToast('Không phát được file nhạc này', 2400);
      });
    }

    openPicker() {
      if (this.fileInput) {
        if (this.onToast) this.onToast('Chọn file MP3 (vd: happy-new-year.mp3)', 2800);
        this.fileInput.click();
      }
    }

    toggle(forcePick) {
      if (forcePick) {
        this.openPicker();
        return;
      }
      if (!this.el) return;

      if (this.defaultMissing && !this.hasTrack) {
        this.openPicker();
        return;
      }

      if (this.playing) {
        this.userPaused = true;
        this._fadeTo(0, 320, () => {
          this.el.pause();
          this.playing = false;
          this._notify();
        });
        if (this.onToast) this.onToast('Đã tạm dừng nhạc nền', 1600);
      } else {
        this.userPaused = false;
        this.el.volume = 0;
        const p = this.el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            this.hasTrack = true;
            this.playing = true;
            this._fadeTo(this.targetVolume, 1200);
            this._notify();
            if (this.onToast) this.onToast('♪ ' + this.trackTitle, 2200);
          }).catch(() => {
            this.defaultMissing = true;
            this.hasTrack = false;
            this._notify();
            this.openPicker();
          });
        }
      }
    }
  }

  NS.Music = { BackgroundMusic };
})();
