(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});
  const M = NS.Math;

  // Bảng màu đồng bộ hoàn toàn với bó hoa tulip 3D (js/bouquet.js)
  const PAL = {
    CREAM: [255 / 255, 246 / 255, 244 / 255],
    RIM: [255 / 255, 236 / 255, 234 / 255],
    BLUSH: [255 / 255, 212 / 255, 220 / 255],
    ROSE_LT: [248 / 255, 166 / 255, 184 / 255],
    CORAL: [242 / 255, 122 / 255, 146 / 255],
    PINK: [224 / 255, 72 / 255, 102 / 255],
    DEEP: [132 / 255, 20 / 255, 48 / 255],
    WINE: [76 / 255, 12 / 255, 30 / 255],
    IVORY: [236 / 255, 226 / 255, 230 / 255],
    KRAFT: [218 / 255, 184 / 255, 144 / 255],
    GOLD: [246 / 255, 214 / 255, 138 / 255],
    LEAF_DK: [44 / 255, 74 / 255, 34 / 255],
    LEAF_LT: [122 / 255, 162 / 255, 86 / 255],
    MUTED: [148 / 255, 132 / 255, 138 / 255]
  };

  // Ma trận dither Bayer 4x4 cho nền nút bấm kiểu pixel-art tinh tế
  const BAYER4 = [
    0, 8, 2, 10,
    12, 4, 14, 6,
    3, 11, 1, 9,
    15, 7, 13, 5
  ];

  // Buffer phẳng: 16 float / hạt
  // [tx, ty, sx, sy, ex, ey, r, g, b, size, delay, alpha, seed, group, gloss, bevel]
  const STRIDE = 16;

  class IntroBeadBuilder {
    constructor(cap) {
      this.cap = cap || 48000;
      this.count = 0;
      this.data = new Float32Array(this.cap * STRIDE);
    }

    _grow() {
      this.cap = Math.floor(this.cap * 1.5);
      const next = new Float32Array(this.cap * STRIDE);
      next.set(this.data);
      this.data = next;
    }

    push(tx, ty, sx, sy, ex, ey, r, g, b, size, delay, alpha, seed, group, gloss, bevel) {
      if (this.count >= this.cap) this._grow();
      let o = this.count * STRIDE;
      const d = this.data;
      d[o++] = tx; d[o++] = ty;
      d[o++] = sx; d[o++] = sy;
      d[o++] = ex; d[o++] = ey;
      d[o++] = r;  d[o++] = g;  d[o++] = b;
      d[o++] = size; d[o++] = delay; d[o++] = alpha; d[o++] = seed;
      d[o++] = group; d[o++] = gloss; d[o++] = bevel;
      this.count++;
    }

    toTight() {
      return this.data.subarray(0, this.count * STRIDE);
    }
  }

  // Vẽ chữ có giãn chữ thủ công (tương thích mọi trình duyệt kể cả Safari cũ)
  function measureSpacedText(ctx, text, tracking) {
    if (!tracking) return ctx.measureText(text).width;
    const chars = Array.from(text);
    let w = 0;
    for (let i = 0; i < chars.length; i++) {
      w += ctx.measureText(chars[i]).width;
      if (i < chars.length - 1) w += tracking;
    }
    return w;
  }

  function fillSpacedText(ctx, text, cx, y, tracking) {
    if (!tracking) {
      ctx.fillText(text, cx, y);
      return;
    }
    const totalW = measureSpacedText(ctx, text, tracking);
    const prevAlign = ctx.textAlign;
    ctx.textAlign = 'left';
    const chars = Array.from(text);
    let x = cx - totalW * 0.5;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], x, y);
      x += ctx.measureText(chars[i]).width + tracking;
    }
    ctx.textAlign = prevAlign;
  }

  // Ngắt dòng thông minh theo chiều rộng tối đa
  function wrapText(ctx, text, maxWidth) {
    const words = text.trim().split(/\s+/);
    const lines = [];
    let current = '';
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const test = current ? current + ' ' + word : word;
      if (ctx.measureText(test).width <= maxWidth || !current) {
        current = test;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  // Cân bằng độ dài dòng cuối cho đoạn lời chúc nhìn hài hòa
  function wrapBalanced(ctx, text, maxWidth) {
    let lines = wrapText(ctx, text, maxWidth);
    if (lines.length >= 2) {
      const last = lines[lines.length - 1];
      if (last.split(' ').length <= 2 && maxWidth > 260) {
        const tighter = wrapText(ctx, text, maxWidth * 0.88);
        if (tighter.length === lines.length) lines = tighter;
      }
    }
    return lines;
  }

  // Tạo tọa độ bay vào (start) & tản ra (exit) đồng điệu với bó hoa
  function scatterVectors(rng, tx, ty, cx, cy, spreadIn, dropIn, burstOut) {
    const ang = rng.uniform(0, M.TAU);
    const rad = rng.uniform(0.15, 1.0) * spreadIn;
    const sx = tx + Math.cos(ang) * rad;
    const sy = ty + Math.sin(ang) * rad * 0.45 + rng.uniform(0.25, 1.0) * dropIn;

    const dx = tx - cx;
    const dy = ty - cy;
    const dist = Math.hypot(dx, dy) || 1;
    const dirX = dx / dist;
    const dirY = dy / dist;
    const jitterAng = rng.uniform(-0.85, 0.85);
    const ca = Math.cos(jitterAng);
    const sa = Math.sin(jitterAng);
    const exDir = dirX * ca - dirY * sa;
    const eyDir = dirX * sa + dirY * ca - 0.55; // Hơi bốc lên trên
    const mag = rng.uniform(0.45, 1.35) * burstOut;
    return [sx, sy, exDir * mag, eyDir * mag];
  }

  // Lấy mẫu alpha từ offscreen canvas (vẽ ở tỉ lệ `scale`) thành các hạt pixel vát
  function sampleCanvasRegion(builder, rng, offCanvas, originX, originY, scale, opts) {
    const ctx = offCanvas.getContext('2d', { willReadFrequently: true });
    const cw = offCanvas.width;
    const ch = offCanvas.height;
    const img = ctx.getImageData(0, 0, cw, ch).data;

    const stepCss = opts.step;
    const stepPx = stepCss * scale;
    const alphaCut = opts.alphaCut != null ? opts.alphaCut : 0.24;
    const cx = opts.centerX;
    const cy = opts.centerY;
    const group = opts.group;
    const gloss = opts.gloss || 0.35;
    const size = opts.beadSize || stepCss * 0.96;
    const delayBase = opts.delayBase || 0.0;
    const delaySpan = opts.delaySpan || 0.6;
    const spreadIn = opts.spreadIn || 42;
    const dropIn = opts.dropIn || 34;
    const burstOut = opts.burstOut || 170;
    const alphaMul = opts.alphaMul != null ? opts.alphaMul : 1.0;
    const computeBevel = Boolean(opts.bevel);
    const addShadow = Boolean(opts.shadow);

    const logW = cw / scale;
    const logH = ch / scale;

    function alphaAt(px, py) {
      const ix = px < 0 ? 0 : px >= cw ? cw - 1 : px | 0;
      const iy = py < 0 ? 0 : py >= ch ? ch - 1 : py | 0;
      return img[(iy * cw + ix) * 4 + 3] / 255;
    }

    for (let py = stepPx * 0.5; py < ch; py += stepPx) {
      const ly = py / scale;
      const vNorm = logH > 1 ? ly / logH : 0.5;
      const ty = originY + ly;

      for (let px = stepPx * 0.5; px < cw; px += stepPx) {
        const a = alphaAt(px, py);
        if (a < alphaCut) continue;

        const lx = px / scale;
        const uNorm = logW > 1 ? lx / logW : 0.5;
        const tx = originX + lx;

        let bev = 0.0;
        if (computeBevel) {
          const gx = alphaAt(px + scale * 1.1, py) - alphaAt(px - scale * 1.1, py);
          const gy = alphaAt(px, py + scale * 1.1) - alphaAt(px, py - scale * 1.1);
          // Ánh sáng từ trên-trái: alpha tăng về phải/dưới => đang ở mép trên/trái => sáng (+)
          bev = M.clamp((gx + gy) * 1.15, -0.85, 0.95);
        }

        const col = opts.colorFn(uNorm, vNorm, a, bev, rng);
        const effAlpha = M.smoothstep(alphaCut * 0.85, 0.78, a) * alphaMul;
        const seed = rng.random();
        const waveDelay = delayBase + uNorm * delaySpan * 0.55 + vNorm * delaySpan * 0.45 + rng.uniform(0, 0.14);
        const vec = scatterVectors(rng, tx, ty, cx, cy, spreadIn, dropIn, burstOut);

        // Bóng đổ đỏ rượu mịn phía sau tiêu đề tạo độ nổi 2.5D
        if (addShadow && a > 0.48) {
          builder.push(
            tx + 2.4, ty + 3.4,
            vec[0] + 2.4, vec[1] + 3.4,
            vec[2], vec[3],
            PAL.WINE[0], PAL.WINE[1], PAL.WINE[2],
            size * 1.04, waveDelay + 0.03, effAlpha * 0.55, seed,
            group, 0.05, -0.25
          );
        }

        builder.push(
          tx, ty,
          vec[0], vec[1],
          vec[2], vec[3],
          col[0], col[1], col[2],
          size, waveDelay, effAlpha, seed,
          group, gloss, bev
        );
      }
    }
  }

  // Vẽ biểu tượng bông tulip mini siêu chi tiết + thanh kẻ ngang bằng hạt pixel
  function addOrnament(builder, rng, cx, cy, width, compact) {
    const lineHalf = compact ? Math.min(74, width * 0.24) : Math.min(118, width * 0.18);
    const gapCenter = compact ? 24 : 30;
    const step = 1.85;

    // 1. Hai thanh kẻ ngang bằng pixel mảnh mờ dần ra hai đầu
    for (let side = -1; side <= 1; side += 2) {
      for (let d = gapCenter; d <= lineHalf; d += step) {
        const t = (d - gapCenter) / (lineHalf - gapCenter);
        const fade = Math.pow(1 - t, 1.35);
        if (fade < 0.08) continue;
        const tx = cx + side * d;
        const ty = cy;
        const col = M.mixRgb(PAL.BLUSH, PAL.KRAFT, t * 0.45);
        const grain = 0.92 + 0.16 * rng.random();
        const vec = scatterVectors(rng, tx, ty, cx, cy, 34, 22, 130);
        builder.push(
          tx, ty, vec[0], vec[1], vec[2], vec[3],
          Math.min(1, col[0] * grain), Math.min(1, col[1] * grain), Math.min(1, col[2] * grain),
          1.75, 0.20 + t * 0.34 + rng.uniform(0, 0.08), fade * 0.78, rng.random(),
          2.0, 0.48, 0.12
        );

        // Chấm kim cương phụ ở khoảng 45% thanh kẻ
        if (Math.abs(t - 0.44) < 0.015) {
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              if (Math.abs(ox) + Math.abs(oy) === 1) {
                const dx = tx + ox * step;
                const dy = ty + oy * step;
                const v2 = scatterVectors(rng, dx, dy, cx, cy, 32, 22, 125);
                builder.push(
                  dx, dy, v2[0], v2[1], v2[2], v2[3],
                  PAL.GOLD[0], PAL.GOLD[1], PAL.GOLD[2],
                  1.8, 0.36, 0.72, rng.random(),
                  2.0, 0.72, 0.3
                );
              }
            }
          }
        }
      }
    }

    // 2. Bông tulip pixel mini 3 cánh + 2 lá xanh ở chính giữa thanh kẻ
    const budScale = compact ? 1.0 : 1.22;
    const pStep = 1.45;
    const by = cy + 2;

    // 2 lá nhỏ uốn cong trái/phải
    for (let side = -1; side <= 1; side += 2) {
      for (let s = 0; s <= 1; s += 0.065) {
        const lx = side * (2.2 + 9.2 * Math.pow(s, 0.78)) * budScale;
        const ly = (7.2 - 8.2 * Math.sin(s * Math.PI * 0.68) + 2.4 * s * s) * budScale;
        const halfW = (0.6 + 2.1 * Math.sin(s * Math.PI)) * budScale;
        for (let w = -halfW; w <= halfW; w += pStep * 0.75) {
          const tx = cx + lx;
          const ty = by + ly + w * 0.7;
          const col = M.mixRgb(PAL.LEAF_DK, PAL.LEAF_LT, 0.25 + 0.75 * s);
          const gr = 0.92 + 0.16 * rng.random();
          const vec = scatterVectors(rng, tx, ty, cx, cy, 28, 22, 140);
          builder.push(
            tx, ty, vec[0], vec[1], vec[2], vec[3],
            Math.min(1, col[0] * gr), Math.min(1, col[1] * gr), Math.min(1, col[2] * gr),
            1.65, 0.18 + s * 0.22, 0.92, rng.random(),
            2.0, 0.28, -w / (halfW + 0.1) * 0.35
          );
        }
      }
    }

    // 3 cánh nụ tulip (giữa + trái + phải)
    const petals = [
      { ox: 0, tilt: 0, w: 6.2, h: 13.5, zTint: 1.0 },
      { ox: -3.4, tilt: -0.32, w: 4.8, h: 11.4, zTint: 0.94 },
      { ox: 3.4, tilt: 0.32, w: 4.8, h: 11.4, zTint: 0.96 }
    ];
    petals.forEach((pt, pIdx) => {
      const ct = Math.cos(pt.tilt);
      const st = Math.sin(pt.tilt);
      for (let s = 0; s <= 1; s += 0.055) {
        const wProf = Math.sin(Math.PI * Math.pow(s, 0.72)) * pt.w * budScale;
        const ly0 = -s * pt.h * budScale;
        for (let u = -wProf; u <= wProf; u += pStep * 0.72) {
          const uNorm = wProf > 0.01 ? u / wProf : 0;
          const au = Math.abs(uNorm);
          const rx = u * ct - ly0 * st + pt.ox * budScale;
          const ry = u * st + ly0 * ct + 6.0 * budScale;
          const tx = cx + rx;
          const ty = by + ry;

          let col = M.mixRgb(PAL.DEEP, PAL.PINK, M.smoothstep(0.05, 0.65, s));
          col = M.mixRgb(col, PAL.CORAL, M.smoothstep(0.35, 0.90, s) * 0.7);
          const rim = M.clamp(M.smoothstep(0.72, 1.0, au) + M.smoothstep(0.80, 1.0, s), 0, 1);
          col = M.mixRgb(col, PAL.RIM, rim * 0.85);
          if (pIdx === 0 && s < 0.22) {
            col = M.mixRgb(col, PAL.CREAM, (1 - s / 0.22) * 0.45);
          }
          const gr = pt.zTint * (0.93 + 0.14 * rng.random());
          const vec = scatterVectors(rng, tx, ty, cx, cy, 30, 24, 155);
          builder.push(
            tx, ty, vec[0], vec[1], vec[2], vec[3],
            Math.min(1, col[0] * gr), Math.min(1, col[1] * gr), Math.min(1, col[2] * gr),
            1.7, 0.20 + pIdx * 0.04 + s * 0.24, 0.98, rng.random(),
            2.0, 0.55 + rim * 0.3, (-uNorm * 0.45 + (s - 0.5) * 0.4)
          );
        }
      }
    });

    // Chấm sao kim cương nhỏ lấp lánh ngay trên đỉnh nụ tulip
    const starY = by - 11.2 * budScale;
    const starOffsets = [
      [0, 0, 1.0], [0, -1, 0.7], [0, 1, 0.7], [-1, 0, 0.7], [1, 0, 0.7],
      [0, -2, 0.35], [0, 2, 0.35], [-2, 0, 0.35], [2, 0, 0.35]
    ];
    starOffsets.forEach(([ox, oy, al]) => {
      const tx = cx + ox * 1.65;
      const ty = starY + oy * 1.65;
      const vec = scatterVectors(rng, tx, ty, cx, cy, 24, 18, 150);
      builder.push(
        tx, ty, vec[0], vec[1], vec[2], vec[3],
        PAL.CREAM[0], PAL.CREAM[1], PAL.CREAM[2],
        1.8, 0.42, al, rng.random(),
        2.0, 0.96, 0.6
      );
    });
  }

  // Vẽ nút bấm pill/chamfered hoàn toàn bằng hạt pixel (viền + nền dither Bayer + chữ + mũi tên)
  function addPixelButton(builder, rng, rect, labelText, cx, cy, dpr) {
    const bx = rect.x;
    const by = rect.y;
    const bw = rect.w;
    const bh = rect.h;
    const r = bh * 0.5;
    const step = 1.65;

    // 1. Nền dither + viền kép bằng hạt pixel
    for (let ly = -1; ly <= bh + 1; ly += step) {
      const gy = Math.round(ly / step) & 3;
      const vNorm = ly / bh;
      for (let lx = -1; lx <= bw + 1; lx += step) {
        // Khoảng cách có dấu (SDF) tới hình viên thuốc (stadium/pill)
        const qx = Math.max(0, Math.abs(lx - bw * 0.5) - (bw * 0.5 - r));
        const qy = ly - bh * 0.5;
        const sdf = Math.hypot(qx, qy) - r;

        if (sdf > 1.35) continue;

        const tx = bx + lx;
        const ty = by + ly;
        const uNorm = lx / bw;
        const isOuterBorder = Math.abs(sdf) <= 0.95;
        const isInnerRim = sdf < -0.95 && sdf >= -2.1;

        if (isOuterBorder) {
          const edgeAlpha = M.clamp(1.0 - Math.abs(sdf) / 1.05, 0.25, 1.0);
          const col = M.mixRgb(PAL.ROSE_LT, PAL.BLUSH, 1 - vNorm * 0.55);
          const gr = 0.93 + 0.14 * rng.random();
          const vec = scatterVectors(rng, tx, ty, cx, cy, 38, 28, 165);
          builder.push(
            tx, ty, vec[0], vec[1], vec[2], vec[3],
            Math.min(1, col[0] * gr), Math.min(1, col[1] * gr), Math.min(1, col[2] * gr),
            1.8, 0.92 + Math.abs(uNorm - 0.5) * 0.42 + rng.uniform(0, 0.08),
            edgeAlpha * 0.88, rng.random(),
            5.0, 0.72, (0.5 - vNorm) * 0.8
          );
        } else if (isInnerRim && ((Math.round(lx / step) + gy) & 1) === 0) {
          const col = PAL.CORAL;
          const vec = scatterVectors(rng, tx, ty, cx, cy, 36, 26, 160);
          builder.push(
            tx, ty, vec[0], vec[1], vec[2], vec[3],
            col[0], col[1], col[2],
            1.6, 0.98 + rng.uniform(0, 0.18),
            vNorm < 0.45 ? 0.34 : 0.18, rng.random(),
            5.0, 0.55, 0.35
          );
        } else if (sdf < -2.1) {
          // Dither Bayer 4x4 tạo nền bán trong suốt đúng chất pixel-art
          const gx = Math.round(lx / step) & 3;
          const bayer = (BAYER4[gy * 4 + gx] + 0.5) / 16;
          const density = 0.24 + (1 - vNorm) * 0.16;
          if (bayer < density) {
            const col = M.mixRgb(PAL.DEEP, PAL.CORAL, 0.35 + (1 - vNorm) * 0.45);
            const vec = scatterVectors(rng, tx, ty, cx, cy, 34, 24, 155);
            builder.push(
              tx, ty, vec[0], vec[1], vec[2], vec[3],
              col[0], col[1], col[2],
              1.65, 1.02 + rng.uniform(0, 0.22),
              0.22 + (1 - vNorm) * 0.14, rng.random(),
              5.0, 0.42, 0.0
            );
          }
        }
      }
    }

    // 2. Chữ nhãn & mũi tên → trên nút (tách group để mũi tên trượt phải khi hover)
    const scale = 2;
    const fontSize = 14.5;
    const fontStr = '600 ' + fontSize + "px 'Inter', -apple-system, 'Segoe UI', Roboto, sans-serif";
    const textStep = dpr > 1.3 ? 1.15 : 1.05;

    const tmp = document.createElement('canvas');
    const tctx = tmp.getContext('2d');
    tctx.font = fontStr;
    const labelW = tctx.measureText(labelText).width;
    const arrowText = '→';
    const arrowW = tctx.measureText(arrowText).width;
    const gap = 9;
    const totalW = labelW + gap + arrowW;
    const startX = bx + (bw - totalW) * 0.5;

    // Nhãn chính (group 6)
    const pad = 8;
    const lcW = Math.ceil(labelW + pad * 2);
    const lcH = Math.ceil(bh);
    const lc = document.createElement('canvas');
    lc.width = lcW * scale;
    lc.height = lcH * scale;
    const lctx = lc.getContext('2d');
    lctx.scale(scale, scale);
    lctx.font = fontStr;
    lctx.fillStyle = '#ffffff';
    lctx.textAlign = 'left';
    lctx.textBaseline = 'middle';
    lctx.fillText(labelText, pad, lcH * 0.5 + 0.5);

    sampleCanvasRegion(builder, rng, lc, startX - pad, by, scale, {
      step: textStep,
      beadSize: textStep * 1.04,
      alphaCut: 0.22,
      centerX: cx,
      centerY: cy,
      group: 6.0,
      gloss: 0.62,
      delayBase: 1.02,
      delaySpan: 0.38,
      spreadIn: 32,
      dropIn: 24,
      burstOut: 175,
      colorFn: (u, v, a, bev, r0) => {
        const base = M.mixRgb(PAL.CREAM, PAL.BLUSH, v * 0.25);
        const gr = 0.96 + 0.08 * r0.random();
        return [Math.min(1, base[0] * gr), Math.min(1, base[1] * gr), Math.min(1, base[2] * gr)];
      }
    });

    // Mũi tên → (group 7)
    const acW = Math.ceil(arrowW + pad * 2);
    const ac = document.createElement('canvas');
    ac.width = acW * scale;
    ac.height = lcH * scale;
    const actx = ac.getContext('2d');
    actx.scale(scale, scale);
    actx.font = fontStr;
    actx.fillStyle = '#ffffff';
    actx.textAlign = 'left';
    actx.textBaseline = 'middle';
    actx.fillText(arrowText, pad, lcH * 0.5 + 0.5);

    sampleCanvasRegion(builder, rng, ac, startX + labelW + gap - pad, by, scale, {
      step: textStep,
      beadSize: textStep * 1.04,
      alphaCut: 0.22,
      centerX: cx,
      centerY: cy,
      group: 7.0,
      gloss: 0.72,
      delayBase: 1.24,
      delaySpan: 0.16,
      spreadIn: 28,
      dropIn: 22,
      burstOut: 185,
      colorFn: () => PAL.BLUSH
    });
  }

  // Thêm 4 góc viền pixel tinh tế (tạo cảm giác tấm thiệp pixel-art)
  function addCornerFlourishes(builder, rng, w, h, cx, cy) {
    const compact = w < 560;
    const margin = compact ? 18 : 34;
    const arm = compact ? 22 : 38;
    const step = 2.4;

    const corners = [
      [margin, margin, 1, 1],
      [w - margin, margin, -1, 1],
      [margin, h - margin, 1, -1],
      [w - margin, h - margin, -1, -1]
    ];

    corners.forEach(([x0, y0, sx, sy]) => {
      for (let i = 0; i <= arm; i += step) {
        const t = i / arm;
        const al = (1 - t) * 0.42;
        if (al < 0.06) continue;
        const col = M.mixRgb(PAL.ROSE_LT, PAL.KRAFT, t * 0.5);

        // Cạnh ngang
        const hx = x0 + sx * i;
        const hy = y0;
        const vh = scatterVectors(rng, hx, hy, cx, cy, 24, 16, 120);
        builder.push(
          hx, hy, vh[0], vh[1], vh[2], vh[3],
          col[0], col[1], col[2],
          2.0, 0.35 + t * 0.45, al, rng.random(),
          2.0, 0.55, 0.15
        );

        // Cạnh dọc
        if (i > 0) {
          const vx = x0;
          const vy = y0 + sy * i;
          const vv = scatterVectors(rng, vx, vy, cx, cy, 24, 16, 120);
          builder.push(
            vx, vy, vv[0], vv[1], vv[2], vv[3],
            col[0], col[1], col[2],
            2.0, 0.35 + t * 0.45, al, rng.random(),
            2.0, 0.55, 0.15
          );
        }
      }
      // Chấm góc trong nhỏ
      const ix = x0 + sx * step * 2.5;
      const iy = y0 + sy * step * 2.5;
      const vi = scatterVectors(rng, ix, iy, cx, cy, 20, 14, 115);
      builder.push(
        ix, iy, vi[0], vi[1], vi[2], vi[3],
        PAL.GOLD[0], PAL.GOLD[1], PAL.GOLD[2],
        2.1, 0.55, 0.55, rng.random(),
        2.0, 0.85, 0.4
      );
    });
  }

  // Thêm quầng sáng pixel dither, bụi lấp lánh trôi và vài cụm pháo hoa pixel nhỏ ở rìa ngoài
  function addAtmosphere(builder, rng, w, h, cx, cy) {
    // 1. Quầng sáng tỏa tròn bằng hạt pixel (group 0, delay < -1.5 => static breathing aura)
    const auraCount = w < 640 ? 900 : 1650;
    const maxR = Math.min(w, h) * 0.62;
    const auraPalette = [PAL.WINE, PAL.DEEP, PAL.PINK, PAL.CORAL, PAL.KRAFT];
    for (let i = 0; i < auraCount; i++) {
      const ang = rng.uniform(0, M.TAU);
      // Phân bố tập trung gần tâm rồi thưa dần
      const u = rng.random();
      const rad = Math.pow(u, 0.68) * maxR;
      const tx = cx + Math.cos(ang) * rad * 1.18;
      const ty = cy - h * 0.04 + Math.sin(ang) * rad * 0.92;
      const falloff = Math.pow(1 - rad / maxR, 1.55);
      const col = auraPalette[Math.floor(rng.random() * auraPalette.length)];
      const sz = rng.uniform(1.6, 3.2);
      const alpha = falloff * rng.uniform(0.10, 0.28);
      const vec = scatterVectors(rng, tx, ty, cx, cy, 20, 10, 140);
      builder.push(
        tx, ty,
        rng.uniform(0.8, 2.2), rng.uniform(0, M.TAU), // dùng aStart lưu speed & phase nhấp nháy
        vec[2], vec[3],
        col[0], col[1], col[2],
        sz, -2.0, alpha, rng.random(),
        0.0, 0.15, 0.0
      );
    }

    // 2. Hạt bụi pixel trôi nhẹ lên trên (group 0, delay = -1.0)
    const dustCount = w < 640 ? 220 : 420;
    const dustPalette = [PAL.CREAM, PAL.BLUSH, PAL.ROSE_LT, PAL.KRAFT, PAL.GOLD];
    for (let i = 0; i < dustCount; i++) {
      const tx = rng.uniform(0, w);
      const ty = rng.uniform(0, h);
      const speed = rng.uniform(10, 28);
      const phase = rng.uniform(0, M.TAU);
      const col = dustPalette[Math.floor(rng.random() * dustPalette.length)];
      const sz = rng.uniform(1.6, 3.4);
      builder.push(
        tx, ty,
        speed, phase,
        rng.uniform(8, 24), rng.uniform(0, M.TAU), // drift amp & drift phase
        col[0], col[1], col[2],
        sz, -1.0, rng.uniform(0.32, 0.78), rng.random(),
        0.0, 0.55, 0.0
      );
    }

  }

  // Dựng toàn bộ cảnh intro bằng hạt pixel
  function buildIntroScene(w, h, dpr, copy) {
    const rng = M.createRng(20270101);
    const builder = new IntroBeadBuilder(52000);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const compact = w < 600;
    const scale = 2;

    // Kích thước font responsive (giữ bố cục giống ảnh gốc)
    const kickerSize = compact ? 11.5 : 13;
    const kickerTracking = compact ? 1.8 : 2.5;
    const titleSize = M.clamp(w * 0.072, 34, 62);
    const wishSize = M.clamp(w * 0.022, 14.5, 18);
    const subSize = compact ? 10.5 : 11.5;

    const kickerFont = '500 ' + kickerSize + "px 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    const titleFont = '700 ' + titleSize + "px 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    const wishFont = '500 ' + wishSize + "px 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    const subFont = '400 ' + subSize + "px 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    const btnFont = "600 14.5px 'Inter', -apple-system, 'Segoe UI', Roboto, sans-serif";

    const mCanvas = document.createElement('canvas');
    const mCtx = mCanvas.getContext('2d');

    // Tách tiêu đề 2 dòng cân đối ("Happy New Year," / "tôm!")
    const maxTitleW = Math.min(680, w - 38);
    mCtx.font = titleFont;
    const rawTitle = (copy.title || 'Happy New Year, tôm!').trim();
    const parts = rawTitle.split(/\s+/);
    let titleLines;
    if (parts.length === 4 && parts[3].length <= 6) {
      const l1 = parts.slice(0, 3).join(' ');
      const l2 = parts[3];
      titleLines = mCtx.measureText(l1).width <= maxTitleW ? [l1, l2] : wrapText(mCtx, rawTitle, maxTitleW);
    } else {
      titleLines = wrapBalanced(mCtx, rawTitle, maxTitleW);
    }

    // Ngắt dòng lời chúc
    const maxWishW = Math.min(580, w - 42);
    mCtx.font = wishFont;
    const wishLines = wrapBalanced(mCtx, copy.wish || '', maxWishW);

    // Đo kích thước nút
    mCtx.font = btnFont;
    const btnLabel = copy.buttonLabel || 'Open bouquet';
    const btnTextW = mCtx.measureText(btnLabel).width + 9 + mCtx.measureText('→').width;
    const btnW = Math.ceil(btnTextW + 52);
    const btnH = 44;

    // Tính tổng chiều cao để căn giữa màn hình đẹp
    const titleLineH = titleSize * 1.15;
    const wishLineH = wishSize * 1.78;
    const titleBlockH = titleLines.length * titleLineH;
    const wishBlockH = wishLines.length * wishLineH;

    const gap1 = compact ? 18 : 22; // kicker -> ornament
    const gap2 = compact ? 24 : 30; // ornament -> title
    const gap3 = compact ? 22 : 26; // title -> wish
    const gap4 = compact ? 30 : 36; // wish -> button
    const gap5 = 16;                // button -> subhint

    const totalH = kickerSize + gap1 + 14 + gap2 + titleBlockH + gap3 + wishBlockH + gap4 + btnH + gap5 + subSize;
    let cursorY = Math.max(compact ? 42 : 52, (h - totalH) * 0.5 - (compact ? 4 : 8));

    // 0. Nền không khí pixel (quầng sáng, bụi trôi, pháo hoa nhỏ ở rìa)
    addAtmosphere(builder, rng, w, h, cx, cy);
    addCornerFlourishes(builder, rng, w, h, cx, cy);

    // 1. Kicker: fyltwjns.dev · 2027
    {
      const text = copy.kicker || 'fyltwjns.dev · 2027';
      mCtx.font = kickerFont;
      const tw = measureSpacedText(mCtx, text, kickerTracking);
      const pad = 10;
      const cw = Math.ceil(Math.min(w - 16, tw + pad * 2));
      const ch = Math.ceil(kickerSize + 14);
      const oc = document.createElement('canvas');
      oc.width = cw * scale;
      oc.height = ch * scale;
      const octx = oc.getContext('2d');
      octx.scale(scale, scale);
      octx.font = kickerFont;
      octx.fillStyle = '#ffffff';
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      fillSpacedText(octx, text, cw * 0.5, ch * 0.5, kickerTracking);

      const step = dpr > 1.3 ? 1.2 : 1.05;
      sampleCanvasRegion(builder, rng, oc, cx - cw * 0.5, cursorY - 7, scale, {
        step,
        beadSize: step * 1.06,
        alphaCut: 0.20,
        centerX: cx,
        centerY: cy,
        group: 1.0,
        gloss: 0.55,
        delayBase: 0.05,
        delaySpan: 0.42,
        spreadIn: 30,
        dropIn: 24,
        burstOut: 145,
        alphaMul: 0.90,
        colorFn: (u, v, a, bev, r0) => {
          const base = M.mixRgb(PAL.BLUSH, PAL.KRAFT, u * 0.22);
          const gr = 0.94 + 0.12 * r0.random();
          return [Math.min(1, base[0] * gr), Math.min(1, base[1] * gr), Math.min(1, base[2] * gr)];
        }
      });
      cursorY += kickerSize + gap1;
    }

    // 2. Ornament: đường kẻ pixel + bông tulip pixel mini
    addOrnament(builder, rng, cx, cursorY + 6, w, compact);
    cursorY += 14 + gap2;

    // 3. Title: Happy New Year! (hạt pixel đậm chất diamond-art với vát 2.5D & bóng đỏ rượu)
    {
      const padX = 16;
      const padY = 14;
      const cw = Math.ceil(Math.min(w - 12, maxTitleW + padX * 2));
      const ch = Math.ceil(titleBlockH + padY * 2);
      const oc = document.createElement('canvas');
      oc.width = cw * scale;
      oc.height = ch * scale;
      const octx = oc.getContext('2d');
      octx.scale(scale, scale);
      octx.font = titleFont;
      octx.fillStyle = '#ffffff';
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      for (let i = 0; i < titleLines.length; i++) {
        octx.fillText(titleLines[i], cw * 0.5, padY + titleLineH * (i + 0.5));
      }

      const step = compact ? 1.55 : 1.75;
      sampleCanvasRegion(builder, rng, oc, cx - cw * 0.5, cursorY - padY, scale, {
        step,
        beadSize: step * 1.02,
        alphaCut: 0.24,
        centerX: cx,
        centerY: cy,
        group: 3.0,
        gloss: 0.85,
        bevel: true,
        shadow: true,
        delayBase: 0.26,
        delaySpan: 0.56,
        spreadIn: 62,
        dropIn: 44,
        burstOut: 220,
        colorFn: (u, v, a, bev, r0) => {
          // Chuyển sắc mượt trên từng chữ: trắng kem -> hồng phấn -> hồng san hô -> điểm nhấn hồng đậm
          const lineV = ((v * titleLines.length) % 1 + 1) % 1;
          let col = M.mixRgb(PAL.CREAM, PAL.BLUSH, M.smoothstep(0.05, 0.55, lineV));
          col = M.mixRgb(col, PAL.ROSE_LT, M.smoothstep(0.42, 0.88, lineV) * 0.88);
          col = M.mixRgb(col, PAL.CORAL, M.smoothstep(0.75, 1.0, lineV) * 0.55);
          // Dòng dưới hơi ấm hồng hơn một chút khi xuống dòng trên màn hình nhỏ
          if (titleLines.length > 1 && v > 0.52) {
            col = M.mixRgb(col, PAL.ROSE_LT, 0.14);
          }
          // Gợn vân nhẹ tạo cảm giác khảm hạt thủ công
          const gr = 0.92 + 0.16 * r0.random();
          return [Math.min(1, col[0] * gr), Math.min(1, col[1] * gr), Math.min(1, col[2] * gr)];
        }
      });
      cursorY += titleBlockH + gap3;
    }

    // 4. Wish: 2 câu chúc (lấy mẫu siêu mịn để dấu tiếng Việt cực kỳ rõ nét)
    {
      const padX = 12;
      const padY = 10;
      const cw = Math.ceil(Math.min(w - 14, maxWishW + padX * 2));
      const ch = Math.ceil(wishBlockH + padY * 2);
      const oc = document.createElement('canvas');
      oc.width = cw * scale;
      oc.height = ch * scale;
      const octx = oc.getContext('2d');
      octx.scale(scale, scale);
      octx.font = wishFont;
      octx.fillStyle = '#ffffff';
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      for (let i = 0; i < wishLines.length; i++) {
        octx.fillText(wishLines[i], cw * 0.5, padY + wishLineH * (i + 0.5));
      }

      const step = dpr > 1.35 ? 1.22 : 1.10;
      sampleCanvasRegion(builder, rng, oc, cx - cw * 0.5, cursorY - padY, scale, {
        step,
        beadSize: step * 1.05,
        alphaCut: 0.20,
        centerX: cx,
        centerY: cy,
        group: 4.0,
        gloss: 0.42,
        delayBase: 0.56,
        delaySpan: 0.58,
        spreadIn: 40,
        dropIn: 30,
        burstOut: 190,
        alphaMul: 0.90,
        colorFn: (u, v, a, bev, r0) => {
          const col = M.mixRgb(PAL.IVORY, PAL.BLUSH, v * 0.22);
          const gr = 0.94 + 0.12 * r0.random();
          return [Math.min(1, col[0] * gr), Math.min(1, col[1] * gr), Math.min(1, col[2] * gr)];
        }
      });
      cursorY += wishBlockH + gap4;
    }

    // 5. Nút bấm: Mở bó hoa →
    const btnRect = {
      x: Math.round(cx - btnW * 0.5),
      y: Math.round(cursorY),
      w: btnW,
      h: btnH
    };
    addPixelButton(builder, rng, btnRect, btnLabel, cx, cy, dpr);
    cursorY += btnH + gap5;

    // 6. Subhint: nhấn nút trên hoặc phím Enter
    {
      const text = copy.subhint || 'tap anywhere for fireworks · click or press Enter';
      mCtx.font = subFont;
      const tw = mCtx.measureText(text).width;
      const pad = 10;
      const cw = Math.ceil(Math.min(w - 20, tw + pad * 2));
      const ch = Math.ceil(subSize + 12);
      const oc = document.createElement('canvas');
      oc.width = cw * scale;
      oc.height = ch * scale;
      const octx = oc.getContext('2d');
      octx.scale(scale, scale);
      octx.font = subFont;
      octx.fillStyle = '#ffffff';
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      octx.fillText(text, cw * 0.5, ch * 0.5);

      const step = dpr > 1.35 ? 1.18 : 1.05;
      sampleCanvasRegion(builder, rng, oc, cx - cw * 0.5, cursorY - 6, scale, {
        step,
        beadSize: step * 1.04,
        alphaCut: 0.22,
        centerX: cx,
        centerY: cy,
        group: 8.0,
        gloss: 0.25,
        delayBase: 1.18,
        delaySpan: 0.36,
        spreadIn: 24,
        dropIn: 18,
        burstOut: 140,
        alphaMul: 0.58,
        colorFn: () => PAL.MUTED
      });
    }

    return {
      data: builder.toTight(),
      count: builder.count,
      btnRect
    };
  }

  // ------------------------------------------------------------------
  // Shader WebGL cho intro (khớp phong cách hạt vát diamond-art của bó hoa)
  // ------------------------------------------------------------------
  const INTRO_VERT = `
    attribute vec2 aTarget;
    attribute vec2 aStart;
    attribute vec2 aExit;
    attribute vec3 aColor;
    attribute vec4 aParams; // x: size, y: delay, z: alpha, w: seed
    attribute vec3 aMeta;   // x: group, y: gloss, z: bevel

    uniform vec2 uRes;
    uniform float uDpr;
    uniform float uTime;
    uniform float uExit;      // 0..1 khi nhấn Mở bó hoa
    uniform float uHover;     // 0..1 khi hover/focus nút
    uniform vec2 uMouse;      // tọa độ con trỏ (CSS px), (-9999,-9999) nếu rời khỏi
    uniform float uInstant;   // 1 nếu prefers-reduced-motion

    varying vec3 vColor;
    varying float vAlpha;
    varying float vSeed;
    varying float vGloss;
    varying float vBevel;
    varying float vPointSize;
    varying float vIsSoft;

    float easeOutCubic(float t) {
      float f = 1.0 - t;
      return 1.0 - f * f * f;
    }

    float easeInCubic(float t) {
      return t * t * t;
    }

    vec2 toClip(vec2 px) {
      vec2 ndc = (px / uRes) * 2.0 - 1.0;
      return vec2(ndc.x, -ndc.y);
    }

    void main() {
      float size = aParams.x;
      float delay = aParams.y;
      float baseAlpha = aParams.z;
      float seed = aParams.w;
      float group = aMeta.x;
      float gloss = aMeta.y;
      float bevel = aMeta.z;

      vSeed = seed;
      vGloss = gloss;
      vBevel = bevel;
      vColor = aColor;
      vIsSoft = 0.0;

      // 1. Cụm pháo hoa pixel nhỏ ở rìa ngoài (delay = -3.0)
      if (delay < -2.5) {
        vIsSoft = 1.0;
        float phase = aExit.x;
        float period = aExit.y;
        float cycle = mod(uTime + phase, period);
        float life = cycle / 1.95;
        if (life >= 1.0 || uExit > 0.85) {
          gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          vPointSize = 0.0;
          return;
        }
        float spread = easeOutCubic(life);
        vec2 pos = aTarget + aStart * spread + vec2(0.0, life * life * 14.0);
        float fade = smoothstep(0.0, 0.14, life) * (1.0 - smoothstep(0.45, 1.0, life));
        float introFade = smoothstep(0.3, 1.2, uTime);
        float exitFade = 1.0 - uExit;
        vAlpha = baseAlpha * fade * introFade * exitFade;
        float ps = clamp(size * uDpr * (0.7 + 0.35 * (1.0 - life)), 1.4, 12.0);
        gl_PointSize = ps;
        vPointSize = ps;
        gl_Position = vec4(toClip(pos), 0.0, 1.0);
        return;
      }

      // 2. Quầng sáng dither tĩnh phía sau (delay = -2.0)
      if (delay < -1.5) {
        vIsSoft = 1.0;
        float spd = aStart.x;
        float ph = aStart.y;
        float tw = 0.55 + 0.45 * sin(uTime * spd + ph);
        float introFade = uInstant > 0.5 ? 1.0 : smoothstep(0.0, 1.1, uTime);
        float exitEase = easeInCubic(uExit);
        vec2 pos = aTarget + aExit * exitEase * 0.45;
        vAlpha = baseAlpha * tw * introFade * (1.0 - uExit);
        float ps = clamp(size * uDpr, 1.4, 10.0);
        gl_PointSize = ps;
        vPointSize = ps;
        gl_Position = vec4(toClip(pos), 0.0, 1.0);
        return;
      }

      // 3. Hạt bụi pixel trôi lên trên (delay = -1.0)
      if (delay < -0.5) {
        vIsSoft = 1.0;
        float speed = aStart.x;
        float phase = aStart.y;
        float driftAmp = aExit.x;
        float driftPh = aExit.y;
        float y = mod(aTarget.y - uTime * speed, uRes.y + 40.0) - 20.0;
        float x = aTarget.x + sin(uTime * 0.65 + driftPh) * driftAmp;
        float twBase = max(0.0001, 0.5 + 0.5 * sin(uTime * 2.1 + phase));
        float tw = 0.25 + 0.75 * pow(twBase, 2.0);
        float edgeY = smoothstep(-20.0, 60.0, y) * smoothstep(uRes.y + 20.0, uRes.y - 60.0, y);
        float introFade = uInstant > 0.5 ? 1.0 : smoothstep(0.0, 1.0, uTime);
        vAlpha = baseAlpha * tw * edgeY * introFade * (1.0 - uExit * 0.85);
        float ps = clamp(size * uDpr, 1.4, 10.0);
        gl_PointSize = ps;
        vPointSize = ps;
        gl_Position = vec4(toClip(vec2(x, y)), 0.0, 1.0);
        return;
      }

      // 4. Hạt chữ, hoa văn & nút bấm
      float dur = 0.68;
      float rawP = uInstant > 0.5 ? 1.0 : (uTime - delay) / dur;
      if (rawP <= 0.0) {
        gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
        gl_PointSize = 0.0;
        vAlpha = 0.0;
        vPointSize = 0.0;
        return;
      }

      float p = clamp(rawP, 0.0, 1.0);
      float e = easeOutCubic(p);

      vec2 target = aTarget;

      // Hiệu ứng hover/focus cho nút bấm (group 5, 6, 7)
      if (group > 4.5 && group < 7.5) {
        target.y -= uHover * 1.6;
        if (group < 5.5) {
          vColor = mix(vColor, vec3(1.0, 0.84, 0.89), uHover * 0.42);
          baseAlpha = min(1.0, baseAlpha + uHover * 0.24);
          vGloss = min(1.0, vGloss + uHover * 0.25);
        } else {
          vColor = mix(vColor, vec3(1.0, 0.98, 0.99), uHover * 0.35);
          if (group > 6.5) {
            target.x += uHover * 4.2;
          }
        }
      }

      // Nhịp thở rất nhẹ cho tiêu đề & hoa văn sau khi ráp xong
      if (uInstant < 0.5 && p >= 0.99 && uExit < 0.01) {
        if (group > 1.5 && group < 3.5) {
          target.y += sin(uTime * 1.45 + target.x * 0.012) * 0.55;
        }
      }

      // Bay vào vị trí kèm độ xoáy mềm
      vec2 pos = mix(aStart, target, e);
      float swirl = (1.0 - e) * 14.0 * sin(seed * 37.0 + p * 3.8);
      pos.x += swirl;

      // Phản hồi con trỏ cực nhẹ (đủ sinh động mà không làm khó đọc chữ)
      if (uExit < 0.05 && e > 0.92 && (group < 4.5 || group > 7.5)) {
        vec2 dm = pos - uMouse;
        float dist = length(dm);
        float rad = group > 3.5 ? 36.0 : 48.0;
        if (dist < rad && dist > 0.01) {
          float push = (1.0 - dist / rad);
          push = push * push * (group > 3.5 ? 2.4 : 4.2);
          pos += (dm / dist) * push;
          vGloss = min(1.0, vGloss + push * 0.09);
        }
      }

      // Tản hạt ra khi nhấn Mở bó hoa
      float exitLocal = clamp((uExit - seed * 0.22) / 0.78, 0.0, 1.0);
      float exitEase = easeInCubic(exitLocal);
      if (exitLocal > 0.0) {
        pos += aExit * exitEase;
        pos.x += sin(seed * 53.0 + exitLocal * 5.0) * 18.0 * exitEase;
      }

      float pop = smoothstep(0.0, 0.40, p);
      float alphaIn = smoothstep(0.0, 0.52, p);
      float alphaOut = 1.0 - smoothstep(0.18, 1.0, exitLocal);
      vAlpha = baseAlpha * alphaIn * alphaOut;

      float exitShrink = 1.0 - exitEase * 0.35;
      float ps = clamp(size * uDpr * pop * exitShrink, 1.2, 12.0);
      gl_PointSize = ps;
      vPointSize = ps;
      gl_Position = vec4(toClip(pos), 0.0, 1.0);
    }
  `;

  const INTRO_FRAG = `
    uniform float uTime;

    varying vec3 vColor;
    varying float vAlpha;
    varying float vSeed;
    varying float vGloss;
    varying float vBevel;
    varying float vPointSize;
    varying float vIsSoft;

    void main() {
      if (vAlpha < 0.015) discard;
      vec2 uv = gl_PointCoord * 2.0 - 1.0;

      if (vIsSoft > 0.5) {
        float box = max(abs(uv.x), abs(uv.y));
        float soft = 1.0 - smoothstep(0.45, 1.0, box);
        float a = vAlpha * soft;
        if (a < 0.01) discard;
        vec3 c = vColor * (0.95 + 0.30 * soft);
        gl_FragColor = vec4(c * a, a);
        return;
      }

      // Hình hạt vuông diamond-art vát góc cực mảnh
      float edge = max(abs(uv.x), abs(uv.y));
      float corner = abs(uv.x) + abs(uv.y);
      if (vPointSize > 3.2 && corner > 1.88) discard;

      // Mặt vát sáng trên-trái / tối dưới-phải (tự dịu lại khi hạt siêu nhỏ)
      float facetW = smoothstep(1.5, 4.6, vPointSize);
      float localBevel = (-uv.x - uv.y) * 0.085 * smoothstep(0.20, 0.90, edge) * facetW;
      float seam = 1.0 - (0.14 * facetW) * smoothstep(0.76, 1.0, edge);

      // Vát cạnh 2.5D của nét chữ (cho tiêu đề & hoa văn)
      vec3 col = vColor;
      col += vec3(0.18, 0.14, 0.15) * max(0.0, vBevel) * 0.72;
      col *= 1.0 - max(0.0, -vBevel) * 0.22;

      // Ánh lấp lánh tinh tế trên một số hạt ngẫu nhiên
      float spBase = max(0.0001, sin(uTime * 2.1 + vSeed * 97.3));
      float sparkle = pow(spBase, 42.0) * step(0.86, vSeed) * vGloss * 0.52;
      col += vec3(1.0, 0.96, 0.97) * sparkle;

      col = clamp((col + localBevel) * seam, vec3(0.0), vec3(1.0));
      gl_FragColor = vec4(col * vAlpha, vAlpha);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Intro shader compile error: ' + err);
    }
    return sh;
  }

  class IntroWebGLBackend {
    constructor(canvas) {
      this.canvas = canvas;
      const opts = {
        antialias: false,
        alpha: true,
        depth: false,
        premultipliedAlpha: true,
        powerPreference: 'high-performance'
      };
      this.gl =
        canvas.getContext('webgl', opts) ||
        canvas.getContext('webgl', { alpha: true }) ||
        canvas.getContext('experimental-webgl', { alpha: true });

      if (!this.gl) throw new Error('WebGL unavailable for intro');

      const gl = this.gl;
      const fragHigh =
        gl.getShaderPrecisionFormat &&
        gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      const prec = fragHigh && fragHigh.precision > 0 ? 'highp' : 'mediump';
      const header = 'precision ' + prec + ' float;\n';

      const vs = compileShader(gl, gl.VERTEX_SHADER, header + INTRO_VERT);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, header + INTRO_FRAG);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const err = gl.getProgramInfoLog(prog);
        gl.deleteProgram(prog);
        throw new Error('Intro program link error: ' + err);
      }
      this.program = prog;
      this.buffer = gl.createBuffer();
      this.count = 0;

      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      const strideBytes = STRIDE * 4;
      const bind = (name, size, offset) => {
        const loc = gl.getAttribLocation(prog, name);
        if (loc >= 0) {
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, size, gl.FLOAT, false, strideBytes, offset * 4);
        }
      };
      bind('aTarget', 2, 0);
      bind('aStart', 2, 2);
      bind('aExit', 2, 4);
      bind('aColor', 3, 6);
      bind('aParams', 4, 9);
      bind('aMeta', 3, 13);

      this.u = {
        res: gl.getUniformLocation(prog, 'uRes'),
        dpr: gl.getUniformLocation(prog, 'uDpr'),
        time: gl.getUniformLocation(prog, 'uTime'),
        exit: gl.getUniformLocation(prog, 'uExit'),
        hover: gl.getUniformLocation(prog, 'uHover'),
        mouse: gl.getUniformLocation(prog, 'uMouse'),
        instant: gl.getUniformLocation(prog, 'uInstant')
      };

      gl.clearColor(0, 0, 0, 0);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    setSize(w, h, dpr) {
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.canvas.width = Math.max(1, Math.floor(w * dpr));
      this.canvas.height = Math.max(1, Math.floor(h * dpr));
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }

    setData(scene) {
      const gl = this.gl;
      this.count = scene.count;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, scene.data, gl.STATIC_DRAW);
    }

    render(time, exitP, hover, mx, my, instant) {
      const gl = this.gl;
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (this.count <= 0) return;
      gl.useProgram(this.program);
      gl.uniform2f(this.u.res, this.w, this.h);
      gl.uniform1f(this.u.dpr, this.dpr);
      gl.uniform1f(this.u.time, time);
      gl.uniform1f(this.u.exit, exitP);
      gl.uniform1f(this.u.hover, hover);
      gl.uniform2f(this.u.mouse, mx, my);
      gl.uniform1f(this.u.instant, instant ? 1.0 : 0.0);
      gl.drawArrays(gl.POINTS, 0, this.count);
    }
  }

  // Dự phòng Canvas 2D khi máy tắt tăng tốc phần cứng / WebGL
  class IntroCanvas2DBackend {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: true });
      if (!this.ctx) throw new Error('Canvas 2D unavailable');
      this.data = null;
      this.count = 0;
      this.w = 1;
      this.h = 1;
      this.dpr = 1;
    }

    setSize(w, h, dpr) {
      this.w = w;
      this.h = h;
      this.dpr = Math.min(dpr, 1.5);
      this.canvas.width = Math.max(1, Math.floor(w * this.dpr));
      this.canvas.height = Math.max(1, Math.floor(h * this.dpr));
    }

    setData(scene) {
      this.data = scene.data;
      this.count = scene.count;
    }

    render(time, exitP, hover, mx, my, instant) {
      const ctx = this.ctx;
      const w = this.w;
      const h = this.h;
      const dpr = this.dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!this.data || this.count <= 0) return;

      const d = this.data;
      const n = this.count;
      const strideStep = n > 28000 ? 2 : 1;
      const sizeBoost = strideStep > 1 ? 1.32 : 1.0;

      for (let i = 0; i < n; i += strideStep) {
        const o = i * STRIDE;
        const delay = d[o + 10];
        const baseA = d[o + 11];
        const seed = d[o + 12];
        const group = d[o + 13];
        let x, y, a;
        let sz = d[o + 9] * sizeBoost;

        if (delay < -2.5) {
          const cycle = (time + d[o + 4]) % d[o + 5];
          const life = cycle / 1.95;
          if (life >= 1 || exitP > 0.85) continue;
          const sp = 1 - Math.pow(1 - life, 3);
          x = d[o] + d[o + 2] * sp;
          y = d[o + 1] + d[o + 3] * sp + life * life * 14;
          a = baseA * M.smoothstep(0, 0.14, life) * (1 - M.smoothstep(0.45, 1, life)) * (1 - exitP);
        } else if (delay < -1.5) {
          const tw = 0.55 + 0.45 * Math.sin(time * d[o + 2] + d[o + 3]);
          x = d[o];
          y = d[o + 1];
          a = baseA * tw * (1 - exitP);
        } else if (delay < -0.5) {
          y = ((((d[o + 1] - time * d[o + 2]) % (h + 40)) + (h + 40)) % (h + 40)) - 20;
          x = d[o] + Math.sin(time * 0.65 + d[o + 5]) * d[o + 4];
          a = baseA * (0.4 + 0.6 * Math.sin(time * 2.1 + d[o + 3]) * 0.5) * (1 - exitP * 0.85);
        } else {
          const rawP = instant ? 1 : (time - delay) / 0.68;
          if (rawP <= 0) continue;
          const p = rawP > 1 ? 1 : rawP;
          const e = 1 - Math.pow(1 - p, 3);
          let tx = d[o];
          let ty = d[o + 1];
          if (group > 4.5 && group < 7.5) {
            ty -= hover * 1.6;
            if (group > 6.5) tx += hover * 4.2;
          }
          x = d[o + 2] + (tx - d[o + 2]) * e + (1 - e) * 14 * Math.sin(seed * 37 + p * 3.8);
          y = d[o + 3] + (ty - d[o + 3]) * e;
          const el = M.clamp((exitP - seed * 0.22) / 0.78, 0, 1);
          const ee = el * el * el;
          if (el > 0) {
            x += d[o + 4] * ee;
            y += d[o + 5] * ee;
          }
          a = baseA * M.smoothstep(0, 0.5, p) * (1 - M.smoothstep(0.18, 1, el));
          if (group > 4.5 && group < 5.5) a = Math.min(1, a + hover * 0.22);
        }

        if (a < 0.03) continue;
        const r8 = (d[o + 6] * 255) | 0;
        const g8 = (d[o + 7] * 255) | 0;
        const b8 = (d[o + 8] * 255) | 0;
        ctx.fillStyle = 'rgba(' + r8 + ',' + g8 + ',' + b8 + ',' + a.toFixed(2) + ')';
        ctx.fillRect(x - sz * 0.5, y - sz * 0.5, sz, sz);
      }
    }
  }

  class PixelIntro {
    constructor(overlayEl, canvasEl, btnEl) {
      this.overlay = overlayEl;
      this.canvas = canvasEl;
      this.btnEl = btnEl;

      this.reducedMotion =
        window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.time = 0;
      this.exiting = false;
      this.exitProgress = 0;
      this.active = true;
      this.hoverTarget = 0;
      this.hover = 0;
      this.mouseX = -9999;
      this.mouseY = -9999;
      this.w = 0;
      this.h = 0;
      this.dpr = 1;
      this.btnRect = { x: 0, y: 0, w: 180, h: 44 };
      this.onExitComplete = null;
      this.buttonLabel = 'Open bouquet';

      this.copy = this._readCopy();
      this._initBackend();
      this._bindEvents();
      this.rebuild(true);

      // Tự dựng lại khi Google Fonts (Inter / JetBrains Mono) tải xong để nét chữ chuẩn nhất
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
          if (this.overlay) {
            this.rebuild(false);
          }
        });
      }
    }

    _readCopy() {
      const getText = (id, fallback) => {
        const el = document.getElementById(id);
        return el ? el.textContent.replace(/\s+/g, ' ').trim() : fallback;
      };
      const labelEl = document.getElementById('btn-enter-label');
      if (labelEl && labelEl.textContent.trim()) {
        this.buttonLabel = labelEl.textContent.trim();
      }
      return {
        kicker: getText('intro-kicker', 'fyltwjns.dev · 2027'),
        title: getText('intro-title', 'Happy New Year, tôm!'),
        wish: getText(
          'intro-wish',
          'Wishing you a 2027 filled with good health, peace, and endless joy. May every dream and plan ahead bloom gently into something wonderful!'
        ),
        subhint: getText('intro-subhint', 'tap anywhere for fireworks · click or press Enter'),
        buttonLabel: this.buttonLabel
      };
    }

    _initBackend() {
      try {
        this.backend = new IntroWebGLBackend(this.canvas);
      } catch (err) {
        console.warn('Intro WebGL không khả dụng, dùng Canvas 2D:', err);
        const fresh = this.canvas.cloneNode(false);
        this.canvas.parentNode.replaceChild(fresh, this.canvas);
        this.canvas = fresh;
        this.backend = new IntroCanvas2DBackend(this.canvas);
      }
    }

    _bindEvents() {
      this.overlay.addEventListener('pointermove', (e) => {
        if (!this.active || this.exiting) return;
        const rect = this.overlay.getBoundingClientRect();
        this.mouseX = e.clientX - rect.left;
        this.mouseY = e.clientY - rect.top;
      });
      this.overlay.addEventListener('pointerleave', () => {
        this.mouseX = -9999;
        this.mouseY = -9999;
        this.hoverTarget = 0;
      });

      if (this.btnEl) {
        this.btnEl.addEventListener('pointerenter', () => { this.hoverTarget = 1; });
        this.btnEl.addEventListener('pointerleave', () => { this.hoverTarget = 0; });
        this.btnEl.addEventListener('focus', () => { this.hoverTarget = 1; });
        this.btnEl.addEventListener('blur', () => { this.hoverTarget = 0; });
      }
    }

    _syncButtonHitbox() {
      if (!this.btnEl) return;
      const r = this.btnRect;
      this.btnEl.style.left = r.x + 'px';
      this.btnEl.style.top = r.y + 'px';
      this.btnEl.style.width = r.w + 'px';
      this.btnEl.style.height = r.h + 'px';
    }

    setButtonLabel(label) {
      if (this.buttonLabel === label) return;
      this.buttonLabel = label;
      this.copy.buttonLabel = label;
      const labelEl = document.getElementById('btn-enter-label');
      if (labelEl) labelEl.textContent = label;
      if (this.btnEl) this.btnEl.setAttribute('aria-label', label);
      this.rebuild(false);
    }

    rebuild(resetTime) {
      const rect = this.overlay.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || window.innerWidth));
      const h = Math.max(420, Math.round(rect.height || window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.backend.setSize(w, h, dpr);

      const scene = buildIntroScene(w, h, dpr, this.copy);
      this.backend.setData(scene);
      this.btnRect = scene.btnRect;
      this._syncButtonHitbox();

      if (resetTime) {
        this.time = this.reducedMotion ? 3.0 : 0;
      }
    }

    resize() {
      const rect = this.overlay.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || window.innerWidth));
      const h = Math.max(420, Math.round(rect.height || window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (Math.abs(w - this.w) >= 2 || Math.abs(h - this.h) >= 2 || dpr !== this.dpr) {
        this.rebuild(false);
      }
    }

    startExit(onComplete) {
      if (this.exiting) return;
      this.exiting = true;
      this.exitProgress = 0;
      this.hoverTarget = 0;
      this.onExitComplete = onComplete || null;
      this.overlay.classList.add('is-exiting');
    }

    replay() {
      this.exiting = false;
      this.exitProgress = 0;
      this.hover = 0;
      this.hoverTarget = 0;
      this.time = this.reducedMotion ? 3.0 : 0;
      this.active = true;
      this.overlay.classList.remove('is-exiting');
      this.overlay.classList.remove('is-hidden');
      this.resize();
    }

    updateAndRender(dt) {
      if (!this.active) return;
      this.time += dt;
      this.hover = M.lerp(this.hover, this.hoverTarget, 1 - Math.exp(-12 * dt));

      if (this.exiting) {
        const exitDur = this.reducedMotion ? 0.35 : 0.92;
        this.exitProgress = Math.min(1, this.exitProgress + dt / exitDur);
        if (this.exitProgress >= 1) {
          this.active = false;
          this.exiting = false;
          this.overlay.classList.add('is-hidden');
          if (this.onExitComplete) {
            const cb = this.onExitComplete;
            this.onExitComplete = null;
            cb();
          }
          return;
        }
      }

      this.backend.render(
        this.time,
        this.exitProgress,
        this.hover,
        this.mouseX,
        this.mouseY,
        this.reducedMotion
      );
    }
  }

  NS.IntroPixel = { PixelIntro };
})();
