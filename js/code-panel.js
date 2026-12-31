(function () {
  'use strict';

  const NS = (window.TulipArt = window.TulipArt || {});

  // Đoạn mã Python hiển thị cuộn dần phía dưới (phong cách tương đồng video)
  const SOURCE_LINES = [
    'size, deep, loose = rng.uniform(0.88, 1.16), rng.uniform(0.8, 1.15),',
    '    rng.uniform(0.28, 0.58)',
    'path = self._stem(base, 0.055, STEM_COLOR, STEM_H)',
    'axis = normalize(normalize(path[-1] - path[-6]) + rng.uniform(-0.20,',
    '    0.20, 3) + [0.0, 0.12, 0.0])',
    'frame = flower_frame(axis, rng.uniform(0, TAU))',
    'knots = np.array([0.0, 0.14, 0.42, 0.75, 1.0])',
    'closed = np.array([0.04, 0.25, 0.35, 0.27, 0.08])',
    'opened = closed + loose * np.array([0.04, 0.29, 0.43, 0.41, 0.35])',
    's = np.linspace(0, 1, int(1.25 * TULIP_HEIGHT / self.spacing))[:, None]',
    'u = np.linspace(-1, 1, int(1.15 / self.spacing))[None]',
    'outline = np.sin(math.pi * (0.15 + 0.82 * s)) ** 0.85 * (1 - s ** 6) ** 0.55',
    'for petal in range(6):',
    '    outer = petal % 2 == 0',
    '    turn, tall, lean, wave = rng.uniform(-0.10, 0.10),',
    '        rng.uniform(0.93, 1.06), rng.uniform(-0.03, 0.05),',
    '        rng.uniform(0, TAU)',
    '    angle = TAU * petal / 6 + turn + math.radians(62) * outline * u',
    '    grids = []',
    '    for profile, flare in ((closed, 0.0), (opened, loose)):',
    '        r = np.polyval(np.polyfit(knots, profile, 4), s) * TULIP_WIDTH',
    '        r *= (1.07 if outer else 0.90) + 0.068 * u ** 2',
    '        r += (lean * flare * s ** 2 + 0.028 * np.exp(-u ** 2 / 0.19))',
    '            * np.sin(math.pi * s)',
    '        r += 0.019 * np.cos(u) * np.sin(math.pi * s)',
    '        r += (0.012 * np.sin(5 * u + wave) * np.abs(u)) *',
    '            flare * (1 - u ** 2) * s ** 5',
    '        height = TULIP_HEIGHT * tall * s * (1.0 if outer else 1.04)',
    '            - 0.035 * flare * s ** 6',
    '        grids.append(surface_grid(r * np.cos(angle), height,',
    '            r * np.sin(angle)) * size @ frame)',
    '    border = 0.78 + 0.07 * np.sin(17 * s + wave) + 0.05 * np.sin(31 *',
    '        s + 2 * wave + np.sign(u) * 0.38) * smoothstep(0.55, 1.0, s)',
    '    flame = smoothstep(border - 0.22, border + 0.22, np.abs(u))',
    '    color = mix(rgb(PETAL_PALE), rgb(PETAL_PINK), flame * (0.55 +',
    '        0.45 * smoothstep(1.0, 0.6, s)))',
    '    heart = np.exp(-(u / (0.48 - 0.22 * s)) ** 2) * smoothstep(0.98, 0.42, s)',
    '    color = mix(color, rgb(PETAL_DEEP), np.clip(0.72 * heart * deep +',
    '        0.45 * flame, 0, 1))',
    '    vein = (0.5 + 0.5 * np.cos(u * 16 * (1 - 0.2 * s) + 0.5 *',
    '        np.sin(5 * s + wave))) ** 3',
    '    color = mix(color, rgb(PETAL_DEEP), 0.30 * vein * flame)',
    '    color = mix(color, rgb(PETAL_PALE), 0.35 * np.exp(-(u / 0.07) ** 2)',
    '        * smoothstep(0.95, 0.1, s))',
    '    color = mix(color, rgb(PETAL_BASE), 0.85 * smoothstep(0.22, 0.02, s))',
    '    if not outer:',
    '        color *= (0.92 + 0.04 * smoothstep(0.35, 0.95, np.abs(u)))',
    '    for _ in range(DEW_PER_PETAL if outer else 0):',
    '        ds = (s - rng.uniform(0.25, 0.85)) * TULIP_HEIGHT',
    '        du = (u - rng.uniform(-0.7, 0.7)) * 0.42',
    '        drop = rng.uniform(0.025, 0.060)',
    '        color = mix(color, rgb(255, 250, 255), 0.92 * np.exp(-(ds ** 2',
    '            + du ** 2) / (0.75 * drop) ** 2))',
    '    self._add_patch(grids[0], sheet_normals(grids[0]), color,',
    '        TULIP_R, grids[1], sheet_normals(grids[1]))',
    'for j in range(7):',
    '    out = np.array([math.cos(TAU * j / 6), 0.0, math.sin(TAU * j / 6)])',
    '    tall = 0.46 if j == 6 else 0.38',
    '    tint = rgb(PISTIL_COLOR) if j == 6 else rgb(ANTHER_COLOR)',
    '    self._add_stamen(base, frame, out, tall, tint)',
    '# Wrap kraft paper cone with radial pleats around pinched waist',
    'self._add_kraft_wrapper(waist_y=-0.68, pleats=11, layers=3)',
    'self._add_satin_ribbon(waist_y=-0.68, color=RIBBON_PINK, bows=2)',
    'self._spawn_ambient_sparkles(count=340, palette=BLOOM_SPARKLES)'
  ];

  const KEYWORDS = new Set([
    'for', 'in', 'if', 'else', 'elif', 'not', 'and', 'or', 'def', 'return', 'True', 'False', 'None'
  ]);

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function highlightLine(text) {
    const trimmed = text.trimStart();
    if (trimmed.startsWith('#')) {
      return '<span class="tok-cm">' + escapeHtml(text) + '</span>';
    }
    // Tách token đơn giản cho Python
    return escapeHtml(text).replace(
      /(\b(?:for|in|if|else|elif|not|and|or|def|return|True|False|None)\b|\b\d+(?:\.\d+)?\b)/g,
      (match) => {
        if (KEYWORDS.has(match)) return '<span class="tok-kw">' + match + '</span>';
        return '<span class="tok-num">' + match + '</span>';
      }
    );
  }

  class CodePanel {
    constructor(viewportEl, linesEl) {
      this.viewport = viewportEl;
      this.linesEl = linesEl;
      this.startLineNumber = 300;
      this.charsPerSec = 92;
      this.accum = 0;
      this.lineIdx = 0;
      this.charIdx = 0;
      this.rows = [];
      this.maxVisibleRows = 28;
      this.reset();
    }

    reset() {
      this.linesEl.innerHTML = '';
      this.rows = [];
      this.accum = 0;
      this.lineIdx = 0;
      this.charIdx = 0;
      // Hiển thị sẵn vài dòng đầu để màn hình không bị trống
      for (let i = 0; i < 6; i++) {
        this._appendRow(i, SOURCE_LINES[i], false);
      }
      this.lineIdx = 6;
      this.charIdx = 0;
      this._appendRow(this.lineIdx, '', true);
      this._scrollToBottom();
    }

    _appendRow(idx, text, withCursor) {
      const row = document.createElement('div');
      row.className = 'code-row';

      const no = document.createElement('span');
      no.className = 'line-no';
      no.textContent = String(this.startLineNumber + (idx % SOURCE_LINES.length));

      const code = document.createElement('span');
      code.className = 'line-code';
      code.innerHTML = highlightLine(text) + (withCursor ? '<span class="cursor"></span>' : '');

      row.appendChild(no);
      row.appendChild(code);
      this.linesEl.appendChild(row);
      this.rows.push(row);

      if (this.rows.length > this.maxVisibleRows) {
        const old = this.rows.shift();
        if (old && old.parentNode) old.parentNode.removeChild(old);
      }
    }

    _scrollToBottom() {
      const vh = this.viewport.clientHeight;
      const ch = this.linesEl.scrollHeight;
      const offset = Math.max(0, ch - vh + 6);
      this.linesEl.style.transform = 'translateY(' + (-offset) + 'px)';
    }

    update(dt) {
      this.accum += dt * this.charsPerSec;
      let changed = false;

      while (this.accum >= 1) {
        this.accum -= 1;
        const fullLine = SOURCE_LINES[this.lineIdx % SOURCE_LINES.length];
        if (this.charIdx < fullLine.length) {
          this.charIdx++;
          const activeRow = this.rows[this.rows.length - 1];
          if (activeRow) {
            activeRow.lastChild.innerHTML =
              highlightLine(fullLine.slice(0, this.charIdx)) + '<span class="cursor"></span>';
          }
          changed = true;
        } else {
          // Chốt dòng hiện tại, chuyển sang dòng mới
          const prevRow = this.rows[this.rows.length - 1];
          if (prevRow) {
            prevRow.lastChild.innerHTML = highlightLine(fullLine);
          }
          this.lineIdx++;
          this.charIdx = 0;
          this._appendRow(this.lineIdx, '', true);
          // Dừng nhẹ cuối mỗi dòng cho tự nhiên
          this.accum -= 5;
          changed = true;
        }
      }

      if (changed) {
        this._scrollToBottom();
      }
    }
  }

  NS.CodePanel = { CodePanel };
})();
