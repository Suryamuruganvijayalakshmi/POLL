/*
 * Moonlit Petals — Full-site product backdrop for ClassPoll
 * Adapted from components/originkit/ui/moonlit-petals.tsx.
 *
 * - Large, lush backlit blossom tree pinned along the LEFT edge on the entire site.
 * - Petals and soft glowing bokeh fall continuously FROM THE TOP across 100% of the viewport.
 * - pointer-events: none guarantees every button, input, and poll card stays 100% responsive.
 */
(function () {
  'use strict';

  const ADVANCED = {
    seed: 7,
    flowers: 10200,
    flowerSize: 6.4,
    clumpSize: 12,
    twigs: 30,
    crownReach: 104,
    branchColor: '#3E3539',
    highlight: 108,
    dofBlur: 3,
    petalColor: '#EDE6EA',
    petalSize: 112,
    fallSpeed: 88,
    nearShare: 20,
    drift: 16, // Gentle breeze so petals fall primarily from the top with graceful sway
    wobble: 100,
    swayAmp: 9,
    swayPeriod: 3400,
    bokehFirst: 1400,
    bokehEvery: 4400,
    bokehSize: 7.5,
    bokehOpacity: 65,
    haloSize: 105,
    hazeColor: '#38254A',
    hazeOpacity: 52
  };

  const PROPS = {
    background: '#0B0812',
    blossomColor: '#CFA0FF',
    speed: 90,
    petals: 125,
    scale: 112,
    glow: 62
  };

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const clamp01 = (v) => clamp(v, 0, 1);
  const smooth = (a, b, x) => {
    const t = clamp01((x - a) / (b - a || 1));
    return t * t * (3 - 2 * t);
  };

  function mulberry32(seed) {
    let a = (seed | 0) + 0x6d2b79f5;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2(i, j, s) {
    let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 982451653)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function vnoise(x, y, s) {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = hash2(i, j, s);
    const b = hash2(i + 1, j, s);
    const c = hash2(i, j + 1, s);
    const d = hash2(i + 1, j + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  function parseColor(c, fb) {
    if (typeof c !== 'string') return fb;
    const s = c.trim();
    if (s[0] === '#') {
      let h = s.slice(1);
      if (h.length === 3 || h.length === 4) h = h.split('').map((ch) => ch + ch).join('');
      if (h.length >= 6) {
        const v = parseInt(h.slice(0, 6), 16);
        if (!isNaN(v)) return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
      }
    }
    return fb;
  }

  const rgbStr = (c, a = 1) =>
    `rgba(${Math.round(clamp(c[0], 0, 255))},${Math.round(clamp(c[1], 0, 255))},${Math.round(clamp(c[2], 0, 255))},${a})`;
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

  function quad(a, c, b, t) {
    const m = 1 - t;
    return { x: m * m * a.x + 2 * m * t * c.x + t * t * b.x, y: m * m * a.y + 2 * m * t * c.y + t * t * b.y };
  }

  function quadAngle(a, c, b, t) {
    const dx = 2 * (1 - t) * (c.x - a.x) + 2 * t * (b.x - c.x);
    const dy = 2 * (1 - t) * (c.y - a.y) + 2 * t * (b.y - c.y);
    return Math.atan2(dy, dx);
  }

  // Full lush limbs sweeping from the left edge
  const LIMBS = [
    [-20, 8, 200, -30, 440, 58, 5.5],
    [-20, 58, 235, 38, 480, 185, 6.5],
    [60, -20, 255, 22, 380, 145, 4.5],
    [-20, 128, 195, 138, 435, 285, 5.5],
    [-20, 205, 155, 235, 345, 385, 5.5],
    [-15, 280, 95, 322, 220, 435, 4.5],
    [-20, 350, 66, 382, 132, 445, 3.5]
  ];

  const EDGE = [
    [-20, 400], [0, 405], [40, 430], [110, 450], [185, 485], [230, 465],
    [270, 438], [330, 406], [390, 360], [414, 330], [440, 310]
  ];

  function edgeX(y) {
    if (y <= EDGE[0][0]) return EDGE[0][1];
    for (let i = 0; i < EDGE.length - 1; i++) {
      const [y0, x0] = EDGE[i];
      const [y1, x1] = EDGE[i + 1];
      if (y <= y1) return x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
    }
    return EDGE[EDGE.length - 1][1];
  }

  const isBlur = (x, y) => (x < 165 && y > 255) || (x < 35 && y > 140);

  function mk(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  }

  function buildTree(seed, total, fs, clumpSize, sprays, reach, bottom) {
    const rng = mulberry32(seed);
    const R = reach / 100;
    const ex = (y) => edgeX(y) * R;
    const branches = [];

    const clipLine = (pts) => {
      const out = [];
      for (const p of pts) {
        if (p.x > ex(p.y) + 25 || p.y > bottom + 16) break;
        out.push(p);
      }
      return out;
    };

    const grow = (x, y, a, len, w, depth) => {
      const pts = [{ x, y }];
      const steps = 5;
      const seg = len / steps;
      for (let s = 0; s < steps; s++) {
        a += (Math.PI / 2 - a) * 0.1 + (rng() - 0.5) * 0.35;
        x += Math.cos(a) * seg;
        y += Math.sin(a) * seg;
        pts.push({ x, y });
      }
      const c = clipLine(pts);
      if (c.length > 1) branches.push({ pts: c, w });
      if (depth > 0) {
        for (let k = 0; k < 2; k++) {
          const idx = 1 + Math.floor(rng() * (c.length - 1));
          if (idx >= c.length) continue;
          const p = c[idx];
          grow(p.x, p.y, a + (k === 0 ? -0.55 : 0.55) + (rng() - 0.5) * 0.3, len * 0.62, w * 0.62, depth - 1);
        }
      }
    };

    LIMBS.forEach((Ld) => {
      const [x0, y0, cx, cy, x2, y2, w] = Ld;
      const A = { x: x0, y: y0 };
      const C = { x: cx * R, y: cy };
      const B = { x: x2 * R, y: y2 };
      const pts = [];
      for (let i = 0; i <= 24; i++) pts.push(quad(A, C, B, i / 24));
      const c = clipLine(pts);
      if (c.length > 1) branches.push({ pts: c, w });
      for (let j = 0; j < 7; j++) {
        const t = 0.15 + (0.8 * (j + rng())) / 7;
        const q = quad(A, C, B, t);
        grow(q.x, q.y, quadAngle(A, C, B, t) + (j % 2 ? 0.5 : -0.4), 45 + rng() * 55, w * 0.4, 2);
      }
    });

    const density = (x, y) => {
      const e = ex(y);
      if (x > e) return 0;
      let d = 1;
      const cv = ((x - 235 * R) / (80 * R)) ** 2 + ((y - 200) / 68) ** 2;
      if (cv < 1) d *= 0.06 + 0.6 * cv * cv;
      if (y > 235 && x > 165 * R) d *= 0.14;
      if (y > bottom - 29) d *= 0.55;
      d *= clamp(0.38 + 1.1 * vnoise(x / 38, y / 38, seed), 0, 1.2);
      return clamp01(d);
    };

    const light = (fx, fy, cx, cy, r) => {
      const e = ex(fy);
      let L = 0.3 + 0.56 * (fx / (485 * R)) - 0.32 * Math.min(1.1, Math.max(0, (fy - 170) / 240));
      L += (0.25 * (fx - cx - (fy - cy))) / (2 * r + 1);
      L += 0.16 * smooth(e - 72, e, fx);
      L += (rng() - 0.5) * 0.2;
      if (isBlur(fx, fy)) L -= 0.08;
      return clamp01(L);
    };

    const core = [];
    const coreBlur = [];
    const groups = [];
    const lobeMap = new Map();
    const K = Math.max(20, Math.round(total / 13));
    let made = 0;
    const xMax = ex(185) + 22;

    for (let tries = 0; tries < K * 30 && made < K; tries++) {
      const x = -12 + rng() * xMax;
      const y = -12 + rng() * (bottom + 26);
      if (rng() >= density(x, y)) continue;
      made++;
      const r = clumpSize * (0.6 + 0.6 * rng());
      const n = Math.max(3, Math.round(13 * (r / clumpSize) ** 2));
      let lobe = null;
      if (x > ex(y) - 56 && y > 15 && y < 260) {
        const key = Math.floor(y / 40);
        lobe = lobeMap.get(key) || null;
        if (!lobe) {
          const yc = key * 40 + 20;
          lobe = { pts: [], flowers: [], anchor: { x: ex(yc) - 120, y: yc }, tip: { x: ex(yc), y: yc }, back: false };
          lobeMap.set(key, lobe);
          groups.push(lobe);
        }
      }
      for (let k = 0; k < n; k++) {
        const a = rng() * TAU;
        const dd = Math.sqrt(rng()) * r;
        const fx = x + Math.cos(a) * dd;
        const fy = y + Math.sin(a) * dd * 0.85;
        if (fx > ex(fy) + 6 || fy < -12 || fy > bottom + 12 || fx < -12) continue;
        const f = { x: fx, y: fy, r: fs * 0.5 * (0.65 + rng() * 0.65), L: light(fx, fy, x, y, r), rot: rng() * TAU };
        if (lobe) lobe.flowers.push(f);
        else if (isBlur(fx, fy)) coreBlur.push(f);
        else core.push(f);
      }
    }

    for (let i = 0; i < sprays; i++) {
      const xr = 190 + 275 * ((i + rng()) / Math.max(1, sprays));
      let x = xr * R;
      let y = 130 + 0.18 * (xr - 190) + rng() * 48;
      const len = (65 + rng() * 140) * (xr < 340 ? 1 : 0.72);
      let a = Math.PI / 2 + (rng() - 0.5) * 0.5;
      const pts = [{ x, y }];
      const flowers = [];
      let dist = 0;
      let nextF = 12 + rng() * 8;
      const steps = Math.ceil(len / 6);
      for (let s = 0; s < steps; s++) {
        a += (Math.PI / 2 - a) * 0.1 + (rng() - 0.5) * 0.15;
        x += Math.cos(a) * 6;
        y += Math.sin(a) * 6;
        if (y > bottom - 14) break;
        pts.push({ x, y });
        dist += 6;
        if (dist >= nextF) {
          nextF = dist + 10 + rng() * 7;
          const last = s >= steps - 2;
          const fr = last ? 7.5 + rng() * 3.5 : 4 + rng() * 4;
          const ox = x + (rng() - 0.5) * 8;
          const oy = y;
          if (ox > ex(oy) + 28) continue;
          const n = Math.round(fr * fr * 0.18) + 3;
          for (let k = 0; k < n; k++) {
            const aa = rng() * TAU;
            const dd = Math.sqrt(rng()) * fr;
            const fx = ox + Math.cos(aa) * dd;
            const fy = oy + Math.sin(aa) * dd * 0.85;
            flowers.push({
              x: fx,
              y: fy,
              r: fs * 0.5 * (0.65 + rng() * 0.65),
              L: clamp01(light(fx, fy, ox, oy, fr) + 0.1),
              rot: rng() * TAU
            });
          }
        }
      }
      if (flowers.length) groups.push({ pts, flowers, anchor: pts[0], tip: pts[pts.length - 1], back: rng() < 0.3 });
    }
    return { branches, groups, core, coreBlur };
  }

  function bakeScene(Wd, Hd, geo) {
    // LARGE dramatic left-side blossom tree spanning full viewport height
    const u = (Hd / 414) * (PROPS.scale / 100);
    const maxTreeW = Math.min(Wd * 0.46, Hd * 1.05);
    const baseTreeW = 485 * (ADVANCED.crownReach / 100) * u;
    const sx = baseTreeW > maxTreeW ? u * (maxTreeW / baseTreeW) : u;
    const sy = u;

    const blossom = parseColor(PROPS.blossomColor, [207, 160, 255]);
    const white = [255, 255, 255];
    const hl = ADVANCED.highlight / 100;
    const pal = [];
    const dark = [];
    const lite = [];
    const eye = [];
    const eyeBase = mix(blossom, [190, 50, 105], 0.5);

    for (let i = 0; i <= 64; i++) {
      const L = i / 64;
      const b = Math.min(1.3, 0.34 + 0.96 * Math.pow(L, 1.1) * hl);
      const c = b <= 1 ? [blossom[0] * b, blossom[1] * b, blossom[2] * b] : mix(blossom, white, Math.min(0.32, b - 1));
      pal.push(rgbStr(c));
      dark.push(rgbStr(mix(c, [20, 10, 18], 0.45)));
      lite.push(rgbStr(mix(c, white, 0.3)));
      const b0 = Math.min(1, b);
      eye.push(rgbStr([eyeBase[0] * b0, eyeBase[1] * b0, eyeBase[2] * b0]));
    }
    const peak = rgbStr(mix(blossom, white, 0.36));

    const drawFlowers = (g, fl, res = 1) => {
      const list = fl.slice().sort((a, b) => a.L - b.L);
      for (const f of list) {
        const X = f.x * sx;
        const Y = f.y * sy;
        const R = f.r * u;
        const ci = Math.round(f.L * 64);
        if (R * res < 3) {
          g.fillStyle = pal[ci];
          g.beginPath();
          for (let k = 0; k < 5; k++) {
            const a = f.rot + k * 1.2566;
            const px = X + Math.cos(a) * R * 0.45;
            const py = Y + Math.sin(a) * R * 0.45;
            g.moveTo(px + R * 0.5, py);
            g.arc(px, py, R * 0.5, 0, TAU);
          }
          g.fill();
        } else {
          g.save();
          g.translate(X, Y);
          g.rotate(f.rot);
          g.fillStyle = pal[ci];
          g.beginPath();
          for (let k = 0; k < 5; k++) {
            const a = k * 1.2566;
            const cx = Math.cos(a) * R * 0.5;
            const cy = Math.sin(a) * R * 0.5;
            g.moveTo(cx + Math.cos(a) * R * 0.5, cy + Math.sin(a) * R * 0.5);
            g.ellipse(cx, cy, R * 0.5, R * 0.34, a, 0, TAU);
          }
          g.fill();
          g.strokeStyle = dark[ci];
          g.lineWidth = Math.max(0.45 / res, R * 0.07);
          g.globalAlpha = 0.5;
          g.stroke();
          g.globalAlpha = 0.42 * f.L;
          g.fillStyle = lite[ci];
          g.beginPath();
          for (let k = 0; k < 5; k++) {
            const a = k * 1.2566;
            const cx = Math.cos(a) * R * 0.6;
            const cy = Math.sin(a) * R * 0.6;
            g.moveTo(cx + Math.cos(a) * R * 0.26, cy + Math.sin(a) * R * 0.26);
            g.ellipse(cx, cy, R * 0.26, R * 0.16, a, 0, TAU);
          }
          g.fill();
          g.globalAlpha = 1;
          g.fillStyle = eye[ci];
          g.beginPath();
          g.arc(0, 0, R * 0.25, 0, TAU);
          g.fill();
          g.restore();
        }
        if (f.L > 0.78) {
          g.globalAlpha = 0.32 * smooth(0.78, 1, f.L);
          g.fillStyle = peak;
          g.beginPath();
          g.arc(X + R * 0.2, Y - R * 0.2, R * 0.4, 0, TAU);
          g.fill();
          g.globalAlpha = 1;
        }
      }
    };

    const strokeLine = (g, pts, w0, taper) => {
      g.strokeStyle = ADVANCED.branchColor;
      g.lineCap = 'round';
      for (let i = 0; i < pts.length - 1; i++) {
        g.lineWidth = Math.max(0.6, w0 * (1 - (i / pts.length) * taper));
        g.beginPath();
        g.moveTo(pts[i].x * sx, pts[i].y * sy);
        g.lineTo(pts[i + 1].x * sx, pts[i + 1].y * sy);
        g.stroke();
      }
    };

    const treeW = Math.min(Wd, Math.ceil(maxTreeW + 90 * u));

    const core = mk(treeW, Hd);
    const cg = core.getContext('2d');
    for (const l of geo.branches) strokeLine(cg, l.pts, l.w * u * 0.5, 0.6);
    drawFlowers(cg, geo.core);

    const fb = 1 / clamp(1 + ADVANCED.dofBlur * u * 0.5, 1, 12);
    const coreBlur = mk(treeW * fb, Hd * fb);
    const bg2 = coreBlur.getContext('2d');
    bg2.setTransform(fb, 0, 0, fb, 0, 0);
    drawFlowers(bg2, geo.coreBlur, fb);

    const srng = mulberry32(ADVANCED.seed + 3);
    const sprites = [];
    for (const gr of geo.groups) {
      if (!gr.flowers.length) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of gr.pts) { x0 = Math.min(x0, p.x * sx); y0 = Math.min(y0, p.y * sy); x1 = Math.max(x1, p.x * sx); y1 = Math.max(y1, p.y * sy); }
      for (const f of gr.flowers) { const R = f.r * u; x0 = Math.min(x0, f.x * sx - R); y0 = Math.min(y0, f.y * sy - R); x1 = Math.max(x1, f.x * sx + R); y1 = Math.max(y1, f.y * sy + R); }
      x0 -= 4; y0 -= 4; x1 += 4; y1 += 4;
      const c = mk(x1 - x0, y1 - y0);
      const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, -x0, -y0);
      if (gr.pts.length > 1) strokeLine(g, gr.pts, 0.9 * u * 0.5, 0.4);
      drawFlowers(g, gr.flowers, 1);
      const ax = gr.anchor.x * sx;
      const ay = gr.anchor.y * sy;
      const tx = gr.tip.x * sx;
      const ty = gr.tip.y * sy;
      sprites.push({
        c, bx: x0, by: y0, bw: x1 - x0, bh: y1 - y0,
        ax, ay, tx, ty, len: Math.hypot(tx - ax, ty - ay),
        back: gr.back, pf: 0.7 + srng() * 0.6, ph: srng() * TAU, ph2: srng() * TAU, th: 0
      });
    }

    const hq = 0.25;
    const hCan = mk(treeW * hq, Hd * hq);
    const hg = hCan.getContext('2d');
    hg.setTransform(hq, 0, 0, hq, 0, 0);
    hg.fillStyle = peak;
    const allF = geo.core.concat(geo.coreBlur);
    for (const gr of geo.groups) for (const f of gr.flowers) allF.push(f);
    for (const f of allF) {
      if (f.L < 0.78) continue;
      hg.globalAlpha = 0.7 * ((f.L - 0.78) / 0.22);
      hg.beginPath();
      hg.arc(f.x * sx, f.y * sy, f.r * u * 1.6, 0, TAU);
      hg.fill();
    }

    const bg = mk(Wd / 2, Hd / 2);
    const b = bg.getContext('2d');
    b.setTransform(0.5, 0, 0, 0.5, 0, 0);
    const lin = b.createLinearGradient(0, 0, Wd, Hd);
    lin.addColorStop(0, '#140C22');
    lin.addColorStop(0.45, '#0B0812');
    lin.addColorStop(1, '#110D1B');
    b.fillStyle = lin;
    b.fillRect(0, 0, Wd, Hd);

    // Warm moonlit halo right behind the large left tree
    const haze = parseColor(ADVANCED.hazeColor, [56, 37, 74]);
    const hz = b.createRadialGradient(treeW * 0.62, Hd * 0.28, 0, treeW * 0.62, Hd * 0.28, Math.max(Wd * 0.45, Hd * 0.72));
    hz.addColorStop(0, rgbStr(haze, ADVANCED.hazeOpacity / 100));
    hz.addColorStop(1, rgbStr(haze, 0));
    b.fillStyle = hz;
    b.fillRect(0, 0, Wd, Hd);

    return { treeW, core, coreBlur, sprites, halo: hCan, bg };
  }

  function mountMoonlitBackdrop() {
    const layer = document.createElement('div');
    layer.id = 'moonlit-backdrop';
    layer.className = 'moonlit-backdrop';
    layer.setAttribute('aria-hidden', 'true');

    const canvas = document.createElement('canvas');
    canvas.id = 'moonlit-canvas';
    canvas.className = 'moonlit-canvas';
    layer.appendChild(canvas);
    document.body.insertBefore(layer, document.body.firstChild);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let Wd = 0, Hd = 0, dpr = 1;
    const resize = () => {
      dpr = Math.min(1.75, window.devicePixelRatio || 1);
      Wd = Math.max(1, Math.round(window.innerWidth * dpr));
      Hd = Math.max(1, Math.round(window.innerHeight * dpr));
      if (canvas.width !== Wd) canvas.width = Wd;
      if (canvas.height !== Hd) canvas.height = Hd;
    };
    window.addEventListener('resize', resize);
    resize();

    const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const reduced = !!(mq && mq.matches);

    const blossom = parseColor(PROPS.blossomColor, [207, 160, 255]);
    const pc = parseColor(ADVANCED.petalColor, [237, 230, 234]);
    const petalCols = [];
    for (let i = 0; i < 8; i++) petalCols.push(rgbStr(mix(pc, blossom, (i / 7) * 0.62)));

    // Every petal falls continuously FROM THE TOP edge across the full width of the screen
    const pr = mulberry32(ADVANCED.seed + 5);
    const liveRng = mulberry32(ADVANCED.seed + 17);
    const parts = [];
    for (let i = 0; i < PROPS.petals; i++) {
      const z = Math.pow(pr(), Math.log(0.7) / Math.log(1 - ADVANCED.nearShare / 100));
      parts.push({
        x: pr(),
        y: -0.06 + pr() * 1.12,
        z,
        ph: pr() * TAU,
        wob: TAU / (1.3 + pr()),
        spin: pr() * TAU,
        spinV: 1.2 + pr() * 2.2,
        rot: pr() * TAU,
        ci: Math.floor(pr() * 8),
        a: clamp(0.42 + 0.55 * z + (pr() - 0.5) * 0.16, 0.28, 0.96)
      });
    }
    parts.sort((a, b) => a.z - b.z);

    const bokehRng = mulberry32(ADVANCED.seed + 23);
    const ev = [{ t0: 0.4, x: 0.58, s: 0.5 }, { t0: 1.9, x: 0.82, s: 0.85 }];
    let nextEv = 4.4;

    let geo = null;
    let scene = null;
    let sceneKey = '';
    let last = -1;
    let t = 0;

    function frame(now) {
      requestAnimationFrame(frame);
      const dt = last < 0 ? 0 : Math.min((now - last) / 1000, 0.05);
      last = now;
      if (Wd < 2 || Hd < 2) return;

      const spd = reduced ? 0 : PROPS.speed / 50;
      const dts = dt * spd;
      t += dts;

      if (!geo) {
        geo = buildTree(ADVANCED.seed, ADVANCED.flowers, ADVANCED.flowerSize, ADVANCED.clumpSize, ADVANCED.twigs, ADVANCED.crownReach, 414);
      }
      const sk = `${Wd}|${Hd}`;
      if (!scene || sk !== sceneKey) {
        scene = bakeScene(Wd, Hd, geo);
        sceneKey = sk;
      }

      while (nextEv < t + 1) {
        ev.push({ t0: nextEv, x: 0.1 + 0.85 * bokehRng(), s: 0.42 + 0.58 * bokehRng() });
        nextEv += (ADVANCED.bokehEvery / 1000) * (0.7 + 0.6 * bokehRng());
      }
      if (ev.length > 5) ev.splice(0, ev.length - 5);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.drawImage(scene.bg, 0, 0, Wd, Hd);

      const treeAlpha = Wd / dpr < 720 ? 0.36 : 0.98;

      ctx.save();
      ctx.globalAlpha = 0.5 * (PROPS.glow / 60) * treeAlpha;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(scene.halo, 0, 0, scene.treeW, Hd);
      ctx.restore();

      const swayA = (ADVANCED.swayAmp / 1000) * scene.treeW;
      const period = ADVANCED.swayPeriod / 1000;
      for (const s of scene.sprites) {
        const reach = clamp(s.tx / Math.max(1, scene.treeW * 0.7), 0.15, 1.3);
        const thA = (swayA * reach) / Math.max(s.len, 8);
        const om = TAU / (period * s.pf);
        s.th = (thA * (Math.sin(om * t + s.ph) + 0.35 * Math.sin(2.27 * om * t + s.ph2))) / 1.35;
      }

      const drawSprites = (back) => {
        for (const s of scene.sprites) {
          if (s.back !== back) continue;
          const c = Math.cos(s.th), sn = Math.sin(s.th);
          ctx.setTransform(c, sn, -sn, c, s.ax, s.ay);
          ctx.drawImage(s.c, s.bx - s.ax, s.by - s.ay, s.bw, s.bh);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      };

      ctx.globalAlpha = treeAlpha;
      ctx.drawImage(scene.coreBlur, 0, 0, scene.treeW, Hd);
      drawSprites(true);
      ctx.drawImage(scene.core, 0, 0, scene.treeW, Hd);
      drawSprites(false);
      ctx.globalAlpha = 1;

      // Continuous snowfall of blossoms strictly FROM THE TOP across the entire screen!
      const uP = (Hd / 414) * (PROPS.scale / 100) * (ADVANCED.petalSize / 100);
      for (const p of parts) {
        p.y += (0.032 + 0.115 * p.z) * (ADVANCED.fallSpeed / 100) * dts;
        p.x += (ADVANCED.drift / 1000) * (0.4 + p.z) * dts;
        p.spin += p.spinV * dts;
        if (p.y > 1.07) {
          p.y = -0.04 - liveRng() * 0.1;
          p.x = liveRng();
        }
        if (p.x > 1.06) p.x -= 1.12;
        if (p.x < -0.06) p.x += 1.12;

        const wx = Math.sin(p.wob * t + p.ph) * (0.006 + 0.011 * p.z) * Wd;
        const X = p.x * Wd + wx;
        const Y = p.y * Hd;
        const r = (0.8 + 2.4 * Math.pow(p.z, 1.45)) * uP;
        const face = Math.abs(Math.cos(p.spin));
        const ang = p.rot + 0.55 * Math.sin(p.wob * t + p.ph);
        ctx.fillStyle = petalCols[p.ci];
        if (p.z > 0.72) {
          ctx.globalAlpha = p.a * 0.18;
          ctx.beginPath();
          ctx.ellipse(X, Y, r * 1.9, Math.max(0.6 * r, 1.4 * r * face), ang, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = p.a * (0.54 + 0.46 * face);
        ctx.beginPath();
        ctx.ellipse(X, Y, r, Math.max(0.35 * r, 0.85 * r * face), ang, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Soft near-lens bokeh falling from the top
      if (!reduced) {
        const pink = mix(blossom, [255, 255, 255], 0.35);
        ctx.globalCompositeOperation = 'lighter';
        for (const e of ev) {
          const age = t - e.t0;
          const life = 0.32 + 0.14 * e.s;
          if (age < 0 || age > life) continue;
          const a = Math.pow(Math.sin(Math.PI * (age / life)), 0.8) * (ADVANCED.bokehOpacity / 100);
          const r = (ADVANCED.bokehSize / 100) * Math.min(Wd, Hd) * 0.5 * e.s;
          const x = e.x * Wd + 0.08 * Wd * age;
          const y = -r + 2.3 * Hd * age;
          ctx.setTransform(1.15, 0, 0, 0.9, x, y);
          const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
          gr.addColorStop(0, `rgba(255,250,252,${a})`);
          gr.addColorStop(0.5, rgbStr(pink, a * 0.45));
          gr.addColorStop(1, rgbStr(pink, 0));
          ctx.fillStyle = gr;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, TAU);
          ctx.fill();
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountMoonlitBackdrop);
  } else {
    mountMoonlitBackdrop();
  }
})();
