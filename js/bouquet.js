(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});
  const M = NS.Math;

  // Các mức mật độ pixel (HD / UHD / MAX gấp 5 lần bản v2; thêm LITE dự phòng cho máy yếu)
  const QUALITY_PRESETS = {
    lite: { label: 'LITE', density: 1.245, fwScale: 0.38 },
    hd:   { label: 'HD',   density: 2.151, fwScale: 0.68 },
    uhd:  { label: 'UHD',  density: 2.784, fwScale: 1.00 },
    max:  { label: 'MAX',  density: 3.542, fwScale: 1.20 }
  };

  // Định dạng đỉnh nén 36 byte/hạt (nhẹ hơn 2,44 lần so với 88 byte Float32)
  // Layout:
  //   0..5   : posClosed  (3 x Int16, norm * 3.2)
  //   6..11  : posOpen    (3 x Int16, norm * 3.2)
  //   12..17 : posStart   (3 x Int16, norm * 3.8)
  //   18..21 : delaySize  (2 x Int16: delay * 4.0, size * 0.16)
  //   22..23 : seedGloss  (2 x Uint8: seed, gloss)
  //   24..26 : normClosed (3 x Int8, norm) + byte 27 pad
  //   28..30 : normOpen   (3 x Int8, norm) + byte 31 pad
  //   32..34 : color      (3 x Uint8 RGB)  + byte 35 pad
  const STRIDE_BYTES = 36;
  const POS_SCALE = 3.2;
  const START_SCALE = 3.8;
  const DELAY_SCALE = 4.0;
  const SIZE_SCALE = 0.16;

  const INV_POS = 32767 / POS_SCALE;
  const INV_START = 32767 / START_SCALE;
  const INV_DELAY = 32767 / DELAY_SCALE;
  const INV_SIZE = 32767 / SIZE_SCALE;

  // Bảng màu hài hòa bám sát video: giấy kraft nâu-taupe ấm có ánh hồng nhẹ,
  // lá xanh ô-liu trầm, ruy-băng hồng đất dịu và tulip hồng san hô viền kem ấm.
  const PALETTE = {
    PETAL_BASE:  [238 / 255, 204 / 255, 190 / 255],
    PETAL_RIM:   [252 / 255, 236 / 255, 232 / 255],
    PETAL_PALE:  [252 / 255, 202 / 255, 208 / 255],
    PETAL_CORAL: [240 / 255, 124 / 255, 140 / 255],
    PETAL_PINK:  [218 / 255, 68 / 255, 98 / 255],
    PETAL_DEEP:  [116 / 255, 16 / 255, 40 / 255],
    PETAL_CORE:  [64 / 255, 8 / 255, 24 / 255],

    ANTHER_DARK: [62 / 255, 22 / 255, 34 / 255],
    ANTHER_GOLD: [244 / 255, 204 / 255, 92 / 255],
    PISTIL_BASE: [152 / 255, 186 / 255, 96 / 255],
    PISTIL_TIP:  [212 / 255, 230 / 255, 146 / 255],

    STEM_DARK:   [28 / 255, 42 / 255, 22 / 255],
    STEM_MID:    [56 / 255, 82 / 255, 42 / 255],

    LEAF_DARK:   [22 / 255, 36 / 255, 20 / 255],
    LEAF_MID:    [50 / 255, 76 / 255, 40 / 255],
    LEAF_LIGHT:  [92 / 255, 124 / 255, 68 / 255],
    LEAF_EDGE:   [118 / 255, 148 / 255, 88 / 255],

    PAPER_SHADOW:     [48 / 255, 32 / 255, 26 / 255],
    PAPER_DARK:       [88 / 255, 64 / 255, 50 / 255],
    PAPER_MID:        [140 / 255, 108 / 255, 84 / 255],
    PAPER_LIGHT:      [182 / 255, 148 / 255, 120 / 255],
    PAPER_CREAM:      [208 / 255, 178 / 255, 150 / 255],
    PAPER_INNER_DARK: [46 / 255, 28 / 255, 26 / 255],
    PAPER_INNER_MID:  [132 / 255, 98 / 255, 86 / 255],
    ROSE_BOUNCE:      [216 / 255, 114 / 255, 130 / 255],

    RIBBON_DARK: [100 / 255, 46 / 255, 58 / 255],
    RIBBON_MID:  [172 / 255, 100 / 255, 114 / 255],
    RIBBON_LIGHT:[218 / 255, 156 / 255, 168 / 255],
    RIBBON_EDGE: [240 / 255, 202 / 255, 210 / 255]
  };

  const TULIP_KNOTS = [0.0, 0.14, 0.42, 0.75, 1.0];
  const TULIP_CLOSED = [0.04, 0.25, 0.35, 0.24, 0.05];
  const TULIP_OPEN_DELTA = [0.02, 0.13, 0.22, 0.25, 0.24];

  function seg(base, density, minVal) {
    return Math.max(minVal, Math.round(base * density));
  }

  function packI16(v) {
    return v > 32767 ? 32767 : v < -32767 ? -32767 : (v | 0);
  }

  function packI8(v) {
    const x = v * 127;
    return x > 127 ? 127 : x < -127 ? -127 : (x | 0);
  }

  function packU8(v) {
    const x = v * 255;
    return x > 255 ? 255 : x < 0 ? 0 : (x | 0);
  }

  class PackedBeadBuilder {
    constructor(initialCapacity) {
      this.cap = initialCapacity;
      this.count = 0;
      this.buffer = new ArrayBuffer(initialCapacity * STRIDE_BYTES);
      this.i16 = new Int16Array(this.buffer);
      this.i8 = new Int8Array(this.buffer);
      this.u8 = new Uint8Array(this.buffer);
    }

    _grow() {
      const nextCap = Math.floor(this.cap * 1.28) + 4096;
      const nextBuf = new ArrayBuffer(nextCap * STRIDE_BYTES);
      new Uint8Array(nextBuf).set(this.u8);
      this.cap = nextCap;
      this.buffer = nextBuf;
      this.i16 = new Int16Array(nextBuf);
      this.i8 = new Int8Array(nextBuf);
      this.u8 = new Uint8Array(nextBuf);
    }

    push(pcx, pcy, pcz, pox, poy, poz, psx, psy, psz, ncx, ncy, ncz, nox, noy, noz, r, g, b, size, delay, gloss, seed) {
      if (this.count >= this.cap) this._grow();
      const idx = this.count++;
      const o16 = idx * 18;
      const o8 = idx * 36;
      const i16 = this.i16;
      const i8 = this.i8;
      const u8 = this.u8;

      i16[o16]     = packI16(pcx * INV_POS);
      i16[o16 + 1] = packI16(pcy * INV_POS);
      i16[o16 + 2] = packI16(pcz * INV_POS);

      i16[o16 + 3] = packI16(pox * INV_POS);
      i16[o16 + 4] = packI16(poy * INV_POS);
      i16[o16 + 5] = packI16(poz * INV_POS);

      i16[o16 + 6] = packI16(psx * INV_START);
      i16[o16 + 7] = packI16(psy * INV_START);
      i16[o16 + 8] = packI16(psz * INV_START);

      i16[o16 + 9]  = packI16(delay * INV_DELAY);
      i16[o16 + 10] = packI16(size * INV_SIZE);

      u8[o8 + 22] = packU8(seed);
      u8[o8 + 23] = packU8(gloss);

      i8[o8 + 24] = packI8(ncx);
      i8[o8 + 25] = packI8(ncy);
      i8[o8 + 26] = packI8(ncz);

      i8[o8 + 28] = packI8(nox);
      i8[o8 + 29] = packI8(noy);
      i8[o8 + 30] = packI8(noz);

      u8[o8 + 32] = packU8(r);
      u8[o8 + 33] = packU8(g);
      u8[o8 + 34] = packU8(b);
    }

    toTightUint8View() {
      return new Uint8Array(this.buffer, 0, this.count * STRIDE_BYTES);
    }
  }

  // Thêm một ống cong (thân hoa, cuống nhị, nhụy hoa)
  function addTube(builder, rng, pts, rStart, rEnd, radialSegs, colA, colB, opts) {
    const steps = pts.length;
    const size = opts.size || 0.01;
    const gloss = opts.gloss || 0.18;
    const delayBase = opts.delayBase || 0.4;
    const delaySpan = opts.delaySpan || 0.9;
    const bulgeTip = opts.bulgeTip || 0;
    const speckleCol = opts.speckleCol || null;

    for (let i = 0; i < steps; i++) {
      const t = steps > 1 ? i / (steps - 1) : 0;
      const p = pts[i];
      const pPrev = pts[Math.max(0, i - 1)];
      const pNext = pts[Math.min(steps - 1, i + 1)];
      const tangent = M.vNorm(M.vSub(pNext, pPrev));
      const frame = M.flowerFrame(tangent, 0);
      const bulge = bulgeTip > 0 ? Math.sin(M.clamp((t - 0.50) / 0.50, 0, 1) * Math.PI) * bulgeTip : 0;
      const rad = M.lerp(rStart, rEnd, t) + bulge;

      const cr0 = colA[0] + (colB[0] - colA[0]) * t;
      const cg0 = colA[1] + (colB[1] - colA[1]) * t;
      const cb0 = colA[2] + (colB[2] - colA[2]) * t;

      for (let j = 0; j < radialSegs; j++) {
        const ang = (M.TAU * j) / radialSegs + (i % 2) * (Math.PI / radialSegs);
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const nx = frame.right[0] * ca + frame.fwd[0] * sa;
        const ny = frame.right[1] * ca + frame.fwd[1] * sa;
        const nz = frame.right[2] * ca + frame.fwd[2] * sa;
        const px = p[0] + nx * rad;
        const py = p[1] + ny * rad;
        const pz = p[2] + nz * rad;

        const shade = 0.88 + 0.22 * rng.random();
        let r = cr0 * shade;
        let g = cg0 * shade;
        let b = cb0 * shade;

        if (speckleCol && t > 0.56 && rng.random() > 0.52) {
          const sp = rng.uniform(0.48, 0.96);
          r += (speckleCol[0] - r) * sp;
          g += (speckleCol[1] - g) * sp;
          b += (speckleCol[2] - b) * sp;
        }

        const ja = rng.uniform(0, M.TAU);
        const jr = rng.uniform(0.03, 0.20);
        const delay = delayBase + t * delaySpan + rng.uniform(0, 0.14);

        builder.push(
          px, py, pz, px, py, pz,
          px + Math.cos(ja) * jr, py - rng.uniform(0.04, 0.30), pz + Math.sin(ja) * jr,
          nx, ny, nz, nx, ny, nz,
          r, g, b,
          size, delay, gloss, rng.random()
        );
      }
    }
  }

  // Thêm 1 bông hoa tulip siêu chi tiết (gân cánh 3 tầng, mép gợn sóng vi mô, 6-10 giọt sương, nhụy 3 thùy)
  function addTulip(builder, rng, base, axis, scale, tulipIndex, totalTulips, density, invDensity, waistY) {
    const TULIP_HEIGHT = 0.68 * scale;
    const TULIP_WIDTH = 0.43 * scale;

    const deep = rng.uniform(0.86, 1.18);
    const loose = rng.uniform(0.26, 0.46);
    const tintShift = rng.uniform(-0.055, 0.065);
    const frame = M.flowerFrame(axis, rng.uniform(0, M.TAU));

    const fx0 = frame.right[0], fx1 = frame.right[1], fx2 = frame.right[2];
    const fy0 = frame.up[0],    fy1 = frame.up[1],    fy2 = frame.up[2];
    const fz0 = frame.fwd[0],   fz1 = frame.fwd[1],   fz2 = frame.fwd[2];
    const bx = base[0], by = base[1], bz = base[2];

    const opened = TULIP_CLOSED.map((c, idx) => c + loose * TULIP_OPEN_DELTA[idx]);

    const nS = seg(52, density, 32);
    const nU = seg(34, density, 22);
    const sVals = M.linspace(0, 1, nS);
    const uVals = M.linspace(-1, 1, nU);

    const cPaleR  = M.clamp(PALETTE.PETAL_PALE[0] + tintShift * 0.25, 0, 1);
    const cPaleG  = M.clamp(PALETTE.PETAL_PALE[1] - tintShift * 0.45, 0, 1);
    const cPaleB  = M.clamp(PALETTE.PETAL_PALE[2] - tintShift * 0.30, 0, 1);

    const cCoralR = M.clamp(PALETTE.PETAL_CORAL[0] + tintShift * 0.40, 0, 1);
    const cCoralG = M.clamp(PALETTE.PETAL_CORAL[1] - tintShift * 0.45, 0, 1);
    const cCoralB = M.clamp(PALETTE.PETAL_CORAL[2] - tintShift * 0.25, 0, 1);

    const cPinkR  = M.clamp(PALETTE.PETAL_PINK[0] + tintShift * 0.45, 0, 1);
    const cPinkG  = M.clamp(PALETTE.PETAL_PINK[1] - tintShift * 0.40, 0, 1);
    const cPinkB  = M.clamp(PALETTE.PETAL_PINK[2] - tintShift * 0.18, 0, 1);

    const deepScale = 0.90 + rng.uniform(0, 0.18);
    const cDeepR = PALETTE.PETAL_DEEP[0] * deepScale;
    const cDeepG = PALETTE.PETAL_DEEP[1] * deepScale;
    const cDeepB = PALETTE.PETAL_DEEP[2] * deepScale;

    const cRim = PALETTE.PETAL_RIM;
    const cBase = PALETTE.PETAL_BASE;
    const cCore = PALETTE.PETAL_CORE;

    const bloomDelayBase = 1.38 + (tulipIndex / totalTulips) * 0.92;
    const deg56 = M.degToRad(56);

    const polyClosed = new Float32Array(nS);
    const polyOpen = new Float32Array(nS);
    const outlineArr = new Float32Array(nS);
    const sinPiS = new Float32Array(nS);
    for (let i = 0; i < nS; i++) {
      const s = sVals[i];
      const s6 = s * s * s * s * s * s;
      polyClosed[i] = M.evalLagrange(TULIP_KNOTS, TULIP_CLOSED, s) * TULIP_WIDTH;
      polyOpen[i] = M.evalLagrange(TULIP_KNOTS, opened, s) * TULIP_WIDTH;
      outlineArr[i] =
        Math.pow(Math.max(0, Math.sin(Math.PI * (0.15 + 0.82 * s))), 0.84) *
        Math.pow(Math.max(0, 1 - s6), 0.54);
      sinPiS[i] = Math.sin(Math.PI * s);
    }

    const gridClosed = new Float32Array(nS * nU * 3);
    const gridOpen = new Float32Array(nS * nU * 3);
    const cosUArr = new Float32Array(nU);
    const expUArr = new Float32Array(nU);
    for (let j = 0; j < nU; j++) {
      const u = uVals[j];
      cosUArr[j] = Math.cos(u);
      expUArr[j] = 0.028 * Math.exp(-(u * u) / 0.19);
    }

    for (let petal = 0; petal < 6; petal++) {
      const outer = (petal & 1) === 0;
      const turn = rng.uniform(-0.10, 0.10);
      const tall = rng.uniform(0.93, 1.07);
      const lean = rng.uniform(-0.03, 0.055);
      const wave = rng.uniform(0, M.TAU);
      const baseAngle = (M.TAU * petal) / 6 + turn;
      const layerMul = outer ? 1.10 : 0.86;
      const heightMul = outer ? 0.98 : 1.05;

      // Dựng 2 trạng thái lưới đóng & nở
      for (let i = 0; i < nS; i++) {
        const s = sVals[i];
        const s2 = s * s;
        const s5 = s2 * s2 * s;
        const s6 = s5 * s;
        const outline = outlineArr[i];
        const sps = sinPiS[i];
        const pC = polyClosed[i];
        const pO = polyOpen[i];
        const hC = TULIP_HEIGHT * tall * s * heightMul;
        const hO = hC - 0.026 * loose * s6 * scale;
        const rimCurl = s > 0.72 ? (s - 0.72) * (s - 0.72) * 0.088 * scale : 0;
        const spsScale = sps * scale;
        const leanTerm = lean * loose * s2 * spsScale;
        const rufC = 0.14 * s5 * scale;
        const rufO = loose * 0.78 * s5 * scale;
        const curlO = outer ? rimCurl : rimCurl * 0.40;
        const rowOff = i * nU;

        for (let j = 0; j < nU; j++) {
          const u = uVals[j];
          const u2 = u * u;
          const au = u < 0 ? -u : u;
          const angle = baseAngle + deg56 * outline * u;
          const ca = Math.cos(angle);
          const sa = Math.sin(angle);

          const widthTerm = layerMul + 0.055 * u2 * (1 - 0.35 * s);
          const cupMid = (expUArr[j] * 0.72 + 0.014 * cosUArr[j]) * spsScale;
          // Gợn sóng 3 tầng ở mép cánh trên
          const microRuffle =
            (0.012 * Math.sin(5 * u + wave) +
             0.0045 * Math.sin(11 * u - wave * 1.4) +
             0.0018 * Math.sin(23 * u + wave * 2.1)) *
            au * (1 - u2 * 0.62);

          const rC = pC * widthTerm + cupMid + microRuffle * rufC;
          const rO = pO * widthTerm + cupMid + leanTerm + microRuffle * rufO + curlO;

          const idx = (rowOff + j) * 3;
          const lxc = rC * ca, lzc = rC * sa;
          const pc = clampInsideWrapper(
            bx + fx0 * lxc + fy0 * hC + fz0 * lzc,
            by + fx1 * lxc + fy1 * hC + fz1 * lzc,
            bz + fx2 * lxc + fy2 * hC + fz2 * lzc,
            waistY, 0.018
          );
          gridClosed[idx]     = pc[0];
          gridClosed[idx + 1] = pc[1];
          gridClosed[idx + 2] = pc[2];

          const lxo = rO * ca, lzo = rO * sa;
          const po = clampInsideWrapper(
            bx + fx0 * lxo + fy0 * hO + fz0 * lzo,
            by + fx1 * lxo + fy1 * hO + fz1 * lzo,
            bz + fx2 * lxo + fy2 * hO + fz2 * lzo,
            waistY, 0.018
          );
          gridOpen[idx]     = po[0];
          gridOpen[idx + 1] = po[1];
          gridOpen[idx + 2] = po[2];
        }
      }

      const normClosed = M.computeSheetNormals(gridClosed, nS, nU);
      const normOpen = M.computeSheetNormals(gridOpen, nS, nU);

      // 6–10 giọt sương đa kích cỡ trên cánh ngoài (2–3 trên cánh trong)
      const dews = [];
      const dewCount = outer ? 6 + ((rng.random() * 5) | 0) : 1 + ((rng.random() * 2) | 0);
      for (let d = 0; d < dewCount; d++) {
        dews.push(
          rng.uniform(0.22, 0.89),
          rng.uniform(-0.74, 0.74),
          1.0 / rng.uniform(0.016, 0.044)
        );
      }
      const dewLen = dews.length;

      for (let i = 0; i < nS; i++) {
        const s = sVals[i];
        const sps = sinPiS[i];
        const smTop55 = M.smoothstep(0.55, 1.0, s);
        const smTop60 = M.smoothstep(1.0, 0.60, s);
        const smHeartS = M.smoothstep(0.98, 0.40, s);
        const smPaleS = M.smoothstep(0.95, 0.10, s);
        const smBase = 0.84 * M.smoothstep(0.22, 0.02, s);
        const smCoreAO = M.smoothstep(0.28, 0.0, s);
        const tipRim = M.smoothstep(0.84, 1.0, s);
        const tipGlow = M.smoothstep(0.66, 0.98, s);
        const smMidS = M.smoothstep(0.12, 0.72, s) * deep * 0.68;
        const smStreakS = M.smoothstep(0.35, 0.95, s);
        const smInnerS = M.smoothstep(0.18, 0.82, s);

        const beadSize = (0.0122 + 0.0074 * sps + 0.0018 * tipGlow) * scale * invDensity * 1.24;
        const invHeartDenom = 1.0 / (0.48 - 0.22 * s);
        const veinFreq1 = 18 * (1 - 0.20 * s);
        const veinFreq2 = 44 * (1 - 0.18 * s);
        const veinFreq3 = 92 * (1 - 0.15 * s);
        const veinPhase = 0.55 * Math.sin(5 * s + wave);
        const sin17 = 0.76 + 0.075 * Math.sin(17 * s + wave);
        const borderAmp = 0.055 * smTop55;
        const baseDelayRow = bloomDelayBase + (outer ? 0.14 : 0.0) + s * 0.56;
        const spreadR = 0.24 + 0.22 * s;
        const dropR = 0.30 + 0.22 * s;
        const rowOff = i * nU;

        for (let j = 0; j < nU; j++) {
          const u = uVals[j];
          const au = u < 0 ? -u : u;
          const su = u < 0 ? -1 : 1;

          const border = sin17 + borderAmp * Math.sin(31 * s + 2 * wave + su * 0.38);
          const flame = M.smoothstep(border - 0.22, border + 0.22, au);
          const edgeRim = M.smoothstep(0.76, 0.99, au) * (0.45 + 0.55 * smTop55);

          const fMix = M.clamp((1 - flame * (0.62 + 0.38 * smTop60)) * 0.85, 0, 1);
          let r = cPaleR + (cCoralR - cPaleR) * fMix;
          let g = cPaleG + (cCoralG - cPaleG) * fMix;
          let b = cPaleB + (cCoralB - cPaleB) * fMix;

          const pMix = M.clamp((0.48 + 0.52 * (1 - edgeRim)) * smMidS, 0, 0.88);
          r += (cPinkR - r) * pMix;
          g += (cPinkG - g) * pMix;
          b += (cPinkB - b) * pMix;

          const hu = u * invHeartDenom;
          const heart = Math.exp(-hu * hu) * smHeartS;
          const hMix = M.clamp((0.76 * heart * deep + 0.36 * (1 - flame) * (1 - s)) * deep, 0, 0.94);
          r += (cDeepR - r) * hMix;
          g += (cDeepG - g) * hMix;
          b += (cDeepB - b) * hMix;

          // Hệ gân cánh 3 tầng (gân chính + gân phụ + gân tơ siêu mảnh)
          const v1 = 0.5 + 0.5 * Math.cos(u * veinFreq1 + veinPhase);
          const v2 = 0.5 + 0.5 * Math.cos(u * veinFreq2 - veinPhase * 1.6);
          const v3 = 0.5 + 0.5 * Math.cos(u * veinFreq3 + veinPhase * 2.3);
          const v1_3 = v1 * v1 * v1;
          const veinDark = (v1_3 * 0.27 + v2 * v2 * 0.11 + v3 * 0.055) * (0.45 + 0.55 * (1 - edgeRim));
          r += (cDeepR - r) * veinDark;
          g += (cDeepG - g) * veinDark;
          b += (cDeepB - b) * veinDark;

          const pu = u * 14.7058;
          const paleLine = 0.38 * Math.exp(-pu * pu) * smPaleS;
          const streakLight = (v1_3 * v1 * 0.16 + v2 * v2 * 0.05) * smStreakS;
          const plMix = M.clamp(paleLine + streakLight, 0, 0.56);
          r += (cPaleR - r) * plMix;
          g += (cPaleG - g) * plMix;
          b += (cPaleB - b) * plMix;

          // Viền mép cánh và chóp cánh sáng kem sắc nét
          const rimMix = M.clamp(edgeRim * 0.74 + tipRim * 0.70 + tipGlow * flame * 0.26, 0, 0.90);
          r += (cRim[0] - r) * rimMix;
          g += (cRim[1] - g) * rimMix;
          b += (cRim[2] - b) * rimMix;

          // Gốc cánh ấm kem sáng + bóng đổ AO sâu ở đáy nụ
          r += (cBase[0] - r) * smBase;
          g += (cBase[1] - g) * smBase;
          b += (cBase[2] - b) * smBase;

          const coreShade = smCoreAO * (outer ? 0.32 : 0.64);
          r += (cCore[0] - r) * coreShade;
          g += (cCore[1] - g) * coreShade;
          b += (cCore[2] - b) * coreShade;

          if (!outer) {
            const innerMul = 0.85 + 0.17 * M.smoothstep(0.32, 0.94, au) * smInnerS;
            r *= innerMul; g *= innerMul; b *= innerMul;
          }

          let gloss = 0.34 + 0.14 * s;
          for (let d = 0; d < dewLen; d += 3) {
            const ds = (s - dews[d]) * 1.15 * dews[d + 2];
            if (ds > 1.4 || ds < -1.4) continue;
            const du = (u - dews[d + 1]) * 0.68 * dews[d + 2];
            const dist2 = ds * ds + du * du;
            if (dist2 < 1.85) {
              if (dist2 > 0.92 && ds < 0.16) {
                const dark = 1 - 0.36 * ((1.85 - dist2) * 1.075);
                r *= dark; g *= dark; b *= dark;
              } else {
                const body = Math.exp(-dist2 * 1.9);
                const g1 = Math.exp(-((ds - 0.28) * (ds - 0.28) + (du + 0.26) * (du + 0.26)) * 7.2);
                const g2 = Math.exp(-((ds + 0.22) * (ds + 0.22) + (du - 0.24) * (du - 0.24)) * 12.0) * 0.45;
                const mixW = M.clamp(0.68 * body + 0.58 * g1 + g2, 0, 0.98);
                r += (1.0 - r) * mixW;
                g += (0.985 - g) * mixW;
                b += (0.995 - b) * mixW;
                if (gloss < 0.97) gloss = 0.97;
              }
            }
          }

          const idx = (rowOff + j) * 3;
          const pcx = gridClosed[idx], pcy = gridClosed[idx + 1], pcz = gridClosed[idx + 2];
          const pox = gridOpen[idx], poy = gridOpen[idx + 1], poz = gridOpen[idx + 2];

          // Bóng đổ tiếp xúc mềm khi cánh hoa lồng sát thành giấy gói kraft
          const pInfo = wrapperOcclusion(pox, poy, poz, waistY);
          if (pInfo > 0.001) {
            const occ = 1.0 - pInfo * 0.42;
            r = r * occ + PALETTE.PAPER_SHADOW[0] * (pInfo * 0.14);
            g = g * occ + PALETTE.PAPER_SHADOW[1] * (pInfo * 0.14);
            b = b * occ + PALETTE.PAPER_SHADOW[2] * (pInfo * 0.14);
          }

          const grain = 0.92 + 0.16 * rng.random();
          r *= grain; g *= grain; b *= grain;

          const ja = rng.random() * M.TAU;
          const jr = 0.04 + rng.random() * spreadR;
          const delay = baseDelayRow + au * 0.11 + rng.random() * 0.12;

          builder.push(
            pcx, pcy, pcz, pox, poy, poz,
            pcx + Math.cos(ja) * jr, pcy - (0.05 + rng.random() * dropR), pcz + Math.sin(ja) * jr,
            normClosed[idx], normClosed[idx + 1], normClosed[idx + 2],
            normOpen[idx], normOpen[idx + 1], normOpen[idx + 2],
            r, g, b,
            beadSize, delay, gloss, rng.random()
          );
        }
      }
    }

    // 6 nhị hoa (bao phấn sẫm phủ hạt phấn vàng) + 1 nhụy giữa + chóp đầu nhụy 3 thùy
    const stSteps = seg(14, density, 9);
    const stRadSeg = seg(8, density, 5);
    for (let j = 0; j < 7; j++) {
      const isPistil = j === 6;
      const radOut = isPistil ? 0.0 : 0.068 * scale;
      const ang = (M.TAU * j) / 6 + (isPistil ? 0 : 0.18);
      const h = (isPistil ? 0.46 : 0.42) * TULIP_HEIGHT;
      const pts = [];
      for (let k = 0; k < stSteps; k++) {
        const t = k / (stSteps - 1);
        const flareR = radOut * (0.28 + 0.88 * Math.sin(t * Math.PI * 0.72));
        pts.push(M.toWorld(frame, Math.cos(ang) * flareR, h * (0.08 + 0.92 * t), Math.sin(ang) * flareR, base));
      }
      addTube(
        builder, rng, pts,
        (isPistil ? 0.017 : 0.0085) * scale,
        (isPistil ? 0.028 : 0.017) * scale,
        stRadSeg,
        isPistil ? PALETTE.PISTIL_BASE : PALETTE.ANTHER_DARK,
        isPistil ? PALETTE.PISTIL_TIP : PALETTE.ANTHER_DARK,
        {
          size: 0.0145 * scale * invDensity,
          gloss: isPistil ? 0.36 : 0.24,
          delayBase: bloomDelayBase + 0.22,
          delaySpan: 0.36,
          bulgeTip: (isPistil ? 0.013 : 0.015) * scale,
          speckleCol: isPistil ? null : PALETTE.ANTHER_GOLD
        }
      );
    }
    // Chóp nhụy 3 thùy mềm mại ở đỉnh
    const lobeCount = seg(48, density * density * 0.35, 24);
    for (let lobe = 0; lobe < 3; lobe++) {
      const la = (M.TAU * lobe) / 3;
      const lcx = Math.cos(la) * 0.018 * scale;
      const lcz = Math.sin(la) * 0.018 * scale;
      const lcy = 0.47 * TULIP_HEIGHT;
      for (let k = 0; k < lobeCount; k++) {
        const a = rng.random() * M.TAU;
        const b = rng.random() * 2 - 1;
        const sr = Math.sqrt(1 - b * b);
        const rr = 0.014 * scale;
        const wp = M.toWorld(frame, lcx + Math.cos(a) * sr * rr, lcy + b * rr * 0.7, lcz + Math.sin(a) * sr * rr, base);
        const gr = 0.92 + 0.16 * rng.random();
        builder.push(
          wp[0], wp[1], wp[2], wp[0], wp[1], wp[2],
          wp[0] + rng.uniform(-0.1, 0.1), wp[1] - 0.18, wp[2] + rng.uniform(-0.1, 0.1),
          Math.cos(a) * sr, b, Math.sin(a) * sr,
          Math.cos(a) * sr, b, Math.sin(a) * sr,
          PALETTE.PISTIL_TIP[0] * gr, PALETTE.PISTIL_TIP[1] * gr, PALETTE.PISTIL_TIP[2] * gr,
          0.013 * scale * invDensity, bloomDelayBase + 0.56, 0.42, rng.random()
        );
      }
    }
  }

  // Thêm lá tulip uốn cong sắc nét
  function addLeaf(builder, rng, origin, angle, tilt, length, width, arch, delayBase, density, invDensity, waistY) {
    const nS = seg(46, density, 28);
    const nU = seg(18, density, 11);
    const grid = new Float32Array(nS * nU * 3);

    const axis = M.vNorm([Math.cos(angle) * Math.sin(tilt), Math.cos(tilt), Math.sin(angle) * Math.sin(tilt)]);
    const frame = M.flowerFrame(axis, angle + rng.uniform(-0.22, 0.22));
    const twist = rng.uniform(-0.32, 0.32);
    const outDirX = Math.cos(angle), outDirY = -0.34, outDirZ = Math.sin(angle);

    for (let i = 0; i < nS; i++) {
      const s = i / (nS - 1);
      const wProfile = Math.sin(Math.PI * Math.pow(s, 0.72)) * width;
      const bend = arch * s * s;
      const rowOff = i * nU;

      for (let j = 0; j < nU; j++) {
        const u = (j / (nU - 1)) * 2 - 1;
        const cup = 0.048 * (1 - u * u) * Math.sin(Math.PI * s);
        const wp = M.toWorld(frame, u * wProfile, s * length, cup + u * twist * s * 0.14, origin);

        const idx = (rowOff + j) * 3;
        const lp = clampInsideWrapper(
          wp[0] + outDirX * bend,
          wp[1] + outDirY * bend * 0.85,
          wp[2] + outDirZ * bend,
          waistY, 0.034
        );
        grid[idx]     = lp[0];
        grid[idx + 1] = lp[1];
        grid[idx + 2] = lp[2];
      }
    }

    const norms = M.computeSheetNormals(grid, nS, nU);
    const cDark = PALETTE.LEAF_DARK, cMid = PALETTE.LEAF_MID, cLight = PALETTE.LEAF_LIGHT, cEdge = PALETTE.LEAF_EDGE;

    for (let i = 0; i < nS; i++) {
      const s = i / (nS - 1);
      const tipMix = M.smoothstep(0.55, 1.0, s) * 0.34;
      const beadSize = (0.014 + 0.0075 * Math.sin(Math.PI * s)) * invDensity * 1.1;
      const mT = 0.22 + 0.78 * s;
      const rowOff = i * nU;

      for (let j = 0; j < nU; j++) {
        const u = (j / (nU - 1)) * 2 - 1;
        const au = u < 0 ? -u : u;
        const mu = u * 9.0909;
        const midrib = Math.exp(-mu * mu) * 0.36;
        const stripe = 0.08 * (0.5 + 0.5 * Math.cos(u * 26)) + 0.04 * (0.5 + 0.5 * Math.cos(u * 62));
        const edgeHi = M.smoothstep(0.84, 1.0, au) * 0.34;

        let r = cDark[0] + (cMid[0] - cDark[0]) * mT;
        let g = cDark[1] + (cMid[1] - cDark[1]) * mT;
        let b = cDark[2] + (cMid[2] - cDark[2]) * mT;

        const lT = M.clamp(midrib + tipMix + stripe, 0, 0.86);
        r += (cLight[0] - r) * lT;
        g += (cLight[1] - g) * lT;
        b += (cLight[2] - b) * lT;

        r += (cEdge[0] - r) * edgeHi;
        g += (cEdge[1] - g) * edgeHi;
        b += (cEdge[2] - b) * edgeHi;

        const idx = (rowOff + j) * 3;
        const x = grid[idx], y = grid[idx + 1], z = grid[idx + 2];
        const lOcc = wrapperOcclusion(x, y, z, waistY);
        const baseAO = M.smoothstep(0.0, 0.48, s);
        const aoMul = (0.42 + 0.58 * baseAO) * (1.0 - lOcc * 0.36);
        const grain = (0.92 + 0.16 * rng.random()) * aoMul;
        const ja = rng.random() * M.TAU;
        const jr = 0.04 + rng.random() * 0.22;

        builder.push(
          x, y, z, x, y, z,
          x + Math.cos(ja) * jr, y - (0.05 + rng.random() * 0.36), z + Math.sin(ja) * jr,
          norms[idx], norms[idx + 1], norms[idx + 2],
          norms[idx], norms[idx + 1], norms[idx + 2],
          r * grain, g * grain, b * grain,
          beadSize, delayBase + s * 0.74 + rng.random() * 0.14, 0.24, rng.random()
        );
      }
    }
  }

  // Hệ số elip và hàm hình học dùng chung cho giấy gói kraft (dáng phễu cao ráo ôm trọn vòm hoa)
  const WRAP_SX = 1.15;
  const WRAP_SZ = 1.10;

  function wrapperRimY(theta, waistY) {
    const ct = Math.cos(theta);
    const front = Math.sin(theta);
    const back = -front;
    const sp = (Math.abs(ct) - 0.85) * 3.6;
    const sidePeak = Math.exp(-sp * sp) * 0.28;
    const backPeak = (back > 0 ? back : 0) * 0.98;
    const centerBackNotch = back > 0 ? -Math.pow(back, 18) * 0.05 : 0;
    const frontDip = front > 0 ? -front * 0.34 : 0;
    return waistY + 1.92 + backPeak + sidePeak + frontDip + centerBackNotch;
  }

  function wrapperBaseAt(theta, y, waistY) {
    const ct = Math.cos(theta);
    const front = Math.sin(theta);
    const back = -front;
    const topY = wrapperRimY(theta, waistY);
    const bottomY = waistY - 0.98 - 0.05 * Math.sin(theta * 3 + 0.5);
    const side = Math.abs(ct);

    if (y < waistY) {
      const u = M.clamp((y - bottomY) / (waistY - bottomY), 0, 1);
      const s = u * 0.28;
      const baseR = 0.45 + (0.155 - 0.45) * Math.pow(u, 0.78);
      const pleatAmp = 0.034 * M.smoothstep(0.02, 0.36, 0.28 - s) * (0.65 + 0.35 * s);
      return { baseR, pleatAmp, topY, bottomY, s, u };
    }

    const uRaw = (y - waistY) / (topY - waistY);
    const u = M.clamp(uRaw, 0, 1);
    const s = 0.28 + u * 0.72;
    const flare = Math.pow(u, 0.66);
    const backExtra = (back > 0 ? back : 0) * 0.15;
    const sideExtra = side * side * 0.05;
    const frontTight = front > 0 ? -front * 0.02 : 0;
    const topR = 1.16 + backExtra + sideExtra + frontTight;
    let baseR = 0.155 + (topR - 0.155) * flare;
    if (uRaw > 1.0) {
      baseR += (uRaw - 1.0) * (topR - 0.155) * 0.28;
    }
    const pleatAmp = 0.034 * M.smoothstep(0.02, 0.42, s - 0.28) * (0.60 + 0.40 * s);
    return { baseR, pleatAmp, topY, bottomY, s, u: uRaw };
  }

  // Kéo mượt vào trong thành phễu (không tạo điểm gãy cứng làm xén cánh hoa ở mép giấy)
  function clampInsideWrapper(x, y, z, waistY, margin) {
    if (y < waistY + 0.04) return [x, y, z];
    const ex = x / WRAP_SX;
    const ez = z / WRAP_SZ;
    const r = Math.hypot(ex, ez);
    if (r < 0.08) return [x, y, z];
    const theta = Math.atan2(ez, ex);
    const info = wrapperBaseAt(theta, y, waistY);
    const rimBlend = M.smoothstep(info.topY + 0.05, info.topY - 0.24, y);
    if (rimBlend <= 0.001) return [x, y, z];
    const maxR = Math.max(0.08, info.baseR - info.pleatAmp * 1.35 - margin);
    if (r <= maxR) return [x, y, z];
    const targetR = M.lerp(r, maxR, rimBlend);
    const sc = targetR / r;
    return [x * sc, y, z * sc];
  }

  // Tính mức độ che khuất (AO) khi cánh hoa/lá nằm sâu hoặc sát thành phễu giấy kraft
  function wrapperOcclusion(x, y, z, waistY) {
    const ex = x / WRAP_SX;
    const ez = z / WRAP_SZ;
    const theta = Math.atan2(ez, ex);
    const info = wrapperBaseAt(theta, y, waistY);
    if (y >= info.topY + 0.14) return 0;
    const r = Math.hypot(ex, ez);
    const wallR = info.baseR - info.pleatAmp * 1.38;
    const gap = wallR - r;
    const depth = M.smoothstep(info.topY + 0.14, info.topY - 0.46, y);
    const nearWall = M.smoothstep(0.24, 0.0, gap);
    const deepCavity = M.smoothstep(0.55, -0.05, y) * 0.65;
    return M.clamp(Math.max(depth * nearWall * 0.95, deepCavity), 0, 1);
  }

  // Tính bóng tiếp xúc và ánh phản xạ hồng nhẹ từ 19 bông tulip lên giấy gói
  function sampleFlowerLighting(x, y, z, bloomCenters, bcLen) {
    let minGap = 99.0;
    let underWeight = 0.0;
    for (let k = 0; k < bcLen; k += 4) {
      const dx = x - bloomCenters[k];
      const dy = y - bloomCenters[k + 1];
      const dz = z - bloomCenters[k + 2];
      const d = Math.hypot(dx, dy, dz) - bloomCenters[k + 3];
      if (d < minGap) {
        minGap = d;
        underWeight = dy < 0.14 ? 1.0 : M.smoothstep(0.42, 0.14, dy);
      }
    }
    const ao = M.smoothstep(0.32, -0.06, minGap) * (0.45 + 0.55 * underWeight);
    const bounce = M.smoothstep(0.46, 0.0, minGap) * 0.22;
    return [ao, bounce];
  }

  // Thêm các lớp giấy gói kraft + lớp lót nâu-hồng trầm (cùng cỡ hạt mịn với cánh hoa)
  function addKraftWrapper(builder, rng, waistY, density, invDensity, bloomCenters) {
    const cSh = PALETTE.PAPER_SHADOW, cDk = PALETTE.PAPER_DARK, cMd = PALETTE.PAPER_MID;
    const cLt = PALETTE.PAPER_LIGHT, cCr = PALETTE.PAPER_CREAM;
    const cInDk = PALETTE.PAPER_INNER_DARK, cInMd = PALETTE.PAPER_INNER_MID;
    const cRose = PALETTE.ROSE_BOUNCE;
    const bcLen = bloomCenters ? bloomCenters.length : 0;

    // 1. Vỏ phễu chính (tăng mật độ lưới để hạt mịn đồng đều với cánh hoa tulip)
    const nS = seg(144, density, 88);
    const nT = seg(320, density, 196);
    const grid = new Float32Array(nS * nT * 3);
    const radCache = new Float32Array(nS * nT);

    for (let i = 0; i < nS; i++) {
      const s = i / (nS - 1);
      const isBot = s < 0.28;
      const u = isBot ? s / 0.28 : (s - 0.28) / 0.72;
      const rowOff = i * nT;

      for (let j = 0; j < nT; j++) {
        const theta = (M.TAU * j) / nT;
        const ct = Math.cos(theta);
        const front = Math.sin(theta);
        const topY = wrapperRimY(theta, waistY);
        const bottomY = waistY - 0.98 - 0.05 * Math.sin(theta * 3 + 0.5);
        const y = isBot ? bottomY + (waistY - bottomY) * u : waistY + (topY - waistY) * u;
        const info = wrapperBaseAt(theta, y, waistY);

        const pleat =
          Math.sin(theta * 11 + 0.4) * 0.52 +
          Math.sin(theta * 19 - s * 2.2) * 0.26 +
          Math.cos(theta * 6 + 1.1) * 0.44 +
          Math.sin(theta * 31 + s * 3.5) * 0.10 +
          Math.cos(theta * 53 - s * 5.0) * 0.04;
        const r = info.baseR + pleat * info.pleatAmp;
        radCache[rowOff + j] = r;

        const idx = (rowOff + j) * 3;
        grid[idx]     = ct * r * WRAP_SX;
        grid[idx + 1] = y;
        grid[idx + 2] = front * r * WRAP_SZ;
      }
    }

    const norms = M.computeSheetNormals(grid, nS, nT);
    for (let i = 0; i < nS; i++) {
      const s = i / (nS - 1);
      const isBot = s < 0.28;
      const u = isBot ? s / 0.28 : (s - 0.28) / 0.72;
      const edgeLight = (M.smoothstep(0.94, 1.0, s) * 0.34 + M.smoothstep(0.05, 0.0, s) * 0.18);
      const waistCrease = M.smoothstep(0.18, 0.0, Math.abs(s - 0.28)) * 0.52;
      const upperMix = M.smoothstep(0.38, 0.96, s) * 0.48;
      // Nếp bóng rãnh trong họng phễu ngay dưới tán hoa
      const skirtShade = isBot ? M.smoothstep(0.55, 0.0, u) * 0.22 : 0;
      const baseDelay = 0.24 + Math.abs(s - 0.28) * 1.48;
      const rowOff = i * nT;

      for (let j = 0; j < nT; j++) {
        const theta = (M.TAU * j) / nT;
        const rad = radCache[rowOff + j];
        const pleatWave = Math.sin(theta * 11 + 0.4);
        const pleatShade = 0.5 + 0.5 * pleatWave;
        const pwPos = pleatWave > 0 ? pleatWave : 0;
        const ridgeHi = pwPos * pwPos * pwPos * pwPos * 0.18;

        // Sợi giấy kraft mộc đan chéo tinh tế
        const fiber =
          0.92 +
          0.08 * Math.sin(theta * 88 + s * 20) +
          0.045 * Math.cos(theta * 157 - s * 32) +
          0.035 * Math.sin(s * 260 + theta * 23);

        const mT = 0.28 + 0.62 * pleatShade;
        let r = cDk[0] + (cMd[0] - cDk[0]) * mT;
        let g = cDk[1] + (cMd[1] - cDk[1]) * mT;
        let b = cDk[2] + (cMd[2] - cDk[2]) * mT;

        const lT = M.clamp(upperMix + ridgeHi, 0, 0.78);
        r += (cLt[0] - r) * lT;
        g += (cLt[1] - g) * lT;
        b += (cLt[2] - b) * lT;

        r += (cCr[0] - r) * edgeLight;
        g += (cCr[1] - g) * edgeLight;
        b += (cCr[2] - b) * edgeLight;

        const idx = (rowOff + j) * 3;
        const x = grid[idx], y = grid[idx + 1], z = grid[idx + 2];

        // Bóng thắt eo ruy-băng
        const ribbonShadow = M.smoothstep(0.115, 0.045, Math.abs(y - waistY)) * 0.42;
        const darkMix = M.clamp(waistCrease + ribbonShadow + skirtShade, 0, 0.76);
        r += (cSh[0] - r) * darkMix;
        g += (cSh[1] - g) * darkMix;
        b += (cSh[2] - b) * darkMix;

        // Bóng tiếp xúc & ánh phản xạ hồng nhẹ từ hoa tulip
        if (!isBot && y > waistY + 0.68 && bcLen > 0) {
          const fl = sampleFlowerLighting(x, y, z, bloomCenters, bcLen);
          const fAO = fl[0] * 0.48;
          r += (cSh[0] - r) * fAO;
          g += (cSh[1] - g) * fAO;
          b += (cSh[2] - b) * fAO;
          const rb = fl[1] * M.smoothstep(0.45, 0.96, u);
          r += (cRose[0] - r) * rb;
          g += (cRose[1] - g) * rb;
          b += (cRose[2] - b) * rb;
        }

        const grain = fiber * (0.93 + 0.14 * rng.random());
        const ja = rng.random() * M.TAU;
        const jr = 0.04 + rng.random() * 0.28;
        // Cỡ hạt nhỏ gọn đồng nhất với cánh hoa (không còn to gấp đôi như bản cũ)
        const beadSize = M.lerp(0.013, 0.0255, Math.min(1, rad / 1.18)) * invDensity * 1.12;

        builder.push(
          x, y, z, x, y, z,
          x + Math.cos(ja) * jr, y - (0.05 + rng.random() * 0.42), z + Math.sin(ja) * jr,
          norms[idx], norms[idx + 1], norms[idx + 2],
          norms[idx], norms[idx + 1], norms[idx + 2],
          r * grain, g * grain, b * grain,
          beadSize, baseDelay + rng.random() * 0.18, 0.08, rng.random()
        );
      }
    }

    // 2. 5 tấm giấy gấp chéo xếp tầng phía sau & hai bên (ôm sát thân phễu, sắc kraft trầm ấm)
    const sheets = [
      { centerAng: -Math.PI * 0.50, span: 0.92, topH: 3.04, offsetR: 0.016, tint: 1.04, skew: 0.00 },
      { centerAng: -Math.PI * 0.24, span: 0.76, topH: 2.78, offsetR: 0.026, tint: 0.94, skew: 0.24 },
      { centerAng: -Math.PI * 0.76, span: 0.76, topH: 2.80, offsetR: 0.026, tint: 0.99, skew: -0.24 },
      { centerAng:  Math.PI * 0.08, span: 0.50, topH: 2.16, offsetR: 0.032, tint: 0.91, skew: -0.30 },
      { centerAng:  Math.PI * 0.92, span: 0.50, topH: 2.18, offsetR: 0.032, tint: 0.96, skew: 0.30 }
    ];

    sheets.forEach((sh, shIdx) => {
      const rN = seg(68, density, 40);
      const cN = seg(74, density, 44);
      const sg = new Float32Array(rN * cN * 3);
      for (let i = 0; i < rN; i++) {
        const s = i / (rN - 1);
        const spanS = sh.span * (0.34 + 0.66 * s);
        const rowOff = i * cN;
        for (let j = 0; j < cN; j++) {
          const u = (j / (cN - 1)) * 2 - 1;
          const theta = sh.centerAng + u * spanS;
          const peak = 1.0 - 0.22 * Math.abs(u - sh.skew);
          const y = M.lerp(waistY + 0.04, waistY + sh.topH * peak, s);
          const info = wrapperBaseAt(theta, y, waistY);
          const fold = (0.014 * Math.sin(u * Math.PI * 3) + 0.006 * Math.cos(u * Math.PI * 7)) * s;
          const r = info.baseR + info.pleatAmp * 1.42 + 0.008 + sh.offsetR * Math.pow(s, 0.72) + fold;
          const idx = (rowOff + j) * 3;
          sg[idx]     = Math.cos(theta) * r * WRAP_SX;
          sg[idx + 1] = y;
          sg[idx + 2] = Math.sin(theta) * r * WRAP_SZ;
        }
      }
      const sn = M.computeSheetNormals(sg, rN, cN);
      for (let i = 0; i < rN; i++) {
        const s = i / (rN - 1);
        const beadSize = (0.0135 + 0.0105 * s) * invDensity * 1.12;
        const baseDelay = 0.50 + s * 1.02 + shIdx * 0.07;
        const waistDark = M.smoothstep(0.22, 0.0, s) * 0.48;
        const rowOff = i * cN;
        for (let j = 0; j < cN; j++) {
          const u = (j / (cN - 1)) * 2 - 1;
          // Chỉ nhấn sáng mảnh ngay sát mép ngoài và sống gấp
          const rim = M.clamp(M.smoothstep(0.95, 1.0, s) + M.smoothstep(0.93, 1.0, Math.abs(u)), 0, 1) * 0.30;
          const cu = (u - sh.skew) * 18.0;
          const crease = Math.exp(-cu * cu) * 0.14 * s;
          const cT = M.clamp(0.18 * s + crease, 0, 0.65);
          let r = cDk[0] + (cLt[0] - cDk[0]) * (0.42 + 0.42 * s + cT * 0.35);
          let g = cDk[1] + (cLt[1] - cDk[1]) * (0.42 + 0.42 * s + cT * 0.35);
          let b = cDk[2] + (cLt[2] - cDk[2]) * (0.42 + 0.42 * s + cT * 0.35);

          r += (cCr[0] - r) * rim;
          g += (cCr[1] - g) * rim;
          b += (cCr[2] - b) * rim;

          r += (cSh[0] - r) * waistDark;
          g += (cSh[1] - g) * waistDark;
          b += (cSh[2] - b) * waistDark;

          const idx = (rowOff + j) * 3;
          const x = sg[idx], y = sg[idx + 1], z = sg[idx + 2];

          if (y > waistY + 0.72 && bcLen > 0) {
            const fl = sampleFlowerLighting(x, y, z, bloomCenters, bcLen);
            const fAO = fl[0] * 0.32;
            r += (cSh[0] - r) * fAO;
            g += (cSh[1] - g) * fAO;
            b += (cSh[2] - b) * fAO;
            const rb = fl[1] * 0.75 * s;
            r += (cRose[0] - r) * rb;
            g += (cRose[1] - g) * rb;
            b += (cRose[2] - b) * rb;
          }

          const grain = sh.tint * (0.93 + 0.14 * rng.random());
          const ja = rng.random() * M.TAU;
          const jr = 0.04 + rng.random() * 0.26;
          builder.push(
            x, y, z, x, y, z,
            x + Math.cos(ja) * jr, y - (0.05 + rng.random() * 0.38), z + Math.sin(ja) * jr,
            sn[idx], sn[idx + 1], sn[idx + 2],
            sn[idx], sn[idx + 1], sn[idx + 2],
            r * grain, g * grain, b * grain,
            beadSize, baseDelay + rng.random() * 0.14, 0.09, rng.random()
          );
        }
      }
    });

    // 3. Lớp lót kraft nâu-hồng trầm bên trong miệng phễu (thay viền trắng chói để hòa quyện tự nhiên)
    const tS = seg(24, density, 14);
    const tT = seg(192, density, 116);
    const tg = new Float32Array(tS * tT * 3);
    for (let i = 0; i < tS; i++) {
      const s = i / (tS - 1);
      const rowOff = i * tT;
      for (let j = 0; j < tT; j++) {
        const theta = (M.TAU * j) / tT;
        const front = Math.sin(theta);
        const topY = wrapperRimY(theta, waistY);
        const ruffle = (0.018 * Math.sin(theta * 14 + 0.7) + 0.008 * Math.cos(theta * 23)) * s;
        const y = M.lerp(topY - 0.56, topY - 0.01 + ruffle, s);
        const info = wrapperBaseAt(theta, y, waistY);
        const inset = info.pleatAmp * 1.42 + 0.022 + 0.032 * (1 - s);
        const r = Math.max(0.18, info.baseR - inset);
        const idx = (rowOff + j) * 3;
        tg[idx]     = Math.cos(theta) * r * WRAP_SX;
        tg[idx + 1] = y;
        tg[idx + 2] = front * r * WRAP_SZ;
      }
    }
    const tn = M.computeSheetNormals(tg, tS, tT);
    for (let i = 0; i < tS; i++) {
      const s = i / (tS - 1);
      const rowOff = i * tT;
      for (let j = 0; j < tT; j++) {
        const idx = (rowOff + j) * 3;
        const x = tg[idx], y = tg[idx + 1], z = tg[idx + 2];
        const blend = Math.pow(s, 0.85);
        let r = cInDk[0] + (cInMd[0] - cInDk[0]) * blend;
        let g = cInDk[1] + (cInMd[1] - cInDk[1]) * blend;
        let b = cInDk[2] + (cInMd[2] - cInDk[2]) * blend;
        if (bcLen > 0) {
          const fl = sampleFlowerLighting(x, y, z, bloomCenters, bcLen);
          r += (cRose[0] - r) * fl[1] * 0.65 * s;
          g += (cRose[1] - g) * fl[1] * 0.65 * s;
          b += (cRose[2] - b) * fl[1] * 0.65 * s;
          const dark = 1.0 - fl[0] * 0.42;
          r *= dark; g *= dark; b *= dark;
        }
        const grain = 0.92 + 0.16 * rng.random();
        const ja = rng.random() * M.TAU;
        builder.push(
          x, y, z, x, y, z,
          x + Math.cos(ja) * 0.18, y - 0.24, z + Math.sin(ja) * 0.18,
          tn[idx], tn[idx + 1], tn[idx + 2],
          tn[idx], tn[idx + 1], tn[idx + 2],
          r * grain, g * grain, b * grain,
          0.0175 * invDensity, 0.85 + s * 0.50 + rng.random() * 0.12, 0.11, rng.random()
        );
      }
    }
  }

  // Thêm dải ruy-băng lụa hồng có vân dệt chéo & viền sáng sắc nét
  function addRibbon(builder, rng, waistY, density, invDensity) {
    const cDk = PALETTE.RIBBON_DARK, cMd = PALETTE.RIBBON_MID, cLt = PALETTE.RIBBON_LIGHT, cEd = PALETTE.RIBBON_EDGE;
    const beadSize = 0.0155 * invDensity;

    function pushRibbonBead(x, y, z, nx, ny, nz, uAbs, sVal, shadeBoost, isFront, delay, sz) {
      const weave = 0.94 + 0.08 * Math.sin(sVal * 180 + uAbs * 28);
      const sheen = Math.pow(1 - uAbs, 0.72) * shadeBoost * weave;
      const borderStripe = M.smoothstep(0.76, 0.90, uAbs) * M.smoothstep(1.0, 0.92, uAbs);
      const hi = isFront ? cLt : cMd;
      const t = M.clamp(0.24 + 0.68 * sheen, 0, 1);
      let r = cDk[0] + (hi[0] - cDk[0]) * t;
      let g = cDk[1] + (hi[1] - cDk[1]) * t;
      let b = cDk[2] + (hi[2] - cDk[2]) * t;
      r += (cEd[0] - r) * borderStripe * 0.74;
      g += (cEd[1] - g) * borderStripe * 0.74;
      b += (cEd[2] - b) * borderStripe * 0.74;
      const gr = 0.94 + 0.12 * rng.random();
      const ja = rng.random() * M.TAU;
      const jr = 0.02 + rng.random() * 0.14;
      builder.push(
        x, y, z, x, y, z,
        x + Math.cos(ja) * jr, y - (0.02 + rng.random() * 0.18), z + Math.sin(ja) * jr,
        nx, ny, nz, nx, ny, nz,
        r * gr, g * gr, b * gr,
        sz, delay, 0.78, rng.random()
      );
    }

    // 1. Vòng quấn quanh eo
    const nY = seg(16, density, 10);
    const nT = seg(100, density, 62);
    for (let i = 0; i < nY; i++) {
      const v = i / (nY - 1);
      const uAbs = Math.abs(v * 2 - 1);
      const y = waistY + (v - 0.5) * 0.16;
      const r = 0.175 + 0.008 * Math.sin(v * Math.PI);
      for (let j = 0; j < nT; j++) {
        const theta = (M.TAU * j) / nT;
        const ct = Math.cos(theta), st = Math.sin(theta);
        pushRibbonBead(ct * r * WRAP_SX, y, st * r * WRAP_SZ, ct, 0, st, uAbs, j / nT, 0.95, true, 0.08 + rng.random() * 0.22, beadSize);
      }
    }

    // 2. Nút thắt chính giữa mặt trước
    const knotZ = 0.175 * WRAP_SZ + 0.026;
    const knotCount = seg(240, density * density, 110);
    for (let i = 0; i < knotCount; i++) {
      const a = rng.random() * M.TAU;
      const b = rng.random() * 2 - 1;
      const r = 0.076;
      const sx = Math.sqrt(1 - b * b);
      const x = Math.cos(a) * sx * r * 1.08;
      const y = waistY + b * r * 0.88;
      const z = knotZ + Math.sin(a) * sx * r * 0.74;
      pushRibbonBead(x, y, z, x * 8, (y - waistY) * 8, (z - knotZ) * 8 + 0.5, Math.abs(b), a / M.TAU, 0.75 + 0.35 * Math.max(0, Math.sin(a)), true, 0.05 + rng.random() * 0.16, beadSize * 0.94);
    }

    // 3. Hai cánh nơ phồng trái & phải
    [-1, 1].forEach((side) => {
      const nS = seg(66, density, 38);
      const nW = seg(22, density, 12);
      const grid = new Float32Array(nS * nW * 3);
      for (let i = 0; i < nS; i++) {
        const t = i / (nS - 1);
        const ang = t * M.TAU;
        const loopR = Math.sin(ang * 0.5);
        const cx = side * (0.04 + 0.36 * Math.pow(loopR, 0.88));
        const cy = waistY + 0.045 + 0.115 * Math.sin(ang) * 0.74 + 0.055 * loopR;
        const cz = knotZ + 0.02 + 0.105 * Math.sin(ang);
        const halfW = 0.028 + 0.074 * loopR;
        const rowOff = i * nW;
        for (let j = 0; j < nW; j++) {
          const u = (j / (nW - 1)) * 2 - 1;
          const idx = (rowOff + j) * 3;
          grid[idx] = cx;
          grid[idx + 1] = cy + u * halfW;
          grid[idx + 2] = cz + (1 - u * u) * 0.025;
        }
      }
      const norms = M.computeSheetNormals(grid, nS, nW);
      for (let i = 0; i < nS; i++) {
        const t = i / (nS - 1);
        const isFront = Math.sin(t * M.TAU) >= 0;
        const rowOff = i * nW;
        const baseD = 0.34 + Math.sin(t * Math.PI) * 0.46;
        for (let j = 0; j < nW; j++) {
          const u = (j / (nW - 1)) * 2 - 1;
          const idx = (rowOff + j) * 3;
          pushRibbonBead(grid[idx], grid[idx + 1], grid[idx + 2], norms[idx], norms[idx + 1], norms[idx + 2], Math.abs(u), t, 0.95, isFront, baseD + rng.random() * 0.12, beadSize);
        }
      }
    });

    // 4. Hai dải đuôi ruy-băng rủ xuống uốn lượn
    const tails = [
      { side: -1, len: 1.06, sway: 0.25, wave: 1.0 },
      { side: 1,  len: 1.18, sway: 0.32, wave: -0.9 }
    ];
    tails.forEach((tl) => {
      const nS = seg(82, density, 46);
      const nW = seg(18, density, 10);
      const grid = new Float32Array(nS * nW * 3);
      for (let i = 0; i < nS; i++) {
        const s = i / (nS - 1);
        const cx = tl.side * (0.04 + tl.sway * Math.pow(s, 0.85)) + 0.052 * Math.sin(s * 6.5 * tl.wave) * s;
        const cy = waistY - 0.02 - tl.len * s;
        const cz = knotZ + 0.02 + 0.19 * Math.sin(s * Math.PI * 0.75) + 0.045 * Math.cos(s * 5.2);
        const halfW = M.lerp(0.030, 0.072, Math.pow(s, 0.45));
        const twist = 0.44 * Math.sin(s * 4.5) * tl.side;
        const ctw = Math.cos(twist), stw = Math.sin(twist);
        const rowOff = i * nW;
        for (let j = 0; j < nW; j++) {
          const u = (j / (nW - 1)) * 2 - 1;
          const idx = (rowOff + j) * 3;
          const notch = s > 0.9 ? (1 - Math.abs(u)) * 0.062 * ((s - 0.9) * 10) : 0;
          grid[idx] = cx + u * halfW * ctw;
          grid[idx + 1] = cy + notch;
          grid[idx + 2] = cz + u * halfW * stw;
        }
      }
      const norms = M.computeSheetNormals(grid, nS, nW);
      for (let i = 0; i < nS; i++) {
        const s = i / (nS - 1);
        const shade = 0.76 + 0.24 * Math.sin(s * 5.2);
        const rowOff = i * nW;
        for (let j = 0; j < nW; j++) {
          const u = (j / (nW - 1)) * 2 - 1;
          const idx = (rowOff + j) * 3;
          pushRibbonBead(grid[idx], grid[idx + 1], grid[idx + 2], norms[idx], norms[idx + 1], norms[idx + 2], Math.abs(u), s, shade, true, 0.28 + s * 0.72 + rng.random() * 0.12, beadSize);
        }
      }
    });
  }

  function createBuildTasks(seed, qualityKey) {
    const preset = QUALITY_PRESETS[qualityKey] || QUALITY_PRESETS.uhd;
    const density = preset.density;
    const invDensity = 1 / density;
    const rng = M.createRng(seed || 202604);
    const estCap = Math.ceil(358000 * density * density) + 10000;
    const builder = new PackedBeadBuilder(estCap);
    const waistY = -0.84;

    const tulipSpecs = [
      // Bông tâm đỉnh (1 bông)
      { x:  0.000, y: 1.020, z: -0.030, tx:  0.000, tz:  0.040, s: 1.04 },

      // Vòng trong (6 bông — xếp lục giác tách bạch, không cắt cánh nhau)
      { x:  0.338, y: 0.869, z:  0.063, tx:  0.174, tz:  0.087, s: 0.98 },
      { x:  0.091, y: 0.813, z:  0.289, tx:  0.047, tz:  0.214, s: 0.98 },
      { x: -0.247, y: 0.833, z:  0.206, tx: -0.127, tz:  0.167, s: 0.98 },
      { x: -0.338, y: 0.911, z: -0.103, tx: -0.174, tz: -0.007, s: 0.97 },
      { x: -0.091, y: 0.967, z: -0.329, tx: -0.047, tz: -0.134, s: 0.95 },
      { x:  0.247, y: 0.947, z: -0.246, tx:  0.127, tz: -0.087, s: 0.96 },

      // Vòng ngoài (12 bông — ôm tròn miệng phễu kraft, giữ nguyên dáng cúp tulip)
      { x:  0.710, y: 0.770, z: -0.020, tx:  0.360, tz:  0.040, s: 0.92 },
      { x:  0.615, y: 0.695, z:  0.310, tx:  0.312, tz:  0.220, s: 0.94 },
      { x:  0.355, y: 0.640, z:  0.552, tx:  0.180, tz:  0.352, s: 0.96 },
      { x:  0.000, y: 0.620, z:  0.640, tx:  0.000, tz:  0.400, s: 0.97 },
      { x: -0.355, y: 0.640, z:  0.552, tx: -0.180, tz:  0.352, s: 0.96 },
      { x: -0.615, y: 0.695, z:  0.310, tx: -0.312, tz:  0.220, s: 0.94 },
      { x: -0.710, y: 0.770, z: -0.020, tx: -0.360, tz:  0.040, s: 0.92 },
      { x: -0.615, y: 0.905, z: -0.350, tx: -0.312, tz: -0.140, s: 0.92 },
      { x: -0.355, y: 1.004, z: -0.592, tx: -0.180, tz: -0.272, s: 0.92 },
      { x:  0.000, y: 1.040, z: -0.680, tx:  0.000, tz: -0.320, s: 0.92 },
      { x:  0.355, y: 1.004, z: -0.592, tx:  0.180, tz: -0.272, s: 0.92 },
      { x:  0.615, y: 0.905, z: -0.350, tx:  0.312, tz: -0.140, s: 0.92 }
    ];

    // Tâm các bông tulip (dùng tính bóng tiếp xúc & ánh phản xạ hồng lên giấy gói)
    const bloomCenters = new Float32Array(tulipSpecs.length * 4);
    for (let i = 0; i < tulipSpecs.length; i++) {
      const sp = tulipSpecs[i];
      const ax = M.vNorm([sp.tx, 1.0, sp.tz]);
      bloomCenters[i * 4]     = sp.x + ax[0] * 0.34 * sp.s;
      bloomCenters[i * 4 + 1] = sp.y + ax[1] * 0.34 * sp.s;
      bloomCenters[i * 4 + 2] = sp.z + ax[2] * 0.34 * sp.s;
      bloomCenters[i * 4 + 3] = 0.30 * sp.s;
    }

    const stemBotSegs = seg(14, density, 9);
    const stemTopSegs = seg(28, density, 16);
    const stemRadSegs = seg(10, density, 6);
    const tasks = [];

    tulipSpecs.forEach((sp, idx) => {
      tasks.push(() => {
        const botAng = rng.uniform(0, M.TAU);
        const botR = rng.uniform(0.02, 0.14);
        const pBot = [-sp.x * 0.14 + Math.cos(botAng) * botR, waistY - rng.uniform(0.68, 0.80), -sp.z * 0.14 + Math.sin(botAng) * botR];
        const pWaist = [sp.x * 0.11, waistY, sp.z * 0.11];
        const pTop = [sp.x, sp.y, sp.z];
        const pCtrl1 = [M.lerp(pWaist[0], pTop[0], 0.35), M.lerp(pWaist[1], pTop[1], 0.42), M.lerp(pWaist[2], pTop[2], 0.35)];
        const pCtrl2 = [M.lerp(pWaist[0], pTop[0], 0.80), M.lerp(pWaist[1], pTop[1], 0.82), M.lerp(pWaist[2], pTop[2], 0.80)];

        const stemPts = [];
        for (let k = 0; k < stemBotSegs; k++) {
          const t = k / (stemBotSegs - 1);
          stemPts.push([M.lerp(pBot[0], pWaist[0], t), M.lerp(pBot[1], pWaist[1], t), M.lerp(pBot[2], pWaist[2], t)]);
        }
        for (let k = 1; k <= stemTopSegs; k++) {
          stemPts.push(M.cubicBezier(pWaist, pCtrl1, pCtrl2, pTop, k / stemTopSegs));
        }

        addTube(builder, rng, stemPts, 0.025, 0.021, stemRadSegs, PALETTE.STEM_DARK, PALETTE.STEM_MID, {
          size: 0.019 * invDensity,
          gloss: 0.18,
          delayBase: 0.38 + idx * 0.032,
          delaySpan: 1.05
        });

        const axis = M.vNorm([sp.tx + rng.uniform(-0.025, 0.025), 1.0, sp.tz + rng.uniform(-0.025, 0.025)]);
        addTulip(builder, rng, pTop, axis, sp.s, idx, tulipSpecs.length, density, invDensity, waistY);
      });
    });

    // 18 lá viền vòng ngoài ôm sát mép giấy + 14 lá cổ thấp đệm dưới tán hoa (không đâm xuyên cánh hoa)
    const tallLeaves = 18;
    tasks.push(() => {
      for (let i = 0; i < tallLeaves; i++) {
        const ang = (M.TAU * i) / tallLeaves + rng.uniform(-0.08, 0.08);
        const isBack = Math.sin(ang) < 0;
        const originR = rng.uniform(0.56, 0.68);
        const origin = [Math.cos(ang) * originR, waistY + rng.uniform(0.92, 1.10), Math.sin(ang) * originR * 0.95];
        const tilt = rng.uniform(isBack ? 0.28 : 0.48, isBack ? 0.42 : 0.64);
        const len = rng.uniform(isBack ? 0.96 : 0.66, isBack ? 1.24 : 0.84);
        const wid = rng.uniform(0.10, 0.15);
        const arch = rng.uniform(isBack ? 0.08 : 0.14, isBack ? 0.16 : 0.22);
        addLeaf(builder, rng, origin, ang, tilt, len, wid, arch, 0.88 + rng.uniform(0, 0.52), density, invDensity, waistY);
      }
    });
    tasks.push(() => {
      const collarLeaves = 14;
      for (let i = 0; i < collarLeaves; i++) {
        const ang = (M.TAU * i) / collarLeaves + rng.uniform(-0.12, 0.12);
        const isBack = Math.sin(ang) < 0;
        const originR = rng.uniform(0.46, 0.60);
        const origin = [Math.cos(ang) * originR, waistY + rng.uniform(0.78, 0.96), Math.sin(ang) * originR * 0.95];
        const tilt = rng.uniform(isBack ? 0.34 : 0.52, isBack ? 0.50 : 0.72);
        const len = rng.uniform(isBack ? 0.54 : 0.44, isBack ? 0.72 : 0.58);
        const wid = rng.uniform(0.14, 0.20);
        const arch = rng.uniform(0.10, 0.18);
        addLeaf(builder, rng, origin, ang, tilt, len, wid, arch, 0.94 + rng.uniform(0, 0.42), density, invDensity, waistY);
      }
    });

    tasks.push(() => addKraftWrapper(builder, rng, waistY, density, invDensity, bloomCenters));
    tasks.push(() => addRibbon(builder, rng, waistY, density, invDensity));

    let mainCount = 0;
    const ambientCount = 1200;
    tasks.push(() => {
      mainCount = builder.count;
      const ambientColors = [PALETTE.PETAL_RIM, PALETTE.PETAL_PALE, PALETTE.PETAL_CORAL, PALETTE.PAPER_CREAM, PALETTE.RIBBON_LIGHT];
      for (let i = 0; i < ambientCount; i++) {
        const ang = rng.uniform(0, M.TAU);
        const rad = rng.uniform(0.55, 2.45);
        const x = Math.cos(ang) * rad;
        const y = rng.uniform(-2.1, 2.4);
        const z = Math.sin(ang) * rad;
        const col = ambientColors[(rng.random() * ambientColors.length) | 0];
        const sz = rng.uniform(0.012, 0.032);
        const speed = rng.uniform(0.10, 0.30);
        const phase = rng.uniform(0, M.TAU);
        const drift = rng.uniform(0.08, 0.25);

        // Nén speed/phase/drift vào normClosed [-1, 1]
        builder.push(
          x, y, z, x, y, z, x, y, z,
          speed / 0.5, (phase / Math.PI) - 1.0, drift / 0.5,
          0, 1, 0,
          col[0], col[1], col[2],
          sz, -1.0, 0.0, rng.random()
        );
      }
    });

    const finalize = () => ({
      bytes: builder.toTightUint8View(),
      buffer: builder.buffer,
      mainCount,
      ambientCount,
      strideBytes: STRIDE_BYTES,
      qualityKey: preset.label.toLowerCase(),
      packed: true
    });

    return { tasks, finalize };
  }

  function buildBouquet(seed, qualityKey) {
    const { tasks, finalize } = createBuildTasks(seed, qualityKey);
    for (let i = 0; i < tasks.length; i++) tasks[i]();
    return finalize();
  }

  // Tạo bất đồng bộ theo từng khung hình để không làm đứng intro / pháo hoa khi dựng 2.2M–3.6M pixel
  function buildBouquetAsync(seed, qualityKey, onProgress, onDone, onError) {
    let cancelled = false;
    let plan;
    try {
      plan = createBuildTasks(seed, qualityKey);
    } catch (err) {
      if (onError) onError(err);
      return () => {};
    }

    const { tasks, finalize } = plan;
    const total = tasks.length;
    let idx = 0;

    function step() {
      if (cancelled) return;
      const t0 = performance.now();
      try {
        // Chạy tối đa ~12ms mỗi khung hình để giữ 60 FPS
        while (idx < total && performance.now() - t0 < 12) {
          tasks[idx++]();
        }
        if (onProgress) onProgress(idx / total);
        if (idx < total) {
          requestAnimationFrame(step);
        } else {
          const result = finalize();
          if (!cancelled && onDone) onDone(result);
        }
      } catch (err) {
        if (!cancelled && onError) onError(err);
      }
    }

    requestAnimationFrame(step);
    return () => { cancelled = true; };
  }

  NS.Bouquet = {
    buildBouquet,
    buildBouquetAsync,
    QUALITY_PRESETS,
    STRIDE_BYTES,
    POS_SCALE,
    START_SCALE,
    DELAY_SCALE,
    SIZE_SCALE
  };
})();
