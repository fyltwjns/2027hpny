(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});
  const TAU = Math.PI * 2;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function degToRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function linspace(start, end, n) {
    const out = new Float32Array(n);
    if (n <= 1) {
      out[0] = start;
      return out;
    }
    const step = (end - start) / (n - 1);
    for (let i = 0; i < n; i++) out[i] = start + i * step;
    return out;
  }

  // PRNG Mulberry32 cố định seed để bó hoa luôn đẹp và đồng nhất
  function createRng(seed) {
    let a = seed >>> 0;
    function rand() {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return {
      random: rand,
      uniform(lo, hi) {
        return lo + (hi - lo) * rand();
      },
      normal() {
        const u1 = Math.max(rand(), 1e-7);
        const u2 = rand();
        return Math.sqrt(-2 * Math.log(u1)) * Math.cos(TAU * u2);
      }
    };
  }

  // Nội suy đa thức Lagrange (khớp chính xác np.polyfit bậc n-1 qua n nút)
  function evalLagrange(xs, ys, x) {
    let sum = 0;
    const n = xs.length;
    for (let i = 0; i < n; i++) {
      let term = ys[i];
      const xi = xs[i];
      for (let j = 0; j < n; j++) {
        if (i !== j) {
          term *= (x - xs[j]) / (xi - xs[j]);
        }
      }
      sum += term;
    }
    return sum;
  }

  // Phép toán vector 3D
  function vec3(x, y, z) {
    return [x, y, z];
  }

  function vAdd(a, b) {
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  }

  function vSub(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }

  function vScale(a, s) {
    return [a[0] * s, a[1] * s, a[2] * s];
  }

  function vDot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function vCross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function vLen(a) {
    return Math.hypot(a[0], a[1], a[2]);
  }

  function vNorm(a) {
    const l = Math.hypot(a[0], a[1], a[2]);
    if (l < 1e-8) return [0, 1, 0];
    return [a[0] / l, a[1] / l, a[2] / l];
  }

  // Tạo hệ trục trực chuẩn (u, up, w) xoay quanh trục up
  function flowerFrame(axis, spin) {
    const up = vNorm(axis);
    const ref = Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const t0 = vNorm(vCross(ref, up));
    const b0 = vCross(up, t0);
    const c = Math.cos(spin);
    const s = Math.sin(spin);
    const right = [
      t0[0] * c + b0[0] * s,
      t0[1] * c + b0[1] * s,
      t0[2] * c + b0[2] * s
    ];
    const fwd = [
      -t0[0] * s + b0[0] * c,
      -t0[1] * s + b0[1] * c,
      -t0[2] * s + b0[2] * c
    ];
    return { right, up, fwd };
  }

  // Biến đổi tọa độ cục bộ sang thế giới theo frame
  function toWorld(frame, lx, ly, lz, origin) {
    return [
      origin[0] + frame.right[0] * lx + frame.up[0] * ly + frame.fwd[0] * lz,
      origin[1] + frame.right[1] * lx + frame.up[1] * ly + frame.fwd[1] * lz,
      origin[2] + frame.right[2] * lx + frame.up[2] * ly + frame.fwd[2] * lz
    ];
  }

  // Tính pháp tuyến cho lưới bề mặt 2D (rows x cols x 3)
  function computeSheetNormals(grid, rows, cols) {
    const norms = new Float32Array(rows * cols * 3);
    for (let r = 0; r < rows; r++) {
      const r0 = Math.max(0, r - 1);
      const r1 = Math.min(rows - 1, r + 1);
      for (let c = 0; c < cols; c++) {
        const c0 = Math.max(0, c - 1);
        const c1 = Math.min(cols - 1, c + 1);

        const iR0 = (r0 * cols + c) * 3;
        const iR1 = (r1 * cols + c) * 3;
        const iC0 = (r * cols + c0) * 3;
        const iC1 = (r * cols + c1) * 3;

        const drx = grid[iR1] - grid[iR0];
        const dry = grid[iR1 + 1] - grid[iR0 + 1];
        const drz = grid[iR1 + 2] - grid[iR0 + 2];

        const dcx = grid[iC1] - grid[iC0];
        const dcy = grid[iC1 + 1] - grid[iC0 + 1];
        const dcz = grid[iC1 + 2] - grid[iC0 + 2];

        let nx = dry * dcz - drz * dcy;
        let ny = drz * dcx - drx * dcz;
        let nz = drx * dcy - dry * dcx;
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-8) {
          nx /= len;
          ny /= len;
          nz /= len;
        } else {
          nx = 0;
          ny = 1;
          nz = 0;
        }

        const idx = (r * cols + c) * 3;
        norms[idx] = nx;
        norms[idx + 1] = ny;
        norms[idx + 2] = nz;
      }
    }
    return norms;
  }

  // Ma trận 4x4 (column-major cho WebGL)
  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad * 0.5);
    const nf = 1.0 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ]);
  }

  function mat4LookAt(eye, target, up) {
    const z = vNorm(vSub(eye, target));
    const x = vNorm(vCross(up, z));
    const y = vCross(z, x);
    return new Float32Array([
      x[0], y[0], z[0], 0,
      x[1], y[1], z[1], 0,
      x[2], y[2], z[2], 0,
      -vDot(x, eye), -vDot(y, eye), -vDot(z, eye), 1
    ]);
  }

  function mat4RotateY(a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return new Float32Array([
      c, 0, -s, 0,
      0, 1, 0, 0,
      s, 0, c, 0,
      0, 0, 0, 1
    ]);
  }

  function mat4RotateX(a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return new Float32Array([
      1, 0, 0, 0,
      0, c, s, 0,
      0, -s, c, 0,
      0, 0, 0, 1
    ]);
  }

  function mat4RotateZ(a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return new Float32Array([
      c, s, 0, 0,
      -s, c, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1
    ]);
  }

  function mat4Mul(a, b) {
    const out = new Float32Array(16);
    for (let col = 0; col < 4; col++) {
      const b0 = b[col * 4];
      const b1 = b[col * 4 + 1];
      const b2 = b[col * 4 + 2];
      const b3 = b[col * 4 + 3];
      out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
      out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
      out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  }

  // Hỗ trợ màu RGB (0..1)
  function rgb(r, g, b) {
    return [r / 255, g / 255, b / 255];
  }

  function mixRgb(a, b, t) {
    const k = clamp(t, 0, 1);
    return [
      a[0] + (b[0] - a[0]) * k,
      a[1] + (b[1] - a[1]) * k,
      a[2] + (b[2] - a[2]) * k
    ];
  }

  function scaleRgb(a, s) {
    return [clamp(a[0] * s, 0, 1), clamp(a[1] * s, 0, 1), clamp(a[2] * s, 0, 1)];
  }

  // Đánh giá đường cong Bézier bậc 3
  function cubicBezier(p0, p1, p2, p3, t) {
    const it = 1 - t;
    const it2 = it * it;
    const t2 = t * t;
    const w0 = it2 * it;
    const w1 = 3 * it2 * t;
    const w2 = 3 * it * t2;
    const w3 = t2 * t;
    return [
      p0[0] * w0 + p1[0] * w1 + p2[0] * w2 + p3[0] * w3,
      p0[1] * w0 + p1[1] * w1 + p2[1] * w2 + p3[1] * w3,
      p0[2] * w0 + p1[2] * w1 + p2[2] * w2 + p3[2] * w3
    ];
  }

  function cubicBezierTangent(p0, p1, p2, p3, t) {
    const it = 1 - t;
    const w0 = 3 * it * it;
    const w1 = 6 * it * t;
    const w2 = 3 * t * t;
    return vNorm([
      (p1[0] - p0[0]) * w0 + (p2[0] - p1[0]) * w1 + (p3[0] - p2[0]) * w2,
      (p1[1] - p0[1]) * w0 + (p2[1] - p1[1]) * w1 + (p3[1] - p2[1]) * w2,
      (p1[2] - p0[2]) * w0 + (p2[2] - p1[2]) * w1 + (p3[2] - p2[2]) * w2
    ]);
  }

  NS.Math = {
    TAU,
    clamp,
    lerp,
    smoothstep,
    degToRad,
    linspace,
    createRng,
    evalLagrange,
    vec3,
    vAdd,
    vSub,
    vScale,
    vDot,
    vCross,
    vLen,
    vNorm,
    flowerFrame,
    toWorld,
    computeSheetNormals,
    mat4Perspective,
    mat4LookAt,
    mat4RotateX,
    mat4RotateY,
    mat4RotateZ,
    mat4Mul,
    rgb,
    mixRgb,
    scaleRgb,
    cubicBezier,
    cubicBezierTangent
  };
})();
