(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});
  const M = NS.Math;

  const VERT_SRC = `
    attribute vec3 aPosClosed;  // normalized Int16 * 3.2
    attribute vec3 aPosOpen;    // normalized Int16 * 3.2
    attribute vec3 aPosStart;   // normalized Int16 * 3.8
    attribute vec2 aDelaySize;  // normalized Int16: x * 4.0, y * 0.16
    attribute vec2 aSeedGloss;  // normalized Uint8: x = seed, y = gloss
    attribute vec3 aNormClosed; // normalized Int8
    attribute vec3 aNormOpen;   // normalized Int8
    attribute vec3 aColor;      // normalized Uint8

    uniform mat4 uModel;
    uniform mat4 uView;
    uniform mat4 uProj;
    uniform float uTime;
    uniform float uBloom;
    uniform float uPointScale;
    uniform float uMaxPointSize;

    varying vec3 vColor;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying float vGloss;
    varying float vSeed;
    varying float vAlpha;
    varying float vIsAmbient;
    varying float vPointSize;

    float easeOutCubic(float t) {
      float f = 1.0 - t;
      return 1.0 - f * f * f;
    }

    void main() {
      vec3 posClosed = aPosClosed * 3.2;
      float delay = aDelaySize.x * 4.0;
      float beadSize = aDelaySize.y * 0.16;

      vSeed = aSeedGloss.x;
      vGloss = aSeedGloss.y;
      vColor = aColor;

      if (delay < -0.5) {
        // Hạt bụi lấp lánh trôi lơ lửng xung quanh
        vIsAmbient = 1.0;
        float speed = aNormClosed.x * 0.5;
        float phase = (aNormClosed.y + 1.0) * 3.14159265;
        float drift = aNormClosed.z * 0.5;

        vec3 p = posClosed;
        float span = 4.6;
        p.y = mod(p.y + uTime * speed + 2.3, span) - 2.3;
        p.x += sin(uTime * 0.7 + phase) * drift;
        p.z += cos(uTime * 0.55 + phase * 1.3) * drift;

        vec4 wp = vec4(p, 1.0);
        vec4 vp = uView * wp;
        gl_Position = uProj * vp;
        vWorldPos = wp.xyz;
        vNormal = vec3(0.0, 1.0, 0.0);

        float twinkleBase = max(0.0001, 0.5 + 0.5 * sin(uTime * 2.4 + phase * 3.0));
        float twinkle = 0.25 + 0.75 * pow(twinkleBase, 2.0);
        float edgeFade = smoothstep(-2.3, -1.4, p.y) * smoothstep(2.3, 1.4, p.y);
        float appear = smoothstep(0.0, 1.2, uTime);
        vAlpha = twinkle * edgeFade * appear * 0.72;

        float dist = max(-vp.z, 0.2);
        float aps = clamp((beadSize * uPointScale) / dist, 1.15, uMaxPointSize * 0.45);
        gl_PointSize = aps;
        vPointSize = aps;
        return;
      }

      vIsAmbient = 0.0;
      float duration = 0.78;
      float rawP = (uTime - delay) / duration;
      if (rawP <= 0.0) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 0.0;
        vAlpha = 0.0;
        vNormal = vec3(0.0, 1.0, 0.0);
        vWorldPos = vec3(0.0);
        vPointSize = 0.0;
        return;
      }

      float p = clamp(rawP, 0.0, 1.0);
      float e = easeOutCubic(p);

      vec3 posOpen = aPosOpen * 3.2;
      vec3 posStart = aPosStart * 3.8;

      vec3 targetPos = mix(posClosed, posOpen, uBloom);
      vec3 targetNorm = normalize(mix(aNormClosed, aNormOpen, uBloom) + vec3(0.00001));

      float sway = sin(uTime * 1.35 + targetPos.y * 1.1) * 0.008 * smoothstep(-0.6, 1.2, targetPos.y);
      targetPos.x += sway;

      vec3 pos = mix(posStart, targetPos, e);
      float swirl = (1.0 - e) * 0.14 * sin(vSeed * 40.0 + p * 4.0);
      pos.x += swirl;

      vec4 wp = uModel * vec4(pos, 1.0);
      vec4 vp = uView * wp;
      gl_Position = uProj * vp;

      vWorldPos = wp.xyz;
      vNormal = normalize(mat3(uModel) * targetNorm + vec3(0.00001));
      vAlpha = 1.0;

      float pop = smoothstep(0.0, 0.35, p);
      float dist = max(-vp.z, 0.2);
      float ps = clamp((beadSize * uPointScale * pop) / dist, 1.0, uMaxPointSize);
      gl_PointSize = ps;
      vPointSize = ps;
    }
  `;

  const FRAG_SRC = `
    uniform vec3 uCamPos;
    uniform float uTime;

    varying vec3 vColor;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying float vGloss;
    varying float vSeed;
    varying float vAlpha;
    varying float vIsAmbient;
    varying float vPointSize;

    void main() {
      vec2 uv = gl_PointCoord * 2.0 - 1.0;

      if (vIsAmbient > 0.5) {
        float box = max(abs(uv.x), abs(uv.y));
        float soft = 1.0 - smoothstep(0.45, 1.0, box);
        float a = clamp(soft * vAlpha, 0.0, 1.0);
        if (a < 0.02) discard;
        vec3 c = min(vec3(1.0), vColor * (0.95 + 0.35 * soft));
        gl_FragColor = vec4(c * a, a);
        return;
      }

      if (vAlpha < 0.5) discard;

      float edge = max(abs(uv.x), abs(uv.y));
      float corner = abs(uv.x) + abs(uv.y);
      if (vPointSize > 3.2 && corner > 1.88) discard;

      vec3 N = normalize(vNormal);
      vec3 V = normalize(uCamPos - vWorldPos);
      float isInnerPaper = 0.0;
      if (dot(N, V) < 0.0) {
        N = -N;
        if (vGloss < 0.14) isInnerPaper = 1.0;
      }

      vec3 L1 = normalize(vec3(-0.52, 0.82, 0.68));
      float diff1 = max(dot(N, L1), 0.0);

      vec3 L2 = normalize(vec3(0.78, 0.18, 0.42));
      float diff2 = max(dot(N, L2), 0.0);

      vec3 L3 = normalize(vec3(0.08, 0.78, -0.76));
      float ndotv = clamp(dot(N, V), 0.0, 1.0);
      float rim = pow(max(0.0001, 1.0 - ndotv), 2.6) * (0.35 + 0.65 * max(dot(N, L3), 0.0));

      vec3 ambient = vec3(0.28, 0.23, 0.22);
      vec3 light = ambient
        + vec3(0.96, 0.90, 0.86) * diff1 * 0.88
        + vec3(0.46, 0.40, 0.44) * diff2 * 0.45;
      if (isInnerPaper > 0.5) {
        // Mặt trong phễu giấy gói trầm ấm hơn nhẹ và phảng phất ánh hồng từ hoa
        light *= vec3(0.84, 0.75, 0.74);
        rim *= 0.42;
      }

      vec3 H = normalize(L1 + V);
      float specPow = mix(10.0, 44.0, vGloss);
      float spec = pow(max(0.0001, dot(N, H)), specPow) * vGloss * 0.70;

      // Mặt vát diamond-art tự dịu lại khi hạt siêu nhỏ
      float facetWeight = smoothstep(1.6, 4.8, vPointSize);
      float bevel = (-uv.x - uv.y) * 0.095 * smoothstep(0.22, 0.9, edge) * facetWeight;
      float seam = 1.0 - (0.15 * facetWeight) * smoothstep(0.76, 1.0, edge);

      float sparkleBase = max(0.0001, sin(uTime * 1.9 + vSeed * 91.7 + ndotv * 5.0));
      float sparkleWave = pow(sparkleBase, 38.0);
      float sparkle = sparkleWave * step(0.84, vSeed) * (0.30 + 0.46 * vGloss);

      vec3 col = vColor * light + vec3(1.0, 0.93, 0.94) * (spec + sparkle) + vColor * rim * 0.42;
      col = (col + bevel) * seam;

      col = max(col, vec3(0.0));
      col = col / (col + vec3(0.42));
      col = pow(max(col, vec3(0.0001)), vec3(0.88));

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Shader compile error: ' + err);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const err = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error('Program link error: ' + err);
    }
    return prog;
  }

  class BouquetRenderer {
    constructor(canvas, bouquetData) {
      this.canvas = canvas;
      const opts = {
        antialias: false,
        alpha: true,
        depth: true,
        premultipliedAlpha: true,
        powerPreference: 'high-performance'
      };
      this.gl =
        canvas.getContext('webgl', opts) ||
        canvas.getContext('webgl', { alpha: true }) ||
        canvas.getContext('experimental-webgl', { alpha: true }) ||
        canvas.getContext('webgl2', { alpha: true });

      if (!this.gl) {
        throw new Error('WebGL unavailable');
      }

      const gl = this.gl;
      this.mainCount = 0;
      this.ambientCount = 0;
      this.fov = M.degToRad(38);
      const sizeRange = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
      this.maxPointSize = Math.min((sizeRange && sizeRange[1]) || 48, 48);

      const fragHigh =
        gl.getShaderPrecisionFormat &&
        gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      const prec = fragHigh && fragHigh.precision > 0 ? 'highp' : 'mediump';
      const precHeader = 'precision ' + prec + ' float;\n';

      this.program = createProgram(gl, precHeader + VERT_SRC, precHeader + FRAG_SRC);
      gl.useProgram(this.program);

      this.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);

      const stride = 36;
      const bindAttr = (name, size, type, normalized, offset) => {
        const loc = gl.getAttribLocation(this.program, name);
        if (loc >= 0) {
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, size, type, normalized, stride, offset);
        }
      };

      bindAttr('aPosClosed',  3, gl.SHORT, true, 0);
      bindAttr('aPosOpen',    3, gl.SHORT, true, 6);
      bindAttr('aPosStart',   3, gl.SHORT, true, 12);
      bindAttr('aDelaySize',  2, gl.SHORT, true, 18);
      bindAttr('aSeedGloss',  2, gl.UNSIGNED_BYTE, true, 22);
      bindAttr('aNormClosed', 3, gl.BYTE, true, 24);
      bindAttr('aNormOpen',   3, gl.BYTE, true, 28);
      bindAttr('aColor',      3, gl.UNSIGNED_BYTE, true, 32);

      this.uniforms = {
        uModel: gl.getUniformLocation(this.program, 'uModel'),
        uView: gl.getUniformLocation(this.program, 'uView'),
        uProj: gl.getUniformLocation(this.program, 'uProj'),
        uTime: gl.getUniformLocation(this.program, 'uTime'),
        uBloom: gl.getUniformLocation(this.program, 'uBloom'),
        uPointScale: gl.getUniformLocation(this.program, 'uPointScale'),
        uMaxPointSize: gl.getUniformLocation(this.program, 'uMaxPointSize'),
        uCamPos: gl.getUniformLocation(this.program, 'uCamPos')
      };

      gl.clearColor(0.0, 0.0, 0.0, 0.0);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.resize();

      if (bouquetData) {
        this.setData(bouquetData);
      }
    }

    setData(bouquetData) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      // Xóa cờ lỗi cũ trước khi cấp phát VRAM
      gl.getError();
      gl.bufferData(gl.ARRAY_BUFFER, bouquetData.bytes, gl.STATIC_DRAW);
      const err = gl.getError();
      if (err === gl.OUT_OF_MEMORY) {
        throw new Error('OUT_OF_MEMORY');
      }
      this.mainCount = bouquetData.mainCount;
      this.ambientCount = bouquetData.ambientCount;
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = this.canvas.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      this.aspect = this.canvas.width / this.canvas.height;
      this.proj = M.mat4Perspective(this.fov, this.aspect, 0.1, 40.0);
      this.pointScale = this.canvas.height / (2.0 * Math.tan(this.fov * 0.5));
    }

    render(time, yaw, pitch, distance) {
      const gl = this.gl;
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (this.mainCount <= 0) return;

      const bloom = M.smoothstep(1.6, 4.4, time);
      const baseTiltZ = M.degToRad(-10);
      const model = M.mat4Mul(M.mat4RotateY(yaw), M.mat4RotateZ(baseTiltZ));

      const target = [0.02, 0.14, 0.0];
      const cosP = Math.cos(pitch);
      const eye = [target[0], target[1] + Math.sin(pitch) * distance, target[2] + cosP * distance];
      const view = M.mat4LookAt(eye, target, [0, 1, 0]);

      gl.useProgram(this.program);
      gl.uniformMatrix4fv(this.uniforms.uModel, false, model);
      gl.uniformMatrix4fv(this.uniforms.uView, false, view);
      gl.uniformMatrix4fv(this.uniforms.uProj, false, this.proj);
      gl.uniform1f(this.uniforms.uTime, time);
      gl.uniform1f(this.uniforms.uBloom, bloom);
      gl.uniform1f(this.uniforms.uPointScale, this.pointScale);
      gl.uniform1f(this.uniforms.uMaxPointSize, this.maxPointSize);
      gl.uniform3f(this.uniforms.uCamPos, eye[0], eye[1], eye[2]);

      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.drawArrays(gl.POINTS, 0, this.mainCount);

      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.drawArrays(gl.POINTS, this.mainCount, this.ambientCount);
      gl.depthMask(true);
    }
  }

  // Dự phòng Canvas 2D + Z-buffer (đọc trực tiếp định dạng nén 36 byte)
  class Canvas2DRenderer {
    constructor(canvas, bouquetData) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: true });
      if (!this.ctx) {
        throw new Error('Canvas 2D unavailable');
      }
      this.i16 = null;
      this.i8 = null;
      this.u8 = null;
      this.mainCount = 0;
      this.ambientCount = 0;
      this.step = 1;
      this.fov = M.degToRad(38);
      this.w = 1;
      this.h = 1;
      this.imgData = null;
      this.pixels = null;
      this.zbuf = null;

      this.L1 = M.vNorm([-0.52, 0.82, 0.68]);
      this.L2 = M.vNorm([0.78, 0.18, 0.42]);
      this.L3 = M.vNorm([0.08, 0.78, -0.76]);
      this.resize();
      if (bouquetData) this.setData(bouquetData);
    }

    setData(bouquetData) {
      const buf = bouquetData.buffer;
      this.i16 = new Int16Array(buf);
      this.i8 = new Int8Array(buf);
      this.u8 = new Uint8Array(buf);
      this.mainCount = bouquetData.mainCount;
      this.ambientCount = bouquetData.ambientCount;
      this.step = Math.max(1, Math.round(this.mainCount / 42000));
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const rw = Math.max(1, rect.width);
      const rh = Math.max(1, rect.height);
      const scale = Math.min(1, 920 / Math.max(rw, rh));
      const w = Math.max(1, Math.floor(rw * scale));
      const h = Math.max(1, Math.floor(rh * scale));
      if (this.w !== w || this.h !== h) {
        this.w = w;
        this.h = h;
        this.canvas.width = w;
        this.canvas.height = h;
        this.imgData = this.ctx.createImageData(w, h);
        this.pixels = this.imgData.data;
        this.zbuf = new Float32Array(w * h);
      }
      this.pointScale = this.h / (2.0 * Math.tan(this.fov * 0.5));
    }

    render(time, yaw, pitch, distance) {
      if (!this.i16 || this.mainCount <= 0) return;
      const w = this.w, h = this.h;
      const halfW = w * 0.5, halfH = h * 0.5;
      const pixels = this.pixels, zbuf = this.zbuf;
      const i16 = this.i16, i8 = this.i8, u8 = this.u8;
      const psScale = this.pointScale;

      pixels.fill(0);
      zbuf.fill(1e9);

      const bloom = M.smoothstep(1.6, 4.4, time);
      const model = M.mat4Mul(M.mat4RotateY(yaw), M.mat4RotateZ(M.degToRad(-10)));
      const target = [0.02, 0.14, 0.0];
      const ex = target[0], ey = target[1] + Math.sin(pitch) * distance, ez = target[2] + Math.cos(pitch) * distance;
      const view = M.mat4LookAt([ex, ey, ez], target, [0, 1, 0]);
      const mv = M.mat4Mul(view, model);

      const m0 = model[0], m1 = model[1], m2 = model[2], m4 = model[4], m5 = model[5], m6 = model[6], m8 = model[8], m9 = model[9], m10 = model[10], m12 = model[12], m13 = model[13], m14 = model[14];
      const v0 = mv[0], v1 = mv[1], v2 = mv[2], v4 = mv[4], v5 = mv[5], v6 = mv[6], v8 = mv[8], v9 = mv[9], v10 = mv[10], v12 = mv[12], v13 = mv[13], v14 = mv[14];
      const L1x = this.L1[0], L1y = this.L1[1], L1z = this.L1[2];
      const L2x = this.L2[0], L2y = this.L2[1], L2z = this.L2[2];
      const L3x = this.L3[0], L3y = this.L3[1], L3z = this.L3[2];

      const kPos = 3.2 / 32767;
      const kStart = 3.8 / 32767;
      const kDelay = 4.0 / 32767;
      const kSize = 0.16 / 32767;
      const kNorm = 1 / 127;
      const kCol = 1 / 255;

      const sizeBoost = this.step > 1 ? Math.sqrt(this.step) * 0.92 : 1.0;
      const mainCount = this.mainCount;
      const step = this.step;

      for (let i = 0; i < mainCount; i += step) {
        const o16 = i * 18;
        const delay = i16[o16 + 9] * kDelay;
        const rawP = (time - delay) / 0.78;
        if (rawP <= 0) continue;

        const p = rawP >= 1 ? 1 : rawP;
        const f = 1 - p;
        const e = 1 - f * f * f;

        const pcx = i16[o16] * kPos, pcy = i16[o16 + 1] * kPos, pcz = i16[o16 + 2] * kPos;
        let tx = pcx + (i16[o16 + 3] * kPos - pcx) * bloom;
        const ty = pcy + (i16[o16 + 4] * kPos - pcy) * bloom;
        const tz = pcz + (i16[o16 + 5] * kPos - pcz) * bloom;

        tx += Math.sin(time * 1.35 + ty * 1.1) * 0.008 * M.smoothstep(-0.6, 1.2, ty);

        const o8 = i * 36;
        const seed = u8[o8 + 22] * kCol;
        const swirl = (1 - e) * 0.14 * Math.sin(seed * 40 + p * 4);
        const psx = i16[o16 + 6] * kStart, psy = i16[o16 + 7] * kStart, psz = i16[o16 + 8] * kStart;
        const lx = psx + (tx - psx) * e + swirl;
        const ly = psy + (ty - psy) * e;
        const lz = psz + (tz - psz) * e;

        const vz = v2 * lx + v6 * ly + v10 * lz + v14;
        const dist = -vz;
        if (dist <= 0.25) continue;

        const invZ = 1 / dist;
        const sx = halfW + (v0 * lx + v4 * ly + v8 * lz + v12) * psScale * invZ;
        const sy = halfH - (v1 * lx + v5 * ly + v9 * lz + v13) * psScale * invZ;

        const pop = p < 0.35 ? p / 0.35 : 1;
        const sz = Math.max(1.5, Math.min(20, i16[o16 + 10] * kSize * psScale * pop * invZ * sizeBoost));
        const rad = sz * 0.5;
        const x0 = Math.max(0, Math.floor(sx - rad));
        const x1 = Math.min(w - 1, Math.ceil(sx + rad));
        const y0 = Math.max(0, Math.floor(sy - rad));
        const y1 = Math.min(h - 1, Math.ceil(sy + rad));
        if (x0 > x1 || y0 > y1) continue;

        const tnx = (i8[o8 + 24] + (i8[o8 + 28] - i8[o8 + 24]) * bloom) * kNorm;
        const tny = (i8[o8 + 25] + (i8[o8 + 29] - i8[o8 + 25]) * bloom) * kNorm;
        const tnz = (i8[o8 + 26] + (i8[o8 + 30] - i8[o8 + 26]) * bloom) * kNorm;
        let nx = m0 * tnx + m4 * tny + m8 * tnz;
        let ny = m1 * tnx + m5 * tny + m9 * tnz;
        let nz = m2 * tnx + m6 * tny + m10 * tnz;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen; ny /= nLen; nz /= nLen;

        const wx = m0 * lx + m4 * ly + m8 * lz + m12;
        const wy = m1 * lx + m5 * ly + m9 * lz + m13;
        const wz = m2 * lx + m6 * ly + m10 * lz + m14;
        let vxW = ex - wx, vyW = ey - wy, vzW = ez - wz;
        const vLen = Math.hypot(vxW, vyW, vzW) || 1;
        vxW /= vLen; vyW /= vLen; vzW /= vLen;

        let ndv = nx * vxW + ny * vyW + nz * vzW;
        const isBack = ndv < 0;
        if (isBack) { nx = -nx; ny = -ny; nz = -nz; ndv = -ndv; }

        const diff1 = Math.max(0, nx * L1x + ny * L1y + nz * L1z);
        const diff2 = Math.max(0, nx * L2x + ny * L2y + nz * L2z);
        const diff3 = Math.max(0, nx * L3x + ny * L3y + nz * L3z);
        const rim = Math.pow(Math.max(0, 1 - ndv), 2.4) * (0.35 + 0.65 * diff3);

        const gloss = u8[o8 + 23] * kCol;
        let hx = L1x + vxW, hy = L1y + vyW, hz = L1z + vzW;
        const hLen = Math.hypot(hx, hy, hz) || 1;
        const spec = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hLen), 10 + 34 * gloss) * gloss * 0.70;

        const isInner = isBack && gloss < 0.14;
        const lr = (0.28 + 0.96 * diff1 * 0.88 + 0.46 * diff2 * 0.45) * (isInner ? 0.84 : 1.0);
        const lg = (0.23 + 0.90 * diff1 * 0.88 + 0.40 * diff2 * 0.45) * (isInner ? 0.75 : 1.0);
        const lb = (0.22 + 0.86 * diff1 * 0.88 + 0.44 * diff2 * 0.45) * (isInner ? 0.74 : 1.0);

        let cr = u8[o8 + 32] * kCol * (lr + rim * 0.42) + spec;
        let cg = u8[o8 + 33] * kCol * (lg + rim * 0.42) + spec * 0.93;
        let cb = u8[o8 + 34] * kCol * (lb + rim * 0.42) + spec * 0.94;
        cr /= cr + 0.42; cg /= cg + 0.42; cb /= cb + 0.42;

        const r8 = Math.min(255, (Math.pow(cr, 0.88) * 255) | 0);
        const g8 = Math.min(255, (Math.pow(cg, 0.88) * 255) | 0);
        const b8 = Math.min(255, (Math.pow(cb, 0.88) * 255) | 0);

        for (let py = y0; py <= y1; py++) {
          const row = py * w;
          for (let px = x0; px <= x1; px++) {
            const idx = row + px;
            if (dist < zbuf[idx]) {
              zbuf[idx] = dist;
              const pi = idx * 4;
              pixels[pi] = r8; pixels[pi + 1] = g8; pixels[pi + 2] = b8; pixels[pi + 3] = 255;
            }
          }
        }
      }

      this.ctx.putImageData(this.imgData, 0, 0);
    }
  }

  NS.Renderer = { BouquetRenderer, Canvas2DRenderer };
})();
