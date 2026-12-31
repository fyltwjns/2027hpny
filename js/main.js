(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});
  const M = NS.Math;

  function init() {
    let canvas = document.getElementById('bouquet-canvas');
    const wrap = canvas.parentElement;
    const fallback = document.getElementById('fallback-msg');
    const hint = document.getElementById('hint-text');
    const toast = document.getElementById('status-toast');
    const codePanelEl = document.getElementById('code-panel');
    const codeViewport = document.getElementById('code-viewport');
    const codeLines = document.getElementById('code-lines');

    const timelockOverlay = document.getElementById('timelock-overlay');
    const fireworksCanvas = document.getElementById('fireworks-canvas');
    const introOverlay = document.getElementById('intro-overlay');
    const introCanvas = document.getElementById('intro-canvas');
    const btnEnter = document.getElementById('btn-enter');

    const btnSound = document.getElementById('btn-sound');
    const btnMusic = document.getElementById('btn-music');
    const bgmAudio = document.getElementById('bgm-audio');
    const bgmFile = document.getElementById('bgm-file');
    const btnQuality = document.getElementById('btn-quality');
    const btnIntro = document.getElementById('btn-intro');
    const btnReplay = document.getElementById('btn-replay');
    const btnPause = document.getElementById('btn-pause');
    const btnCode = document.getElementById('btn-code');

    const qualityOrder = ['uhd', 'max', 'hd', 'lite'];
    let qualityIdx = 0; // Mặc định: UHD (~2,30 triệu pixel, gấp 5 lần bản v2)
    let isRebuilding = false;
    let toastTimer = null;

    function showToast(msg, durationMs) {
      if (!toast) return;
      toast.textContent = msg;
      toast.classList.add('is-visible');
      clearTimeout(toastTimer);
      if (durationMs > 0) {
        toastTimer = setTimeout(() => toast.classList.remove('is-visible'), durationMs);
      }
    }

    // Khởi tạo khung code & renderer rỗng trước để intro + pháo hoa chạy ngay lập tức
    const codePanel = new NS.CodePanel.CodePanel(codeViewport, codeLines);

    let renderer = null;
    let isWebGLBouquet = false;
    try {
      renderer = new NS.Renderer.BouquetRenderer(canvas, null);
      isWebGLBouquet = true;
    } catch (webglErr) {
      console.warn('WebGL không khả dụng, chuyển sang chế độ Canvas 2D:', webglErr);
      try {
        const freshCanvas = canvas.cloneNode(false);
        canvas.parentNode.replaceChild(freshCanvas, canvas);
        canvas = freshCanvas;
        renderer = new NS.Renderer.Canvas2DRenderer(canvas, null);
      } catch (fallbackErr) {
        console.error(fallbackErr);
        fallback.textContent =
          'Unable to initialize 3D graphics: ' +
          (webglErr && webglErr.message ? webglErr.message : fallbackErr.message);
        fallback.hidden = false;
      }
    }

    function updateQualityButton(key) {
      if (!btnQuality) return;
      const label = key.toUpperCase();
      btnQuality.textContent = label;
      btnQuality.classList.toggle('is-max', key === 'max');
      btnQuality.setAttribute('aria-pressed', String(key === 'max'));
    }
    updateQualityButton(qualityOrder[qualityIdx]);

    // Khởi tạo bộ tổng hợp âm thanh pháo hoa (Web Audio API)
    function updateSoundButton(st) {
      if (!btnSound) return;
      const muted = !st.enabled;
      const pending = st.enabled && !st.unlocked;
      btnSound.classList.toggle('is-muted', muted);
      btnSound.classList.toggle('is-pending', pending);
      btnSound.setAttribute('aria-pressed', String(!muted));
      btnSound.title = muted
        ? 'Unmute firework sound'
        : pending
          ? 'Tap anywhere to enable firework sound'
          : 'Mute firework sound';
    }

    const audio = NS.Audio ? new NS.Audio.FireworkAudio(updateSoundButton) : null;
    updateSoundButton({ enabled: Boolean(audio), unlocked: false, active: false });

    const updateMusicButton = (st) => {
      if (!btnMusic) return;
      btnMusic.classList.toggle('is-playing', st.playing);
      btnMusic.classList.toggle('is-missing', st.missing);
      btnMusic.setAttribute('aria-pressed', String(st.playing));
      btnMusic.title = st.missing
        ? 'Missing audio/happy-new-year.mp3 — click to pick a local MP3'
        : st.playing
          ? 'Playing: ' + st.title + ' (click to pause · Shift+Click to switch)'
          : 'Play music: ' + st.title + ' (Shift+Click to switch)';
      if (audio && audio.setMusicDuck) {
        audio.setMusicDuck(st.playing);
      }
    };

    const music =
      NS.Music && bgmAudio
        ? new NS.Music.BackgroundMusic(bgmAudio, bgmFile, updateMusicButton, showToast)
        : null;

    if (btnMusic && music) {
      btnMusic.addEventListener('pointerdown', (e) => e.stopPropagation());
      btnMusic.addEventListener('click', (e) => {
        e.stopPropagation();
        if (audio) audio.unlock();
        music.toggle(e.shiftKey);
      });
    }

    const ENABLE_TIMELOCK = true;
    let siteUnlocked = !ENABLE_TIMELOCK || !(timelockOverlay && NS.TimeLock);

    const unlockAudioOnce = () => {
      if (audio) audio.unlock();
      if (siteUnlocked && music) music.tryAutoPlay();
    };
    window.addEventListener('pointerdown', unlockAudioOnce, { passive: true });
    window.addEventListener('keydown', unlockAudioOnce, { passive: true });

    if (btnSound && audio) {
      btnSound.addEventListener('pointerdown', (e) => e.stopPropagation());
      btnSound.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOn = audio.toggle();
        showToast(isOn ? 'Firework sound on' : 'Firework sound muted', 1600);
      });
    }

    // Khởi tạo nền pháo hoa nghệ thuật pixel chạy xuyên suốt intro và bó hoa (220.000 hạt GPU)
    const fireworks =
      fireworksCanvas && NS.Fireworks
        ? new NS.Fireworks.PixelFireworks(fireworksCanvas, audio, siteUnlocked)
        : null;

    let bouquetReady = false;
    let cancelBuild = null;
    const fallbackChain = ['uhd', 'hd', 'lite'];

    function loadBouquetQuality(key, notifyUser, allowStepDown) {
      if (!renderer) return;
      if (cancelBuild) { cancelBuild(); cancelBuild = null; }
      isRebuilding = true;
      const preset = NS.Bouquet.QUALITY_PRESETS[key] || NS.Bouquet.QUALITY_PRESETS.uhd;
      if (fireworks) fireworks.setQualityScale(preset.fwScale);
      if (notifyUser) showToast('Building ' + preset.label + '...', 0);

      cancelBuild = NS.Bouquet.buildBouquetAsync(
        202604,
        key,
        (prog) => {
          if (notifyUser && prog < 0.99) {
            showToast('Building ' + preset.label + ' · ' + Math.round(prog * 100) + '%', 0);
          }
        },
        (data) => {
          cancelBuild = null;
          try {
            renderer.setData(data);
            bouquetReady = true;
            isRebuilding = false;
            if (notifyUser) {
              const totalText = data.mainCount >= 1000000
                ? (data.mainCount / 1000000).toFixed(2) + 'M'
                : Math.round(data.mainCount / 1000) + 'K';
              showToast(preset.label + ' · ' + totalText + ' pixels', 2200);
            }
          } catch (err) {
            console.warn('Lỗi tải VRAM ở mức ' + key + ':', err);
            isRebuilding = false;
            const nextIdx = fallbackChain.indexOf(key) + 1;
            if (allowStepDown && nextIdx > 0 && nextIdx < fallbackChain.length) {
              const lower = fallbackChain[nextIdx];
              qualityIdx = qualityOrder.indexOf(lower);
              updateQualityButton(lower);
              showToast('GPU memory full — switching to ' + lower.toUpperCase() + '...', 2200);
              loadBouquetQuality(lower, true, true);
            } else {
              showToast('Not enough GPU memory for ' + preset.label, 2800);
            }
          }
        },
        (err) => {
          cancelBuild = null;
          isRebuilding = false;
          console.error(err);
          showToast('Not enough memory for ' + preset.label, 2600);
        }
      );
    }

    // Dựng bó hoa ngầm ngay trong lúc người dùng xem intro & pháo hoa
    setTimeout(() => {
      loadBouquetQuality(isWebGLBouquet ? qualityOrder[qualityIdx] : 'lite', false, true);
    }, 180);

    // Khởi tạo màn hình intro dựng hoàn toàn bằng hạt pixel
    const pixelIntro =
      introOverlay && introCanvas && NS.IntroPixel
        ? new NS.IntroPixel.PixelIntro(introOverlay, introCanvas, btnEnter)
        : null;

    // Trạng thái intro, camera & hoạt ảnh
    let started = !pixelIntro;
    let introVisible = Boolean(pixelIntro);
    let introExiting = false;
    document.body.classList.toggle('is-intro-active', introVisible);
    let animTime = 0;
    let paused = false;
    let userYawOffset = 0;
    let userPitchOffset = 0;
    let autoYaw = -0.35;

    const getDefaultDistance = () => {
      const aspect = Math.max(0.42, wrap.clientWidth / Math.max(1, wrap.clientHeight));
      return aspect < 0.75 ? Math.max(6.95, 5.15 / aspect) : 6.95;
    };
    let distance = getDefaultDistance();
    let targetDistance = distance;

    // Hỗ trợ kéo chuột / chạm 1 ngón xoay & 2 ngón pinch-to-zoom
    const activePointers = new Map();
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let lastPinchDist = 0;
    let velX = 0;
    let velY = 0;
    let downX = 0;
    let downY = 0;
    let downTime = 0;

    let hintTimer = null;
    const hideHint = () => {
      clearTimeout(hintTimer);
      hint.classList.add('is-hidden');
    };
    const scheduleHintHide = () => {
      clearTimeout(hintTimer);
      hint.classList.remove('is-hidden');
      hintTimer = setTimeout(hideHint, 5200);
    };

    function dismissIntro() {
      if (!pixelIntro || !introVisible || introExiting) return;
      const isFirstEnter = !started;
      introExiting = true;

      if (fireworks) {
        fireworks.setMode('bouquet', codePanelEl.classList.contains('is-collapsed'));
        if (isFirstEnter) {
          fireworks.celebrate(5, 0.16);
        }
      }

      // Khi hạt intro bắt đầu tản ra, khởi động hiệu ứng ráp hoa ngay phía sau
      if (isFirstEnter) {
        if (!bouquetReady) showToast('Finishing 2.7M flower pixels...', 1800);
        setTimeout(() => {
          started = true;
          animTime = 0;
          codePanel.reset();
          scheduleHintHide();
        }, 180);
      } else {
        started = true;
      }

      // Hiện mượt khung code & thanh điều khiển khi các hạt intro gần tản hết
      setTimeout(() => {
        document.body.classList.remove('is-intro-active');
      }, 420);

      pixelIntro.startExit(() => {
        introVisible = false;
        introExiting = false;
        document.body.classList.remove('is-intro-active');
        if (isFirstEnter) {
          pixelIntro.setButtonLabel('Back to bouquet');
        }
      });
    }

    function openIntro() {
      if (!pixelIntro || introVisible) return;
      introVisible = true;
      introExiting = false;
      document.body.classList.add('is-intro-active');
      if (fireworks) fireworks.setMode('intro');
      pixelIntro.replay();
      if (btnEnter) {
        setTimeout(() => btnEnter.focus({ preventScroll: true }), 180);
      }
    }

    if (introOverlay && fireworks) {
      introOverlay.addEventListener('pointerdown', (e) => {
        if (!siteUnlocked || !introVisible || introExiting) return;
        if (e.target.closest('#btn-enter') || e.target.closest('.letter-sheet') || e.target.closest('.audio-dock')) return;
        if (audio) audio.unlock();
        fireworks.launch(e.clientX, e.clientY, true);
      });
    }

    if (btnEnter) {
      btnEnter.addEventListener('click', () => {
        if (!siteUnlocked) return;
        dismissIntro();
      });
      if (introVisible && siteUnlocked) {
        setTimeout(() => btnEnter.focus({ preventScroll: true }), 850);
      }
    }

    if (btnIntro) {
      btnIntro.addEventListener('click', openIntro);
    }

    window.addEventListener('keydown', (e) => {
      if (!siteUnlocked || !introVisible) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        dismissIntro();
      } else if (e.key === 'Escape' && started) {
        e.preventDefault();
        dismissIntro();
      }
    });

    if (!introVisible) {
      scheduleHintHide();
    } else {
      hint.classList.add('is-hidden');
    }

    function getPinchDist() {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return 0;
      return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }

    wrap.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.controls')) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      wrap.setPointerCapture(e.pointerId);
      hideHint();

      if (activePointers.size === 1) {
        isDragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        downX = e.clientX;
        downY = e.clientY;
        downTime = performance.now();
        velX = 0;
        velY = 0;
        wrap.classList.add('is-dragging');
      } else if (activePointers.size === 2) {
        isDragging = false;
        lastPinchDist = getPinchDist();
      }
    });

    wrap.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2) {
        const d = getPinchDist();
        if (lastPinchDist > 0 && d > 0) {
          const ratio = lastPinchDist / d;
          targetDistance = M.clamp(targetDistance * ratio, 1.9, 10.5);
        }
        lastPinchDist = d;
        return;
      }

      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;

      const rotX = dx * 0.008;
      const rotY = dy * 0.007;
      userYawOffset += rotX;
      userPitchOffset = M.clamp(userPitchOffset + rotY, -0.75, 1.05);
      velX = rotX;
      velY = rotY;
    });

    const endPointer = (e) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) lastPinchDist = 0;
      if (activePointers.size === 1) {
        const pt = Array.from(activePointers.values())[0];
        lastX = pt.x;
        lastY = pt.y;
        isDragging = true;
      } else if (activePointers.size === 0) {
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
        const held = performance.now() - downTime;
        if (isDragging && moved < 6 && held < 260 && fireworks && started && !introVisible && !e.target.closest('.controls')) {
          fireworks.launch(e.clientX, e.clientY, true);
        }
        isDragging = false;
        wrap.classList.remove('is-dragging');
      }
    };
    wrap.addEventListener('pointerup', endPointer);
    wrap.addEventListener('pointercancel', endPointer);

    // Cuộn để phóng to / thu nhỏ (cho phép zoom sát để xem từng hạt pixel)
    wrap.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        targetDistance = M.clamp(targetDistance + e.deltaY * 0.0042, 1.9, 10.5);
        hideHint();
      },
      { passive: false }
    );

    // Nút đổi mật độ pixel: UHD -> MAX -> HD -> LITE
    if (btnQuality) {
      btnQuality.addEventListener('click', () => {
        if (isRebuilding || !renderer) return;
        qualityIdx = (qualityIdx + 1) % qualityOrder.length;
        const nextKey = qualityOrder[qualityIdx];
        updateQualityButton(nextKey);
        loadBouquetQuality(nextKey, true, false);
      });
    }

    // Các nút điều khiển khác
    btnReplay.addEventListener('click', () => {
      if (fireworks) fireworks.celebrate(4, 0.18);
      animTime = 0;
      autoYaw = -0.35;
      userYawOffset = 0;
      userPitchOffset = 0;
      targetDistance = getDefaultDistance();
      codePanel.reset();
    });

    btnPause.addEventListener('click', () => {
      paused = !paused;
      btnPause.setAttribute('aria-pressed', String(paused));
    });

    btnCode.addEventListener('click', () => {
      const collapsed = codePanelEl.classList.toggle('is-collapsed');
      btnCode.setAttribute('aria-pressed', String(collapsed));
      if (fireworks) fireworks.setCodeCollapsed(collapsed);
      if (renderer) {
        setTimeout(() => renderer.resize(), 180);
        setTimeout(() => renderer.resize(), 380);
      }
    });

    let introResizeTimer = null;
    const onResize = () => {
      if (fireworks) fireworks.resize();
      if (renderer) renderer.resize();
      if (pixelIntro && introVisible) {
        clearTimeout(introResizeTimer);
        introResizeTimer = setTimeout(() => pixelIntro.resize(), 120);
      }
    };
    window.addEventListener('resize', onResize);

    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(onResize).observe(wrap);
    }

    // Khởi tạo khóa thời gian thực giờ Hà Nội (đến 23:59:00 -> đếm ngược 1 phút -> mở lúc 00:00:00)
    if (!siteUnlocked && timelockOverlay && NS.TimeLock) {
      new NS.TimeLock.HanoiTimeLock(timelockOverlay, {
        onUnlock(wasLiveCountdown) {
          siteUnlocked = true;
          document.body.classList.remove('is-time-locked');
          if (fireworks) {
            fireworks.resize();
            fireworks.celebrateOpening();
            if (wasLiveCountdown) {
              fireworks.celebrate(5, 0.14);
            }
          }
          if (pixelIntro) {
            pixelIntro.replay();
          }
          if (btnEnter && introVisible) {
            setTimeout(() => btnEnter.focus({ preventScroll: true }), 850);
          }
          if (music) {
            music.tryAutoPlay();
          }
        }
      });
    }

    // Vòng lặp render 60 FPS
    let lastTs = performance.now();
    function frame(now) {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;

      if (siteUnlocked) {
        if (started && !paused) {
          animTime += dt;
          if (!isDragging && activePointers.size === 0) {
            autoYaw += dt * 0.34;
          }
          if (!document.body.classList.contains('is-intro-active')) {
            codePanel.update(dt);
          }
        }

        if (!isDragging) {
          userYawOffset += velX;
          userPitchOffset = M.clamp(userPitchOffset + velY, -0.75, 1.05);
          velX *= Math.pow(0.08, dt);
          velY *= Math.pow(0.08, dt);
        }

        if (fireworks) {
          fireworks.updateAndRender(dt);
        }

        if (renderer && started) {
          const autoPitch =
            0.18 +
            0.38 * M.smoothstep(4.5, 10.5, animTime) * (0.5 + 0.5 * Math.sin(animTime * 0.32 - 1.2));

          distance = M.lerp(distance, targetDistance, 1 - Math.exp(-8 * dt));
          const finalYaw = autoYaw + userYawOffset;
          const finalPitch = M.clamp(autoPitch + userPitchOffset, -0.65, 1.18);

          renderer.render(animTime, finalYaw, finalPitch, distance);
        }

        if (pixelIntro && pixelIntro.active) {
          pixelIntro.updateAndRender(dt);
        }
      }
      requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
