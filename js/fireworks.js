(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});
  const TAU = Math.PI * 2;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function rand(lo, hi) { return lo + Math.random() * (hi - lo); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
  function rgb(r, g, b) { return [r / 255, g / 255, b / 255]; }
  function dragToRate(d) { return Math.max(0.15, -60 * Math.log(d)); }
  function u8(v) { const x = (v * 255) | 0; return x < 0 ? 0 : x > 255 ? 255 : x; }

  function hslToRgb(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const hp = (((h % 360) + 360) % 360) / 60;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    let r = 0, g = 0, b = 0;
    if (hp < 1) { r = c; g = x; }
    else if (hp < 2) { r = x; g = c; }
    else if (hp < 3) { g = c; b = x; }
    else if (hp < 4) { g = x; b = c; }
    else if (hp < 5) { r = x; b = c; }
    else { r = c; b = x; }
    const m = l - c * 0.5;
    return [r + m, g + m, b + m];
  }

  // Tính vị trí chính xác theo công thức giải tích lực cản mũ (khớp tuyệt đối với Vertex Shader)
  function evalAnalyticPos(ox, oy, vx, vy, k, g, age) {
    const kk = k < 0.08 ? 0.08 : k;
    const invK = 1.0 / kk;
    const disp = (1.0 - Math.exp(-kk * age)) * invK;
    return [
      ox + vx * disp,
      oy + vy * disp + (g * invK) * (age - disp)
    ];
  }

  // Bảng màu pháo hoa nghệ thuật 3 tầng (đồng bộ tông tulip & lễ hội)
  const PALETTES = [
    { name: 'champagne', core: rgb(255, 253, 240), mid: rgb(255, 214, 108), tip: rgb(226, 118, 36),  accent: rgb(255, 242, 190) },
    { name: 'tulip',     core: rgb(255, 246, 248), mid: rgb(255, 118, 152), tip: rgb(196, 26, 72),   accent: rgb(255, 210, 224) },
    { name: 'coral',     core: rgb(255, 250, 240), mid: rgb(255, 154, 118), tip: rgb(238, 64, 114),  accent: rgb(255, 220, 130) },
    { name: 'amethyst',  core: rgb(252, 244, 255), mid: rgb(214, 138, 255), tip: rgb(134, 56, 224),  accent: rgb(255, 178, 220) },
    { name: 'sakura',    core: rgb(255, 250, 252), mid: rgb(255, 184, 206), tip: rgb(234, 96, 146),  accent: rgb(186, 248, 222) },
    { name: 'hanabi',    core: rgb(244, 254, 255), mid: rgb(104, 228, 255), tip: rgb(72, 118, 255),  accent: rgb(255, 218, 122) },
    { name: 'emerald',   core: rgb(246, 255, 248), mid: rgb(98, 242, 168),  tip: rgb(32, 158, 136),  accent: rgb(255, 226, 142) },
    { name: 'ruby',      core: rgb(255, 248, 248), mid: rgb(255, 72, 102),  tip: rgb(156, 16, 46),   accent: rgb(235, 240, 255) },
    { name: 'peach',     core: rgb(255, 252, 244), mid: rgb(255, 194, 146), tip: rgb(242, 112, 138), accent: rgb(255, 236, 188) },
    { name: 'royal',     core: rgb(255, 252, 240), mid: rgb(148, 198, 255), tip: rgb(248, 114, 178), accent: rgb(255, 216, 112) }
  ];

  // Bitmap 5x7 cho chữ 2027 (rải siêu mịn hàng trăm hạt mỗi ô)
  const FONT_2027 = {
    '2': ['01110','10001','00001','00110','01000','10000','11111'],
    '0': ['01110','10001','10011','10101','11001','10001','01110'],
    '7': ['11111','00001','00010','00100','01000','01000','01000']
  };

  const ARTISTIC_SHAPES = [
    'heart', 'heart',
    'butterfly', 'butterfly',
    'saturn', 'saturn',
    'tulip', 'tulip',
    'sakura', 'sakura',
    'star5', 'star5',
    'galaxy', 'galaxy',
    'kamuro', 'kamuro',
    'ghost', 'ghost',
    'crossette',
    'palm',
    'infinity',
    'smiley',
    'triple_pistil', 'triple_pistil'
  ];
  const FAN_SHAPES = ['kamuro', 'triple_pistil', 'ghost', 'sakura', 'star5', 'palm', 'crossette', 'heart'];
  const PAIR_SHAPES = ['heart', 'butterfly', 'saturn', 'tulip', 'sakura', 'star5', 'infinity', 'palm', 'crossette'];

  // Bit flags đóng gói vào byte aCol2Flags.w (shape = bits 0..1)
  const FL_TWINKLE = 4;
  const FL_GHOST   = 8;
  const FL_STROBE  = 16;

  // Định dạng đỉnh GPU Ring Buffer: 48 byte/hạt (12 float hoặc 48 uint8)
  //   0..7   : aOrigin    (2 x FLOAT: ox, oy)
  //   8..15  : aVel       (2 x FLOAT: vx, vy)
  //   16..31 : aTime      (4 x FLOAT: birthTime, life, dragRate, gravity)
  //   32..35 : aCol1Size  (4 x Uint8 norm: r1, g1, b1, size / 10.0)
  //   36..39 : aCol2Flags (4 x Uint8 norm: r2, g2, b2, shapeFlags / 255)
  //   40..43 : aCol3Seed  (4 x Uint8 norm: r3, g3, b3, seed)
  //   44..45 : aExtra     (2 x Uint8 norm: phase, alpha) + 2 pad
  const VTX_BYTES = 48;
  const VTX_FLOATS = 12;

  const QUAD_VERT = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FADE_FRAG = `
    uniform sampler2D uTex;
    uniform float uFade;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(uTex, vUv).rgb * uFade;
      c = max(c - vec3(0.0042), vec3(0.0));
      gl_FragColor = vec4(c, 1.0);
    }
  `;

  const DISPLAY_FRAG = `
    uniform sampler2D uTex;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(uTex, vUv).rgb;
      c = vec3(1.0) - exp(-c * 1.15);
      gl_FragColor = vec4(c, 1.0);
    }
  `;

  // Vertex Shader tính vật lý giải tích trực tiếp trên GPU cho 220.000 hạt (0% tải CPU)
  const PT_VERT = `
    attribute vec2 aOrigin;
    attribute vec2 aVel;
    attribute vec4 aTime;      // x: birth, y: life, z: dragRate, w: gravity
    attribute vec4 aCol1Size;  // rgb: core, a: size / 10.0
    attribute vec4 aCol2Flags; // rgb: mid,  a: shapeFlags / 255.0
    attribute vec4 aCol3Seed;  // rgb: tip,  a: seed
    attribute vec2 aExtra;     // x: phase, y: alpha

    uniform vec2 uRes;
    uniform float uDpr;
    uniform float uTime;
    uniform float uModeAlpha;
    uniform float uMaxPt;

    varying vec4 vColor;
    varying float vShape;
    varying float vSize;
    varying float vSeed;

    void main() {
      float age = uTime - aTime.x;
      float life = aTime.y;
      if (age < 0.0 || age >= life || life <= 0.001) {
        gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
        gl_PointSize = 0.0;
        vColor = vec4(0.0);
        vShape = 0.0;
        vSize = 0.0;
        vSeed = 0.0;
        return;
      }

      float fb = floor(aCol2Flags.a * 255.0 + 0.5);
      float shape = mod(fb, 4.0);
      float fTwinkle = mod(floor(fb / 4.0), 2.0);
      float fGhost   = mod(floor(fb / 8.0), 2.0);
      float fStrobe  = mod(floor(fb / 16.0), 2.0);

      float k = max(aTime.z, 0.08);
      float invK = 1.0 / k;
      float disp = (1.0 - exp(-k * age)) * invK;
      vec2 pos = aOrigin + aVel * disp;
      pos.y += (aTime.w * invK) * (age - disp);

      float t = age / life;
      float seed = aCol3Seed.a;
      float phase = aExtra.x;
      float baseAlpha = aExtra.y;

      vec3 c1 = aCol1Size.rgb;
      vec3 c2 = aCol2Flags.rgb;
      vec3 c3 = aCol3Seed.rgb;
      vec3 col;

      if (fGhost > 0.5) {
        float waveT = clamp((t - 0.16 - phase * 0.48) * 3.0, 0.0, 1.0);
        vec3 baseC = mix(c1, c2, clamp(t * 5.0, 0.0, 1.0));
        col = mix(baseC, c3, waveT);
      } else if (t < 0.20) {
        col = mix(c1, c2, t * 5.0);
      } else {
        col = mix(c2, c3, (t - 0.20) * 1.25);
      }

      float a = baseAlpha * (1.0 - t * t) * uModeAlpha;
      if (fStrobe > 0.5 && t > 0.22) {
        float st = step(0.52, sin(uTime * 34.0 + seed * 120.0));
        a *= (0.18 + 0.92 * st);
        col = mix(col, vec3(1.0, 0.99, 0.96), st * 0.45);
      } else if (fTwinkle > 0.5 && t > 0.28) {
        float flick = 0.28 + 0.72 * abs(sin(uTime * 22.0 + seed * 97.3));
        a *= flick;
      }

      float rawSize = aCol1Size.a * 10.0;
      if (shape > 2.5) {
        // Flash / quầng chớp nổ
        rawSize *= 46.0;
        a = baseAlpha * (1.0 - t) * (1.0 - t) * uModeAlpha;
        col = c2;
      } else if (t > 0.72) {
        rawSize *= (1.28 - t * 0.48);
      }

      vec2 ndc = (pos / uRes) * 2.0 - 1.0;
      gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
      float ps = clamp(rawSize * uDpr, 1.0, uMaxPt);
      gl_PointSize = ps;
      vColor = vec4(col, a);
      vShape = shape;
      vSize = ps;
      vSeed = seed;
    }
  `;

  // Fragment Shader vát cạnh diamond-art đồng bộ hoàn toàn với bó hoa tulip 3D
  const PT_FRAG = `
    varying vec4 vColor;
    varying float vShape;
    varying float vSize;
    varying float vSeed;

    void main() {
      if (vColor.a < 0.02) discard;
      vec2 uv = gl_PointCoord * 2.0 - 1.0;

      if (vShape > 2.5) {
        float d = length(uv);
        if (d > 1.0) discard;
        float g = pow(max(0.0001, 1.0 - d), 2.5);
        gl_FragColor = vec4(vColor.rgb, vColor.a * g);
        return;
      }

      if (vShape > 1.5) {
        // Sao kim cương 4 cánh lấp lánh
        float ax = abs(uv.x);
        float ay = abs(uv.y);
        float crossH = max(0.0, 1.0 - ax * 1.05) * max(0.0, 1.0 - ay * 4.0);
        float crossV = max(0.0, 1.0 - ay * 1.05) * max(0.0, 1.0 - ax * 4.0);
        float core = 1.0 - smoothstep(0.16, 0.56, max(ax, ay));
        float m = clamp(max(core, max(crossH, crossV)), 0.0, 1.0);
        if (m < 0.03) discard;
        vec3 col = mix(vColor.rgb, vec3(1.0, 0.99, 0.96), core * 0.68);
        gl_FragColor = vec4(col, vColor.a * m);
        return;
      }

      if (vShape > 0.5) {
        // Hạt pixel vuông phát sáng mềm
        float box = max(abs(uv.x), abs(uv.y));
        float m = 1.0 - smoothstep(0.28, 1.0, box);
        if (m < 0.02) discard;
        vec3 col = vColor.rgb * (0.94 + 0.36 * (1.0 - box));
        gl_FragColor = vec4(col, vColor.a * m);
        return;
      }

      // Hạt pixel diamond-art sắc nét có mặt vát sáng/tối như bó hoa
      float edge = max(abs(uv.x), abs(uv.y));
      float corner = abs(uv.x) + abs(uv.y);
      if (vSize > 3.0 && corner > 1.88) discard;
      float facetW = smoothstep(1.5, 4.4, vSize);
      float bevel = (-uv.x - uv.y) * 0.11 * smoothstep(0.20, 0.90, edge) * facetW;
      float seam = 1.0 - (0.14 * facetW) * smoothstep(0.76, 1.0, edge);
      float coreHi = 1.0 - smoothstep(0.22, 0.85, edge);
      vec3 col = max(vec3(0.0), (vColor.rgb + vec3(0.14) * coreHi * vColor.a + bevel) * seam);
      gl_FragColor = vec4(col, vColor.a);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Fireworks shader error: ' + err);
    }
    return sh;
  }

  function linkProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const err = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error('Fireworks link error: ' + err);
    }
    return prog;
  }

  // Staging buffer ghi nhanh các hạt mới sinh rồi đẩy lên GPU Ring Buffer
  class StagingBatch {
    constructor(maxVerts) {
      this.cap = maxVerts;
      this.count = 0;
      this.buf = new ArrayBuffer(maxVerts * VTX_BYTES);
      this.f32 = new Float32Array(this.buf);
      this.u8 = new Uint8Array(this.buf);
    }

    push(ox, oy, vx, vy, birth, life, dragRate, grav, c1, c2, c3, size, shapeFlags, seed, phase, alpha) {
      if (this.count >= this.cap) return;
      const idx = this.count++;
      const of = idx * VTX_FLOATS;
      const ob = idx * VTX_BYTES;
      const f = this.f32;
      const b = this.u8;

      f[of]     = ox;
      f[of + 1] = oy;
      f[of + 2] = vx;
      f[of + 3] = vy;
      f[of + 4] = birth;
      f[of + 5] = life;
      f[of + 6] = dragRate;
      f[of + 7] = grav;

      b[ob + 32] = u8(c1[0]);
      b[ob + 33] = u8(c1[1]);
      b[ob + 34] = u8(c1[2]);
      b[ob + 35] = u8(size * 0.1);

      b[ob + 36] = u8(c2[0]);
      b[ob + 37] = u8(c2[1]);
      b[ob + 38] = u8(c2[2]);
      b[ob + 39] = shapeFlags & 255;

      b[ob + 40] = u8(c3[0]);
      b[ob + 41] = u8(c3[1]);
      b[ob + 42] = u8(c3[2]);
      b[ob + 43] = u8(seed);

      b[ob + 44] = u8(phase);
      b[ob + 45] = u8(alpha);
    }

    reset() {
      this.count = 0;
    }
  }

  class FireworksWebGLBackend {
    constructor(canvas, maxSparks) {
      this.canvas = canvas;
      this.maxSparks = maxSparks;
      this.writeHead = 0;
      this.activeSpan = 0;

      const gl =
        canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' }) ||
        canvas.getContext('webgl') ||
        canvas.getContext('experimental-webgl');
      if (!gl) throw new Error('WebGL unavailable for fireworks');
      this.gl = gl;

      const fragHigh = gl.getShaderPrecisionFormat && gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      const prec = fragHigh && fragHigh.precision > 0 ? 'highp' : 'mediump';
      const header = 'precision ' + prec + ' float;\n';

      const sizeRange = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
      this.maxPt = Math.min((sizeRange && sizeRange[1]) || 64, 300);

      this.progFade = linkProgram(gl, header + QUAD_VERT, header + FADE_FRAG);
      this.progDisplay = linkProgram(gl, header + QUAD_VERT, header + DISPLAY_FRAG);
      this.progPt = linkProgram(gl, header + PT_VERT, header + PT_FRAG);

      this.quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      this.ringBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuf);
      // Khởi tạo toàn 0 (life = 0 => vertex shader bỏ qua ngay)
      gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(maxSparks * VTX_BYTES), gl.DYNAMIC_DRAW);

      this.loc = {
        fadePos: gl.getAttribLocation(this.progFade, 'aPos'),
        fadeTex: gl.getUniformLocation(this.progFade, 'uTex'),
        fadeVal: gl.getUniformLocation(this.progFade, 'uFade'),

        dispPos: gl.getAttribLocation(this.progDisplay, 'aPos'),
        dispTex: gl.getUniformLocation(this.progDisplay, 'uTex'),

        origin: gl.getAttribLocation(this.progPt, 'aOrigin'),
        vel:    gl.getAttribLocation(this.progPt, 'aVel'),
        time:   gl.getAttribLocation(this.progPt, 'aTime'),
        c1s:    gl.getAttribLocation(this.progPt, 'aCol1Size'),
        c2f:    gl.getAttribLocation(this.progPt, 'aCol2Flags'),
        c3s:    gl.getAttribLocation(this.progPt, 'aCol3Seed'),
        extra:  gl.getAttribLocation(this.progPt, 'aExtra'),

        uRes:       gl.getUniformLocation(this.progPt, 'uRes'),
        uDpr:       gl.getUniformLocation(this.progPt, 'uDpr'),
        uTime:      gl.getUniformLocation(this.progPt, 'uTime'),
        uModeAlpha: gl.getUniformLocation(this.progPt, 'uModeAlpha'),
        uMaxPt:     gl.getUniformLocation(this.progPt, 'uMaxPt')
      };

      this.fbos = [null, null];
      this.texs = [null, null];
      this.ping = 0;
      this.w = 1; this.h = 1; this.dpr = 1; this.pw = 1; this.ph = 1;
    }

    _createTarget(pw, ph) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pw, ph, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        throw new Error('Fireworks FBO incomplete: ' + status);
      }
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { fbo, tex };
    }

    setSize(w, h, dpr) {
      const gl = this.gl;
      this.w = w; this.h = h;
      this.dpr = Math.min(dpr, 1.75);
      const pw = Math.max(1, Math.floor(w * this.dpr));
      const ph = Math.max(1, Math.floor(h * this.dpr));
      if (pw === this.pw && ph === this.ph && this.fbos[0]) return;
      this.pw = pw; this.ph = ph;
      this.canvas.width = pw; this.canvas.height = ph;
      for (let i = 0; i < 2; i++) {
        if (this.fbos[i]) gl.deleteFramebuffer(this.fbos[i]);
        if (this.texs[i]) gl.deleteTexture(this.texs[i]);
        const t = this._createTarget(pw, ph);
        this.fbos[i] = t.fbo;
        this.texs[i] = t.tex;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    uploadBatch(batch) {
      const n = batch.count;
      if (n <= 0) return;
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuf);

      const cap = this.maxSparks;
      const first = Math.min(n, cap - this.writeHead);
      if (first > 0) {
        gl.bufferSubData(gl.ARRAY_BUFFER, this.writeHead * VTX_BYTES, new Uint8Array(batch.buf, 0, first * VTX_BYTES));
      }
      const rem = n - first;
      if (rem > 0) {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(batch.buf, first * VTX_BYTES, rem * VTX_BYTES));
      }
      this.writeHead = (this.writeHead + n) % cap;
      this.activeSpan = Math.min(cap, this.activeSpan + n);
      batch.reset();
    }

    render(time, dt, modeAlpha) {
      const gl = this.gl;
      if (!this.fbos[0]) return;

      const src = this.ping;
      const dst = 1 - this.ping;
      const fade = clamp(Math.pow(0.0010, dt), 0.54, 0.96);

      gl.viewport(0, 0, this.pw, this.ph);

      // 1. Làm mờ khung trước sang dst FBO
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos[dst]);
      gl.disable(gl.BLEND);
      gl.useProgram(this.progFade);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texs[src]);
      gl.uniform1i(this.loc.fadeTex, 0);
      gl.uniform1f(this.loc.fadeVal, fade);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(this.loc.fadePos);
      gl.vertexAttribPointer(this.loc.fadePos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // 2. Vẽ toàn bộ GPU Ring Buffer (cộng sáng additive)
      if (this.activeSpan > 0) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.useProgram(this.progPt);
        gl.uniform2f(this.loc.uRes, this.w, this.h);
        gl.uniform1f(this.loc.uDpr, this.dpr);
        gl.uniform1f(this.loc.uTime, time);
        gl.uniform1f(this.loc.uModeAlpha, modeAlpha);
        gl.uniform1f(this.loc.uMaxPt, this.maxPt);

        gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuf);
        const L = this.loc;
        const bind = (loc, sz, type, norm, off) => {
          if (loc >= 0) {
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, sz, type, norm, VTX_BYTES, off);
          }
        };
        bind(L.origin, 2, gl.FLOAT, false, 0);
        bind(L.vel,    2, gl.FLOAT, false, 8);
        bind(L.time,   4, gl.FLOAT, false, 16);
        bind(L.c1s,    4, gl.UNSIGNED_BYTE, true, 32);
        bind(L.c2f,    4, gl.UNSIGNED_BYTE, true, 36);
        bind(L.c3s,    4, gl.UNSIGNED_BYTE, true, 40);
        bind(L.extra,  2, gl.UNSIGNED_BYTE, true, 44);

        gl.drawArrays(gl.POINTS, 0, this.activeSpan);

        if (L.vel >= 0) gl.disableVertexAttribArray(L.vel);
        if (L.time >= 0) gl.disableVertexAttribArray(L.time);
        if (L.c1s >= 0) gl.disableVertexAttribArray(L.c1s);
        if (L.c2f >= 0) gl.disableVertexAttribArray(L.c2f);
        if (L.c3s >= 0) gl.disableVertexAttribArray(L.c3s);
        if (L.extra >= 0) gl.disableVertexAttribArray(L.extra);
      }

      // 3. Xuất ra màn hình kèm tone-map
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.BLEND);
      gl.useProgram(this.progDisplay);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texs[dst]);
      gl.uniform1i(this.loc.dispTex, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(this.loc.dispPos);
      gl.vertexAttribPointer(this.loc.dispPos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      this.ping = dst;
    }
  }

  // Dự phòng Canvas 2D nhẹ nếu máy tắt WebGL
  class FireworksCanvas2DBackend {
    constructor(canvas, maxSparks) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.cap = maxSparks;
      this.head = 0;
      this.buf = new ArrayBuffer(maxSparks * VTX_BYTES);
      this.f32 = new Float32Array(this.buf);
      this.u8 = new Uint8Array(this.buf);
      this.w = 1; this.h = 1; this.dpr = 1;
    }

    setSize(w, h, dpr) {
      this.w = w; this.h = h;
      this.dpr = Math.min(dpr, 1.5);
      this.canvas.width = Math.max(1, Math.floor(w * this.dpr));
      this.canvas.height = Math.max(1, Math.floor(h * this.dpr));
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.ctx.fillStyle = '#000';
      this.ctx.fillRect(0, 0, w, h);
    }

    uploadBatch(batch) {
      const n = batch.count;
      if (n <= 0) return;
      const cap = this.cap;
      const first = Math.min(n, cap - this.head);
      if (first > 0) this.u8.set(new Uint8Array(batch.buf, 0, first * VTX_BYTES), this.head * VTX_BYTES);
      const rem = n - first;
      if (rem > 0) this.u8.set(new Uint8Array(batch.buf, first * VTX_BYTES, rem * VTX_BYTES), 0);
      this.head = (this.head + n) % cap;
      batch.reset();
    }

    render(time, dt, modeAlpha) {
      const ctx = this.ctx;
      const fade = clamp(1 - Math.pow(0.0009, dt), 0.12, 0.42);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(0,0,0,' + fade.toFixed(3) + ')';
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.globalCompositeOperation = 'lighter';

      const f = this.f32, b = this.u8, cap = this.cap;
      for (let i = 0; i < cap; i++) {
        const of = i * VTX_FLOATS;
        const life = f[of + 5];
        if (life <= 0) continue;
        const age = time - f[of + 4];
        if (age < 0 || age >= life) continue;

        const ob = i * VTX_BYTES;
        const shape = b[ob + 39] & 3;
        const t = age / life;
        const k = Math.max(0.08, f[of + 6]);
        const invK = 1 / k;
        const disp = (1 - Math.exp(-k * age)) * invK;
        const x = f[of] + f[of + 2] * disp;
        const y = f[of + 1] + f[of + 3] * disp + (f[of + 7] * invK) * (age - disp);
        const a = (b[ob + 45] / 255) * (1 - t * t) * modeAlpha;
        if (a < 0.03) continue;

        ctx.fillStyle = 'rgb(' + b[ob + 36] + ',' + b[ob + 37] + ',' + b[ob + 38] + ')';
        if (shape === 3) {
          const rad = (b[ob + 35] / 255) * 230;
          ctx.globalAlpha = a * 0.25;
          ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.fill();
        } else {
          const sz = Math.max(1.5, (b[ob + 35] / 255) * 10);
          ctx.globalAlpha = a;
          ctx.fillRect(x - sz * 0.5, y - sz * 0.5, sz, sz);
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // ------------------------------------------------------------------
  // Engine chính: 220.000 hạt pixel nghệ thuật (10x v2) + kịch bản bắn
  // ------------------------------------------------------------------
  class PixelFireworks {
    constructor(canvas, audio, autoStart) {
      this.canvas = canvas;
      this.audio = audio || null;
      this.reducedMotion =
        window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      this.maxSparks = 220000;
      this.isWebGL = false;
      this.qualityScale = 1.0;

      this._initBackend();
      this.batch = new StagingBatch(this.isWebGL ? 48000 : 8000);

      this.rockets = [];
      this.queued = [];
      this.queuedSounds = [];
      this.w = 1; this.h = 1; this.dpr = 1;
      this.time = 0;
      this.mode = 'intro';
      this.codeCollapsed = false;
      this.nextCue = 0.6;
      this.cueIndex = 0;
      this.lastShape = '';

      this.resize();
      if (autoStart !== false) {
        this.celebrateOpening();
      } else {
        this.nextCue = 999999;
      }
    }

    _initBackend() {
      try {
        this.backend = new FireworksWebGLBackend(this.canvas, this.maxSparks);
        this.isWebGL = true;
      } catch (err) {
        console.warn('Pháo hoa chuyển sang Canvas 2D:', err);
        const fresh = this.canvas.cloneNode(false);
        this.canvas.parentNode.replaceChild(fresh, this.canvas);
        this.canvas = fresh;
        this.maxSparks = 5600;
        this.backend = new FireworksCanvas2DBackend(this.canvas, this.maxSparks);
        this.isWebGL = false;
      }
    }

    setQualityScale(scale) {
      this.qualityScale = clamp(scale || 1.0, 0.25, 1.35);
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || window.innerWidth));
      const h = Math.max(360, Math.round(rect.height || window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (this.w !== w || this.h !== h || this.dpr !== dpr) {
        this.w = w; this.h = h; this.dpr = dpr;
        try {
          this.backend.setSize(w, h, dpr);
        } catch (err) {
          console.warn('Lỗi resize FBO pháo hoa, chuyển Canvas 2D:', err);
          const fresh = this.canvas.cloneNode(false);
          this.canvas.parentNode.replaceChild(fresh, this.canvas);
          this.canvas = fresh;
          this.maxSparks = 5600;
          this.backend = new FireworksCanvas2DBackend(this.canvas, this.maxSparks);
          this.isWebGL = false;
          this.backend.setSize(w, h, dpr);
        }
      }
    }

    setMode(mode, codeCollapsed) {
      this.mode = mode === 'bouquet' ? 'bouquet' : 'intro';
      if (typeof codeCollapsed === 'boolean') this.codeCollapsed = codeCollapsed;
    }

    setCodeCollapsed(collapsed) { this.codeCollapsed = Boolean(collapsed); }

    _pickShape(pool) {
      const list = pool || ARTISTIC_SHAPES;
      let s = pick(list);
      if (s === this.lastShape && list.length > 1) s = pick(list);
      this.lastShape = s;
      return s;
    }

    _enqueue(delay, tx, ty, shape, big, palette) {
      this.queued.push({ delay, tx, ty, shape: shape || null, big: Boolean(big), palette: palette || null });
    }

    _scheduleSubSound(delay, normX, scale) {
      if (!this.audio) return;
      this.queuedSounds.push({ delay, normX, scale });
    }

    // Màn khai mạc khi mở trang
    celebrateOpening() {
      const w = this.w, h = this.h, compact = w < 640;
      if (this.reducedMotion) {
        this._enqueue(0.08, w * 0.22, h * 0.28, 'heart', true, PALETTES[1]);
        this._enqueue(0.50, w * 0.78, h * 0.26, 'kamuro', true, PALETTES[0]);
        return;
      }
      this._enqueue(0.06, w * (compact ? 0.20 : 0.17), h * 0.30, 'heart', true, PALETTES[1]);
      this._enqueue(0.24, w * (compact ? 0.80 : 0.83), h * 0.28, 'butterfly', true, PALETTES[3]);
      this._enqueue(0.48, w * 0.50, h * (compact ? 0.15 : 0.17), 'text_2027', true, PALETTES[0]);
      this._enqueue(0.84, w * (compact ? 0.26 : 0.21), h * 0.62, 'sakura', false, PALETTES[4]);
      this._enqueue(1.04, w * (compact ? 0.74 : 0.79), h * 0.60, 'saturn', false, PALETTES[5]);
      this.nextCue = 2.05;
    }

    // Loạt bắn quạt chào mừng
    celebrate(count, stagger) {
      const w = this.w, h = this.h;
      const n = this.reducedMotion ? 2 : Math.max(3, count || 5);
      const gap = stagger != null ? stagger : 0.14;
      const lowY = this.mode === 'bouquet' && !this.codeCollapsed ? 0.44 : 0.52;
      const shapes = ['tulip', 'heart', 'kamuro', 'butterfly', 'saturn'];
      for (let i = 0; i < n; i++) {
        const t = n > 1 ? i / (n - 1) : 0.5;
        const tx = w * (0.12 + t * 0.76);
        const arc = Math.sin(t * Math.PI);
        const ty = h * (lowY - arc * 0.22 + rand(-0.03, 0.03));
        const sh = i === Math.floor(n / 2) ? 'kamuro' : shapes[i % shapes.length];
        this._enqueue(i * gap, tx, ty, sh, i === Math.floor(n / 2) || i === 0 || i === n - 1);
      }
      this.nextCue = Math.max(this.nextCue, n * gap + 1.35);
    }

    _scheduleNextChoreography() {
      const w = this.w, h = this.h, compact = w < 640;
      const isBouquet = this.mode === 'bouquet';
      const maxY = isBouquet && !this.codeCollapsed ? 0.50 : 0.60;
      const slow = this.reducedMotion ? 2.2 : 1.0;

      const step = this.cueIndex % 7;
      this.cueIndex++;

      if (step === 0 || step === 3) {
        const sh = this._pickShape(PAIR_SHAPES);
        const pal = pick(PALETTES);
        const dx = compact ? rand(0.18, 0.24) : rand(0.24, 0.36);
        const ty = h * rand(0.18, maxY * 0.85);
        this._enqueue(0.0, w * (0.5 - dx), ty, sh, true, pal);
        this._enqueue(0.14, w * (0.5 + dx), ty + rand(-18, 18), sh, true, pal);
        this.nextCue = rand(1.45, 2.15) * slow;
      } else if (step === 1 || step === 4) {
        const sh = this._pickShape(ARTISTIC_SHAPES);
        const left = Math.random() < 0.5;
        const tx = compact ? w * rand(0.18, 0.82) : w * (left ? rand(0.11, 0.31) : rand(0.69, 0.89));
        const ty = h * rand(0.16, maxY * 0.92);
        this._enqueue(0.0, tx, ty, sh, true);
        if (!this.reducedMotion && Math.random() < 0.45) {
          const tx2 = compact ? w * rand(0.22, 0.78) : w * (left ? rand(0.70, 0.88) : rand(0.12, 0.30));
          this._enqueue(rand(0.28, 0.48), tx2, h * rand(0.14, maxY * 0.82), this._pickShape(ARTISTIC_SHAPES), false);
        }
        this.nextCue = rand(1.25, 1.85) * slow;
      } else if (step === 2) {
        const sh = this._pickShape(FAN_SHAPES);
        const pal = pick(PALETTES);
        const dir = Math.random() < 0.5 ? 1 : -1;
        const xs = dir > 0 ? [0.16, 0.50, 0.84] : [0.84, 0.50, 0.16];
        const ys = [0.34, isBouquet ? 0.15 : 0.17, 0.34];
        for (let i = 0; i < 3; i++) {
          this._enqueue(i * 0.16, w * xs[i], h * ys[i], i === 1 ? 'kamuro' : sh, i === 1, i === 1 ? PALETTES[0] : pal);
        }
        this.nextCue = rand(1.75, 2.45) * slow;
      } else if (step === 5) {
        const special = Math.random() < 0.50 ? 'text_2027' : pick(['tulip', 'butterfly', 'galaxy']);
        this._enqueue(0.0, w * 0.50 + rand(-w * 0.06, w * 0.06), h * (isBouquet ? 0.16 : 0.18), special, true, PALETTES[0]);
        if (!this.reducedMotion) {
          this._enqueue(0.32, w * 0.15, h * 0.38, 'palm', false, PALETTES[2]);
          this._enqueue(0.38, w * 0.85, h * 0.38, 'palm', false, PALETTES[2]);
        }
        this.nextCue = rand(1.95, 2.65) * slow;
      } else {
        const n = this.reducedMotion ? 2 : 5;
        const sh = pick(['ghost', 'triple_pistil', 'sakura', 'crossette']);
        for (let i = 0; i < n; i++) {
          const t = n > 1 ? i / (n - 1) : 0.5;
          this._enqueue(i * 0.11, w * (0.10 + t * 0.80), h * (0.40 - Math.sin(t * Math.PI) * 0.22), sh, i === 2);
        }
        this.nextCue = rand(2.1, 2.8) * slow;
      }
    }

    launch(targetX, targetY, forceBig, shape, palette) {
      const w = this.w, h = this.h, isBouquet = this.mode === 'bouquet', compact = w < 640;
      let tx = targetX, ty = targetY;
      if (tx == null) {
        tx = (!compact && Math.random() < 0.72)
          ? (Math.random() < 0.5 ? w * rand(0.09, 0.33) : w * rand(0.67, 0.91))
          : w * rand(0.14, 0.86);
      }
      if (ty == null) {
        const low = isBouquet && !this.codeCollapsed ? 0.48 : 0.56;
        const nearCenter = Math.abs(tx / w - 0.5) < 0.18;
        ty = h * (nearCenter ? rand(0.10, 0.24) : rand(0.12, low));
      }

      const startX = clamp(tx + rand(-w * 0.08, w * 0.08), 16, w - 16);
      const pal = palette || pick(PALETTES);
      const chosenShape = shape || this._pickShape(ARTISTIC_SHAPES);

      this.rockets.push({
        x: startX, y: h + 10, sx: startX, sy: h + 10, tx, ty,
        age: 0, flight: rand(0.56, 0.88),
        palette: pal, shape: chosenShape,
        big: Boolean(forceBig) || Math.random() < 0.40,
        wobbleFreq: rand(10, 18), wobbleAmp: rand(1.0, 2.8)
      });

      if (this.audio) {
        let style = 'whoosh';
        if (chosenShape === 'palm' || chosenShape === 'kamuro') style = 'heavy';
        else if (Math.random() < 0.26 || chosenShape === 'butterfly' || chosenShape === 'heart') style = 'whistle';
        this.audio.playLaunch(tx / w, style);
      }
    }

    _pushFlash(x, y, radiusPx, life, color, alpha) {
      // shape = 3 -> shader nhân size * 460 (size = 10 * 46)
      const encodedSize = clamp(radiusPx * 2 / 46, 0.2, 9.9);
      this.batch.push(x, y, 0, 0, this.time, life, 0.5, 0, color, color, color, encodedSize, 3, 0, 0, alpha);
    }

    // Rải hạt tàn vàng vi mô dọc theo quỹ đạo giải tích (tạo đuôi dày mịn kiểu pixel-art)
    _pushMicroTrail(ox, oy, vx, vy, birth, life, k, g, c2, c3, count) {
      const darkTip = [c3[0] * 0.38, c3[1] * 0.22, c3[2] * 0.14];
      for (let m = 1; m <= count; m++) {
        const dt = life * (0.14 + (0.72 * m) / (count + 1));
        const pos = evalAnalyticPos(ox, oy, vx, vy, k, g, dt);
        this.batch.push(
          pos[0] + rand(-0.8, 0.8), pos[1] + rand(-0.8, 0.8),
          rand(-10, 10), rand(-5, 16),
          birth + dt, rand(0.22, 0.52), 4.2, 42,
          c2, c2, darkTip,
          rand(0.9, 1.45), 0 | FL_TWINKLE, Math.random(), 0, 0.56
        );
      }
    }

    // Lên lịch sẵn cụm nổ tí tách (crackle) tại cuối quỹ đạo hạt
    _pushCrackle(ox, oy, vx, vy, birth, life, k, g, c2, count) {
      const pos = evalAnalyticPos(ox, oy, vx, vy, k, g, life);
      const white = [1, 0.99, 0.96];
      const tEnd = birth + life;
      for (let m = 0; m < count; m++) {
        const a = rand(0, TAU);
        const sp = rand(24, 78);
        this.batch.push(
          pos[0], pos[1], Math.cos(a) * sp, Math.sin(a) * sp,
          tEnd, rand(0.18, 0.38), 5.6, 58,
          white, m === 0 ? white : c2, c2,
          rand(1.05, 1.85), (m === 0 ? 2 : 0) | FL_STROBE, Math.random(), 0, 0.94
        );
      }
    }

    _emitCurve(x, y, pts, speedScale, rot, pal, opts) {
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const lifeMin = opts.lifeMin || 1.35, lifeMax = opts.lifeMax || 2.05;
      const k = dragToRate(opts.drag || 0.950);
      const grav = opts.grav != null ? opts.grav : 40;
      const baseSize = opts.size || 1.45;
      const jitter = opts.jitter != null ? opts.jitter : 0.022;
      const flags = opts.flags != null ? opts.flags : FL_TWINKLE;
      const c1 = opts.c1 || pal.core, c2 = opts.c2 || pal.mid, c3 = opts.c3 || pal.tip;
      const alpha = opts.alpha != null ? opts.alpha : 0.90;
      const now = this.time;
      const batch = this.batch;
      const starCh = opts.starChance || 0.06;

      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const jx = pt[0] + (Math.random() * 2 - 1) * jitter;
        const jy = pt[1] + (Math.random() * 2 - 1) * jitter;
        const vx = (jx * cr - jy * sr) * speedScale;
        const vy = (jx * sr + jy * cr) * speedScale;
        const pc2 = pt[2] || c2;
        const pc3 = pt[3] || c3;
        const r = Math.random();
        const sh = r < starCh ? 2 : (r < 0.72 ? 0 : 1);
        const sz = baseSize * (sh === 2 ? 1.85 : rand(0.75, 1.28));
        batch.push(
          x + (Math.random() - 0.5) * 1.5, y + (Math.random() - 0.5) * 1.5,
          vx, vy, now, rand(lifeMin, lifeMax), k, grav,
          c1, pc2, pc3, sz, sh | flags, Math.random(), pt[4] || 0, alpha
        );
      }
    }

    _emitSphere(x, y, count, spdMin, spdMax, pal, opts) {
      const lifeMin = opts.lifeMin || 1.25, lifeMax = opts.lifeMax || 1.95;
      const k = dragToRate(opts.drag || 0.958);
      const grav = opts.grav != null ? opts.grav : 66;
      const baseSize = opts.size || 1.40;
      const flags = opts.flags != null ? opts.flags : FL_TWINKLE;
      const c1 = opts.c1 || pal.core, c2 = opts.c2 || pal.mid, c3 = opts.c3 || pal.tip;
      const rainbow = Boolean(opts.rainbow);
      const starCh = opts.starChance || 0.05;
      const crackleCh = opts.crackleChance || 0;
      const trailCh = opts.trailChance || 0;
      const alpha = opts.alpha != null ? opts.alpha : 0.88;
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      const now = this.time;
      const batch = this.batch;
      const invN = 2 / Math.max(1, count - 1);

      for (let i = 0; i < count; i++) {
        const fy = 1 - i * invN;
        const rr = Math.sqrt(Math.max(0, 1 - fy * fy));
        const theta = goldenAngle * i + rand(-0.06, 0.06);
        const dx = Math.cos(theta) * rr;
        const dy = fy;
        const dz = Math.sin(theta) * rr;

        const spd = spdMin + Math.random() * (spdMax - spdMin);
        const depth = 0.70 + 0.30 * (dz * 0.5 + 0.5);
        let mc2 = c2, mc3 = c3;
        if (rainbow) {
          const hue = ((theta * 180) / Math.PI) % 360;
          mc2 = hslToRgb(hue, 0.95, 0.65);
          mc3 = hslToRgb(hue + 28, 0.95, 0.48);
        }

        const r = Math.random();
        const isStar = r < starCh;
        const sh = isStar ? 2 : (r < 0.74 ? 0 : 1);
        const sz = baseSize * depth * (isStar ? 1.85 : rand(0.74, 1.25));
        const lf = lifeMin + Math.random() * (lifeMax - lifeMin);
        const vx = dx * spd, vy = dy * spd;
        const ox = x + dx * 2, oy = y + dy * 2;
        const f = flags | (Math.random() < 0.14 ? FL_STROBE : 0);

        batch.push(ox, oy, vx, vy, now, lf, k, grav, c1, mc2, mc3, sz, sh | f, Math.random(), dx * 0.5 + 0.5, depth * alpha);

        if (trailCh > 0 && Math.random() < trailCh) {
          this._pushMicroTrail(ox, oy, vx, vy, now, lf, k, grav, mc2, mc3, 2);
        }
        if (crackleCh > 0 && Math.random() < crackleCh) {
          this._pushCrackle(ox, oy, vx, vy, now, lf, k, grav, mc2, 4);
        }
      }
    }

    _explode(rocket) {
      const { tx: x, ty: y, palette: pal, shape, big } = rocket;
      const scale = clamp(Math.min(this.w, this.h) / 760, 0.56, 1.32);
      const power = (big ? 1.26 : 0.96) * scale;
      // Nhân 10x so với v2 (tối đa ~11.000 hạt/quả ở WebGL UHD)
      const q = (this.isWebGL ? 10.0 : 0.65) * this.qualityScale * (this.reducedMotion ? 0.45 : 1.0);
      const qBig = big ? 1.18 : 0.88;
      const d = q * qBig;

      // Chớp sáng 2 tầng
      this._pushFlash(x, y, (big ? 210 : 145) * power, 0.30, pal.mid, 0.24);
      this._pushFlash(x, y, (big ? 92 : 66) * power, 0.16, pal.core, 0.40);

      const normX = x / this.w;
      let soundKind = big ? 'big' : 'normal';
      const now = this.time;

      // --- 1. TRÁI TIM 3 LỚP + QUẦNG KIM CƯƠNG ---
      if (shape === 'heart') {
        const rot = rand(-0.22, 0.22);
        const hPal = Math.random() < 0.65 ? PALETTES[1] : pal;
        const pts = [];
        const layers = [
          { n: Math.round(340 * d), sc: 1.00, c2: hPal.mid, c3: hPal.tip },
          { n: Math.round(210 * d), sc: 0.78, c2: hPal.accent, c3: hPal.mid },
          { n: Math.round(130 * d), sc: 0.52, c2: PALETTES[0].mid, c3: hPal.mid }
        ];
        layers.forEach((ly) => {
          for (let i = 0; i < ly.n; i++) {
            const t = (TAU * i) / ly.n + rand(-0.004, 0.004);
            const band = ly.sc * rand(0.95, 1.05);
            const hx = (16 * Math.pow(Math.sin(t), 3)) / 16 * band;
            const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16 * band;
            pts.push([hx, hy, ly.c2, ly.c3]);
          }
        });
        this._emitCurve(x, y, pts, 225 * power, rot, hPal, { jitter: 0.014, size: 1.45, lifeMin: 1.45, lifeMax: 2.15, alpha: 0.84 });
        this._emitSphere(x, y, Math.round(120 * d), 18 * power, 98 * power, hPal, { c2: hPal.accent, size: 1.2, lifeMin: 0.95, lifeMax: 1.55, alpha: 0.55 });
        soundKind = 'artistic';

      // --- 2. CÁNH BƯỚM NGHỆ THUẬT CÓ VÂN CÁNH & ĐỐM SÁNG ---
      } else if (shape === 'butterfly') {
        const rot = rand(-0.22, 0.22);
        const n = Math.round(680 * d);
        const pts = [];
        const pal2 = pick(PALETTES);
        for (let i = 0; i < n; i++) {
          const t = (TAU * 2 * i) / n;
          const br = Math.exp(Math.cos(t)) - 2 * Math.cos(4 * t) - Math.pow(Math.sin(t / 12), 5);
          const fill = Math.random() < 0.62 ? rand(0.96, 1.03) : rand(0.32, 0.94);
          const bx = (Math.sin(t) * br) / 3.6 * fill;
          const by = -(Math.cos(t) * br) / 3.6 * fill;
          const isRim = fill > 0.95 || Math.abs(bx) > 0.66;
          pts.push([bx, by, isRim ? pal.accent : pal.mid, isRim ? pal2.tip : pal.tip]);
        }
        // Thân & râu bướm phát sáng
        const bodyN = Math.round(90 * d);
        for (let i = 0; i < bodyN; i++) {
          const s = (i / bodyN) * 2 - 1;
          pts.push([rand(-0.022, 0.022), s * 0.54, pal.core, PALETTES[0].mid]);
        }
        this._emitCurve(x, y, pts, 245 * power, rot, pal, { jitter: 0.012, size: 1.40, drag: 0.952, grav: 36, lifeMin: 1.5, lifeMax: 2.2, alpha: 0.84 });
        soundKind = 'artistic';

      // --- 3. SAO THỔ 3D + 5 VÀNH ĐAI CASSINI ---
      } else if (shape === 'saturn') {
        const palRing = pick(PALETTES);
        this._emitSphere(x, y, Math.round(340 * d), 90 * power, 130 * power, pal, {
          size: 1.40, drag: 0.955, grav: 42, lifeMin: 1.4, lifeMax: 2.0, starChance: 0.05, alpha: 0.85
        });
        const tilt = rand(0.28, 0.44), rot = rand(-0.48, 0.48);
        const ringN = Math.round(480 * d);
        const ringPts = [];
        const bands = [0.76, 0.88, 1.00, 1.14, 1.24]; // chừa khe tối Cassini giữa 1.00 và 1.14
        for (let i = 0; i < ringN; i++) {
          const t = (TAU * i) / ringN;
          const band = bands[i % bands.length] + rand(-0.015, 0.015);
          ringPts.push([Math.cos(t) * band, Math.sin(t) * tilt * band, i % 2 === 0 ? palRing.accent : palRing.mid, palRing.tip]);
        }
        this._emitCurve(x, y, ringPts, 250 * power, rot, palRing, { jitter: 0.01, size: 1.38, drag: 0.954, grav: 38, lifeMin: 1.45, lifeMax: 2.1, alpha: 0.84 });
        soundKind = 'artistic';

      // --- 4. BÔNG HOA TULIP SIÊU CHI TIẾT ---
      } else if (shape === 'tulip') {
        const rot = rand(-0.18, 0.18);
        const tPal = Math.random() < 0.7 ? PALETTES[1] : PALETTES[2];
        const pts = [];
        const petals = [
          { ox: 0, oy: -0.18, tilt: 0, w: 0.34, h: 0.74 },
          { ox: -0.24, oy: -0.10, tilt: -0.34, w: 0.28, h: 0.65 },
          { ox: 0.24, oy: -0.10, tilt: 0.34, w: 0.28, h: 0.65 }
        ];
        const perPetal = Math.round(200 * d);
        petals.forEach((pt, idx) => {
          const ct = Math.cos(pt.tilt), st = Math.sin(pt.tilt);
          for (let i = 0; i < perPetal; i++) {
            const s = Math.random();
            const side = (i & 1) === 0 ? 1 : -1;
            const fill = Math.random() < 0.42 ? rand(0.95, 1.0) : Math.pow(Math.random(), 0.72);
            const wProf = Math.sin(Math.PI * Math.pow(s, 0.72)) * pt.w * fill;
            const lx = side * wProf;
            const ly = -s * pt.h + 0.24;
            const rx = lx * ct - ly * st + pt.ox;
            const ry = lx * st + ly * ct + pt.oy;
            const isRim = fill > 0.90 || s > 0.84;
            const isHeart = s < 0.28 && fill < 0.55;
            pts.push([rx, ry, isRim ? tPal.accent : (isHeart ? tPal.tip : tPal.mid), idx === 0 && s < 0.2 ? PALETTES[0].mid : tPal.tip]);
          }
        });
        const leafMid = rgb(118, 224, 114), leafTip = rgb(48, 138, 60);
        const leafN = Math.round(160 * d);
        for (let i = 0; i < leafN; i++) {
          if (i < leafN * 0.24) {
            pts.push([rand(-0.022, 0.022), 0.16 + Math.random() * 0.58, leafMid, leafTip]);
          } else {
            const side = (i & 1) === 0 ? 1 : -1;
            const ss = Math.random();
            const lx = side * (0.04 + 0.46 * Math.pow(ss, 0.76)) + rand(-0.015, 0.015);
            const ly = 0.56 - 0.42 * Math.sin(ss * Math.PI * 0.68) + 0.16 * ss * ss + rand(-0.015, 0.015);
            pts.push([lx, ly, leafMid, leafTip]);
          }
        }
        this._emitCurve(x, y, pts, 240 * power, rot, tPal, { jitter: 0.008, size: 1.40, drag: 0.950, grav: 36, lifeMin: 1.5, lifeMax: 2.2, alpha: 0.84 });
        soundKind = 'artistic';

      // --- 5. HOA ANH ĐÀO 5 CÁNH (SAKURA) ---
      } else if (shape === 'sakura') {
        const rot = rand(0, TAU);
        const sPal = Math.random() < 0.65 ? PALETTES[4] : pal;
        const n = Math.round(580 * d);
        const pts = [];
        for (let i = 0; i < n; i++) {
          const t = (TAU * i) / n;
          const petal = Math.pow(0.5 + 0.5 * Math.cos(5 * t), 0.55);
          const notch = 1 - 0.14 * Math.pow(Math.max(0, Math.cos(5 * t)), 16);
          const rad = (0.28 + 0.72 * petal) * notch;
          const fill = Math.random() < 0.48 ? rand(0.95, 1.0) : rand(0.32, 0.94);
          pts.push([Math.cos(t) * rad * fill, Math.sin(t) * rad * fill, fill > 0.92 ? sPal.accent : sPal.mid, sPal.tip]);
        }
        this._emitCurve(x, y, pts, 230 * power, rot, sPal, { jitter: 0.01, size: 1.42, drag: 0.952, grav: 38, lifeMin: 1.45, lifeMax: 2.1, alpha: 0.84 });
        this._emitSphere(x, y, Math.round(160 * d), 22 * power, 72 * power, PALETTES[0], { size: 1.35, drag: 0.945, grav: 34, lifeMin: 1.15, lifeMax: 1.7, starChance: 0.16 });
        soundKind = 'artistic';

      // --- 6. NGÔI SAO 5 CÁNH ĐA TẦNG ---
      } else if (shape === 'star5') {
        const rot = rand(-0.35, 0.35) - Math.PI * 0.5;
        const pts = [];
        const innerR = 0.42;
        const perEdge = Math.round(48 * d);
        for (let e = 0; e < 10; e++) {
          const a0 = (TAU * e) / 10, a1 = (TAU * (e + 1)) / 10;
          const r0 = (e & 1) === 0 ? 1.0 : innerR, r1 = (e & 1) === 0 ? innerR : 1.0;
          const x0 = Math.cos(a0) * r0, y0 = Math.sin(a0) * r0;
          const x1 = Math.cos(a1) * r1, y1 = Math.sin(a1) * r1;
          for (let k = 0; k < perEdge; k++) {
            const t = k / perEdge;
            const px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
            pts.push([px, py]);
            if ((k & 1) === 0) pts.push([px * 0.68, py * 0.68, pal.accent, pal.mid]);
            if (k % 3 === 0) pts.push([px * 0.38, py * 0.38, PALETTES[0].mid, pal.mid]);
          }
        }
        this._emitCurve(x, y, pts, 240 * power, rot, pal, { jitter: 0.01, size: 1.42, drag: 0.952, grav: 40, lifeMin: 1.4, lifeMax: 2.05, alpha: 0.86 });
        soundKind = 'artistic';

      // --- 7. THIÊN HÀ XOẮN ỐC 5 NHÁNH ---
      } else if (shape === 'galaxy') {
        const arms = 5, rot = rand(0, TAU), tilt = rand(0.62, 0.92);
        const perArm = Math.round(155 * d);
        const pal2 = pick(PALETTES);
        const kDrag = dragToRate(0.956);
        for (let a = 0; a < arms; a++) {
          const baseAng = rot + (TAU * a) / arms;
          for (let i = 0; i < perArm; i++) {
            const t = i / perArm;
            const ang = baseAng + t * 2.65 + rand(-0.18, 0.18) * t;
            const spd = (20 + t * 235) * power;
            const isStar = Math.random() < 0.07;
            this.batch.push(
              x, y, Math.cos(ang) * spd, Math.sin(ang) * spd * tilt,
              now, rand(1.35, 2.15), kDrag, 28,
              pal.core, t < 0.48 ? pal.accent : pal.mid, pal2.tip,
              (1.15 + (1 - t) * 0.85) * (isStar ? 1.9 : 1.0), (isStar ? 2 : 1) | FL_TWINKLE, Math.random(), 0, 0.82
            );
          }
        }
        soundKind = 'artistic';

      // --- 8. HOÀNG KIM RỦ (KAMURO / BROCADE CROWN) ---
      } else if (shape === 'kamuro') {
        const gPal = Math.random() < 0.80 ? PALETTES[0] : pal;
        const tipPal = pick(PALETTES);
        this._emitSphere(x, y, Math.round(520 * d), 110 * power, 290 * power, gPal, {
          c1: gPal.core, c2: gPal.mid, c3: Math.random() < 0.45 ? tipPal.mid : gPal.tip,
          lifeMin: 1.95, lifeMax: 2.85, drag: 0.968, grav: 112,
          size: 1.38, flags: FL_TWINKLE, trailChance: 0.42, crackleChance: 0.04, starChance: 0.06, alpha: 0.82
        });
        soundKind = 'kamuro';

      // --- 9. CÚC ĐẠI ĐÓA ĐỔI MÀU QUÉT SÓNG (GHOST SHELL) ---
      } else if (shape === 'ghost') {
        const pal2 = pick(PALETTES);
        this._emitSphere(x, y, Math.round(580 * d), 175 * power, 260 * power, pal, {
          c1: pal.core, c2: pal.mid, c3: pal2.mid,
          lifeMin: 1.55, lifeMax: 2.30, drag: 0.958, grav: 60,
          size: 1.45, flags: FL_TWINKLE | FL_GHOST, crackleChance: 0.05, starChance: 0.07, alpha: 0.84
        });
        this._emitSphere(x, y, Math.round(180 * d), 60 * power, 118 * power, pal2, {
          size: 1.25, lifeMin: 1.15, lifeMax: 1.65, drag: 0.952, grav: 50, alpha: 0.80
        });
        soundKind = 'crackle';

      // --- 10. PHÁO PHÂN NHÁNH CHỮ THẬP (CROSSETTE — TÍNH SẴN TRÊN GPU) ---
      } else if (shape === 'crossette') {
        const comets = Math.max(18, Math.round((big ? 54 : 38) * (this.isWebGL ? this.qualityScale : 0.45)));
        const kParent = dragToRate(0.968);
        const kChild = dragToRate(0.956);
        const subPerBranch = Math.max(4, Math.round(28 * (this.isWebGL ? this.qualityScale : 0.25)));
        let popsScheduled = 0;
        for (let i = 0; i < comets; i++) {
          const ang = (TAU * i) / comets + rand(-0.07, 0.07);
          const spd = rand(155, 230) * power;
          const vx = Math.cos(ang) * spd, vy = Math.sin(ang) * spd;
          const splitT = rand(0.42, 0.64);
          // Sao chổi cha
          this.batch.push(x, y, vx, vy, now, splitT, kParent, 55, pal.core, pal.mid, pal.accent, 3.0, 2, Math.random(), 0, 0.98);
          this._pushMicroTrail(x, y, vx, vy, now, splitT, kParent, 55, pal.mid, pal.tip, 4);

          // 4 nhánh con vuông góc tách đúng tại thời điểm now + splitT
          const spPos = evalAnalyticPos(x, y, vx, vy, kParent, 55, splitT);
          const tBirth = now + splitT;
          for (let b = 0; b < 4; b++) {
            const ba = ang + (Math.PI * 0.5) * b + rand(-0.06, 0.06);
            for (let m = 0; m < subPerBranch; m++) {
              const frac = 0.28 + 0.72 * (m / subPerBranch);
              const bSpd = rand(92, 142) * power * frac;
              const isHead = m === subPerBranch - 1;
              this.batch.push(
                spPos[0], spPos[1], Math.cos(ba) * bSpd, Math.sin(ba) * bSpd,
                tBirth, rand(0.55, 0.96), kChild, 70,
                pal.core, pal.mid, pal.accent,
                isHead ? 2.1 : rand(1.0, 1.5), (isHead ? 2 : 0) | FL_TWINKLE, Math.random(), 0, isHead ? 0.95 : 0.72
              );
            }
          }
          if (popsScheduled < 4 && Math.random() < 0.25) {
            this._scheduleSubSound(splitT, spPos[0] / this.w, 0.42);
            popsScheduled++;
          }
        }
        this._emitSphere(x, y, Math.round(140 * d), 35 * power, 108 * power, pal, { c2: pal.accent, size: 1.2, lifeMin: 0.85, lifeMax: 1.35, alpha: 0.75 });
        soundKind = 'normal';

      // --- 11. CÂY CỌ / DỪA LỬA (PALM TREE) ---
      } else if (shape === 'palm') {
        const fronds = big ? 13 : 10;
        const pPal = Math.random() < 0.65 ? PALETTES[0] : pal;
        const perFrond = Math.round(48 * d);
        const kPalm = dragToRate(0.966);
        for (let f = 0; f < fronds; f++) {
          const ang = -Math.PI * 0.92 + (Math.PI * 0.84 * f) / (fronds - 1) + rand(-0.08, 0.08);
          const baseSpd = rand(195, 280) * power;
          for (let i = 0; i < perFrond; i++) {
            const t = i / perFrond;
            const spd = baseSpd * (0.30 + 0.70 * t) + rand(-8, 8);
            const spread = rand(-0.055, 0.055);
            const isTip = t > 0.88;
            this.batch.push(
              x, y, Math.cos(ang + spread) * spd, Math.sin(ang + spread) * spd - 22 * power,
              now, rand(1.35, 2.18), kPalm, 125,
              pPal.core, pPal.mid, pPal.tip,
              isTip ? 2.4 : rand(1.05, 1.75), (isTip ? 2 : 0) | FL_TWINKLE, Math.random(), 0, 0.84
            );
          }
        }
        this._emitSphere(x, y, Math.round(160 * d), 28 * power, 95 * power, PALETTES[1], { size: 1.35, lifeMin: 0.85, lifeMax: 1.4, crackleChance: 0.10 });
        soundKind = 'palm';

      // --- 12. VÔ CỰC / DẢI LỤA KÉP ---
      } else if (shape === 'infinity') {
        const rot = rand(-0.22, 0.22);
        const n = Math.round(520 * d);
        const pts = [];
        for (let i = 0; i < n; i++) {
          const t = (TAU * i) / n;
          const denom = 1 + Math.sin(t) * Math.sin(t);
          const lx = Math.cos(t) / denom, ly = (Math.sin(t) * Math.cos(t)) / denom;
          pts.push([lx, ly * 1.18]);
          if ((i & 1) === 0) pts.push([lx * 0.80, ly * 0.95, pal.accent, pal.mid]);
          if (i % 4 === 0) pts.push([lx * 0.62, ly * 0.74, PALETTES[0].mid, pal.tip]);
        }
        this._emitCurve(x, y, pts, 260 * power, rot, pal, { jitter: 0.012, size: 1.42, drag: 0.952, grav: 36, lifeMin: 1.45, lifeMax: 2.1, alpha: 0.84 });
        soundKind = 'artistic';

      // --- 13. MẶT CƯỜI LẤP LÁNH + MÁ HỒNG ---
      } else if (shape === 'smiley') {
        const rot = rand(-0.18, 0.18);
        const sPal = PALETTES[0], pts = [];
        const ringN = Math.round(320 * d);
        for (let i = 0; i < ringN; i++) {
          const t = (TAU * i) / ringN;
          const sc = (i & 1) === 0 ? 1.0 : 0.94;
          pts.push([Math.cos(t) * sc, Math.sin(t) * sc]);
        }
        const eyeN = Math.round(64 * d);
        [-0.34, 0.34].forEach((ex) => {
          for (let i = 0; i < eyeN; i++) {
            const a = rand(0, TAU), r = Math.sqrt(Math.random()) * 0.13;
            pts.push([ex + Math.cos(a) * r, -0.26 + Math.sin(a) * r, sPal.core, PALETTES[1].mid]);
          }
          // Má hồng nhẹ
          for (let i = 0; i < Math.round(32 * d); i++) {
            const a = rand(0, TAU), r = Math.sqrt(Math.random()) * 0.11;
            pts.push([ex * 1.55 + Math.cos(a) * r, 0.08 + Math.sin(a) * r * 0.7, PALETTES[1].mid, PALETTES[1].tip]);
          }
        });
        const smileN = Math.round(160 * d);
        for (let i = 0; i < smileN; i++) {
          const t = 0.20 * Math.PI + (0.60 * Math.PI * i) / smileN;
          const sc = rand(0.95, 1.05);
          pts.push([Math.cos(t) * 0.56 * sc, 0.04 + Math.sin(t) * 0.52 * sc, PALETTES[1].accent, PALETTES[1].mid]);
        }
        this._emitCurve(x, y, pts, 215 * power, rot, sPal, { jitter: 0.008, size: 1.45, drag: 0.952, grav: 36, lifeMin: 1.45, lifeMax: 2.1, alpha: 0.86 });
        soundKind = 'artistic';

      // --- 14. CHỮ "2027" PIXEL SIÊU MỊN ---
      } else if (shape === 'text_2027') {
        const str = '2027', pts = [];
        const charW = 6.2, totalW = (str.length - 1) * charW + 5;
        const perCell = Math.max(3, Math.round(11 * d));
        const gPal = PALETTES[0], pPal = PALETTES[1];
        for (let ci = 0; ci < str.length; ci++) {
          const rows = FONT_2027[str[ci]];
          if (!rows) continue;
          const ox = ci * charW - totalW * 0.5;
          for (let ry = 0; ry < rows.length; ry++) {
            const row = rows[ry];
            for (let rx = 0; rx < row.length; rx++) {
              if (row[rx] !== '1') continue;
              for (let k = 0; k < perCell; k++) {
                const nx = (ox + rx + rand(-0.36, 0.36)) / (totalW * 0.52);
                const ny = (ry - 3.0 + rand(-0.36, 0.36)) / (totalW * 0.52);
                const useGold = (ci & 1) === 0;
                pts.push([nx, ny, useGold ? gPal.mid : pPal.mid, useGold ? gPal.tip : pPal.tip]);
              }
            }
          }
        }
        this._emitCurve(x, y, pts, 270 * power, rand(-0.05, 0.05), gPal, {
          jitter: 0.004, size: 1.50, drag: 0.946, grav: 24, lifeMin: 1.8, lifeMax: 2.45, alpha: 0.90
        });
        soundKind = 'big';

      // --- 15. TAM TẦNG NHỊ KÉP (TRIPLE PISTIL) ---
      } else {
        const pal2 = pick(PALETTES), pal3 = pick(PALETTES);
        const isRainbow = Math.random() < 0.30;
        this._emitSphere(x, y, Math.round(420 * d), 195 * power, 265 * power, pal, {
          rainbow: isRainbow, size: 1.42, drag: 0.958, grav: 64, lifeMin: 1.45, lifeMax: 2.15, crackleChance: 0.06, alpha: 0.84
        });
        this._emitSphere(x, y, Math.round(230 * d), 120 * power, 168 * power, pal2, {
          size: 1.32, drag: 0.954, grav: 54, lifeMin: 1.2, lifeMax: 1.75, alpha: 0.84
        });
        this._emitSphere(x, y, Math.round(120 * d), 40 * power, 82 * power, pal3, {
          c2: pal3.accent, size: 1.25, drag: 0.948, grav: 44, lifeMin: 0.95, lifeMax: 1.45, starChance: 0.18, alpha: 0.88
        });
        soundKind = 'crackle';
      }

      if (this.audio) {
        this.audio.playBurst(normX, big ? 1.22 : 0.92, soundKind);
      }
    }

    updateAndRender(dt) {
      this.time += dt;
      const now = this.time;

      for (let i = this.queued.length - 1; i >= 0; i--) {
        const q = this.queued[i];
        q.delay -= dt;
        if (q.delay <= 0) {
          this.launch(q.tx, q.ty, q.big, q.shape, q.palette);
          this.queued.splice(i, 1);
        }
      }

      for (let i = this.queuedSounds.length - 1; i >= 0; i--) {
        const qs = this.queuedSounds[i];
        qs.delay -= dt;
        if (qs.delay <= 0) {
          if (this.audio) this.audio.playSubPop(qs.normX, qs.scale);
          this.queuedSounds.splice(i, 1);
        }
      }

      this.nextCue -= dt;
      if (this.nextCue <= 0) this._scheduleNextChoreography();

      // Cập nhật tên lửa đang bay lên & rắc tia lửa đuôi
      const dropsPerFrame = this.isWebGL ? 8 : 2;
      for (let i = this.rockets.length - 1; i >= 0; i--) {
        const rk = this.rockets[i];
        rk.age += dt;
        const p = Math.min(1, rk.age / rk.flight);
        const e = 1 - Math.pow(1 - p, 2.25);
        const wob = Math.sin(rk.age * rk.wobbleFreq + rk.sx) * (1 - p) * rk.wobbleAmp;
        rk.x = rk.sx + (rk.tx - rk.sx) * e + wob;
        rk.y = rk.sy + (rk.ty - rk.sy) * e;

        // Đầu quả pháo sáng
        this.batch.push(rk.x, rk.y, 0, 0, now, Math.max(0.03, dt * 1.8), 1.0, 0, rk.palette.core, rk.palette.core, rk.palette.mid, 3.8, 2, Math.random(), 0, 0.98);
        for (let k = 0; k < dropsPerFrame; k++) {
          this.batch.push(
            rk.x + rand(-2.2, 2.2), rk.y + rand(1, 6),
            rand(-26, 26), rand(18, 72),
            now, rand(0.18, 0.42), 3.8, 92,
            rk.palette.core, rk.palette.mid, rk.palette.tip,
            rand(1.0, 1.8), 0 | FL_TWINKLE, Math.random(), 0, 0.80
          );
        }

        if (p >= 1) {
          this._explode(rk);
          this.rockets.splice(i, 1);
        }
      }

      // Đẩy các hạt mới sinh lên GPU Ring Buffer (chỉ vài KB khi rảnh!)
      if (this.batch.count > 0) {
        this.backend.uploadBatch(this.batch);
      }

      const modeAlpha = this.mode === 'bouquet' ? 0.90 : 0.96;
      this.backend.render(now, dt, modeAlpha);
    }
  }

  NS.Fireworks = { PixelFireworks };
})();
