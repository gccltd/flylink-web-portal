// Nova source sky / field / front-light layers, ported faithfully
// from Flink-StarGift-Nova (sky.js): per-pixel painted sky with
// horizon limb, stardust, luminous curves and planet; animated
// field (twinkling stars, meteors, platform ellipses, light trails,
// long-exposure streaks, god rays, shock rings, halo trails) and
// front light (seam flare, blast stream, spark streaks, dissolve
// sparks, card scan flare). Nothing is simplified away.
//
// The only deviations are the sanctioned jank fixes, none of which
// change the visuals:
//  - paintSky is precomputed into an offscreen cache during idle
//    time, in time-sliced row chunks (the per-pixel loop no longer
//    blocks one frame), and blitted on resize/theme change.
//  - color()/haze() results are cached (alpha is already quantized
//    to 1/255 by the source), so the per-frame layers stop
//    allocating hundreds of gradient objects and color strings.
//  - trail() reuses a preallocated point buffer.
//  - Fireworks (front spark streaks here, celebration pieces in
//    nova-celebration.ts) fade out 2.05–2.35s, before the card
//    settles at 2.34–2.88s, so they never cover the card face.

const { sin, cos, PI, exp, max, min, abs, sqrt, pow, floor, atan2 } = Math;
const TAU = 2 * PI;
export const clamp01 = (x: number) => min(1, max(0, x));
export const ramp = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));
export const smooth = (x: number) => x * x * (3 - 2 * x);
export const cubic = (x: number) => 1 - (1 - x) ** 3;
export const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
export const at = (t: number, a: number, b: number) => smooth(ramp(t, a, b));
export const pulse = (t: number, c: number, d: number) => exp(-(((t - c) / d) ** 2));
const random = (seed: number) => () =>
  ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5), 16),
];

// Alpha is quantized to a byte exactly like the source; caching the
// resulting string removes per-frame string allocation.
const colorCache = new Map<string, string>();
export function color(hex: string, a: number): string {
  const byte = Math.round(clamp01(a) * 255);
  const key = hex + byte;
  let hit = colorCache.get(key);
  if (hit === undefined) {
    if (colorCache.size > 4096) colorCache.clear();
    hit = hex + byte.toString(16).padStart(2, "0");
    colorCache.set(key, hit);
  }
  return hit;
}

export type NovaScheme = {
  bg: string; core: string; g1: string; g2: string; a: string; b: string;
  p: [string, string, string]; conf: string[];
};
// Source schemes: tech / pink (cute) / gold (black-gold).
export const NOVA_SCHEMES: NovaScheme[] = [
  { bg: "#010413", core: "#113b97", g1: "#026af1", g2: "#6d27ea", a: "#46dfff", b: "#9a69ff", p: ["#0b1670", "#3546e8", "#65befd"], conf: ["#08deff", "#a4c7ff", "#9671ff", "#f4d2ff", "#fff2b1"] },
  { bg: "#100622", core: "#762960", g1: "#694df5", g2: "#ed3e86", a: "#ff94cb", b: "#b69bff", p: ["#46145d", "#d051ad", "#ffaacb"], conf: ["#ff76de", "#ffc3e9", "#d599ff", "#aaddff", "#fff7e2"] },
  { bg: "#060505", core: "#563219", g1: "#9f4609", g2: "#bf6220", a: "#ffdf8e", b: "#ffad57", p: ["#381710", "#b06121", "#ffca78"], conf: ["#fff1b3", "#eea342", "#ffdd99", "#f68322", "#fff9eb"] },
];

export type NovaEnv = {
  w: number; h: number; dpr: number;
  cx: number; cy: number; unit: number; wide: boolean;
  cardW: number; cardH: number;
};
export type NovaPose = {
  charge: number; blast: number; offY: number; scale: number;
  rz: number; fall: number;
};
export type NovaCard = { scale: number; y: number; scan: number };

type Ctx = CanvasRenderingContext2D;

// haze() gradient lives in unit space (geometry comes from the
// transform), so it is cacheable per context/tone/alpha/curve.
const hazeCache = new WeakMap<Ctx, Map<string, CanvasGradient>>();
function hazeGradient(c: Ctx, tone: string, alpha: number, curve: number): CanvasGradient {
  let per = hazeCache.get(c);
  if (!per) { per = new Map(); hazeCache.set(c, per); }
  const key = `${tone}|${Math.round(clamp01(alpha) * 255)}|${curve}`;
  let gr = per.get(key);
  if (!gr) {
    if (per.size > 1024) per.clear();
    gr = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, color(tone, alpha));
    gr.addColorStop(curve, color(tone, alpha * .51));
    gr.addColorStop(.68, color(tone, alpha * .11));
    gr.addColorStop(1, color(tone, 0));
    per.set(key, gr);
  }
  return gr;
}

export function haze(c: Ctx, x: number, y: number, w: number, h: number,
  tone: string, alpha = 1, curve = .26) {
  if (!(w > 0 && h > 0 && alpha > .001)) return;
  c.save(); c.translate(x, y); c.scale(w, h);
  c.fillStyle = hazeGradient(c, tone, alpha, curve);
  c.fillRect(-1, -1, 2, 2); c.restore();
}

export function star(c: Ctx, x: number, y: number, r: number, tone: string,
  opacity = 1, theta = 0) {
  if (r < .4 || opacity < .018) return;
  c.save(); c.translate(x, y); c.rotate(theta); c.globalAlpha = clamp01(opacity);
  haze(c, 0, 0, r * 1.88, r * 1.88, tone, .65, .15);
  c.beginPath(); c.moveTo(0, -r);
  for (let k = 0; k < 4; k++) { c.quadraticCurveTo(.023 * r, -.03 * r, r, 0); c.rotate(PI * .5); }
  c.fillStyle = "#ffffff"; c.fill(); c.restore();
}

function ellipse(c: Ctx, x: number, y: number, rx: number, ry: number,
  col: string | CanvasGradient, line = 1, tilt = 0, from = 0, to = TAU) {
  c.beginPath(); c.ellipse(x, y, rx, ry, tilt, from, to);
  c.strokeStyle = col; c.lineWidth = line; c.stroke();
}

const noise = (() => {
  const ran = random(77), table = Float32Array.from({ length: 65536 }, ran);
  return (x: number, y: number) => {
    const i = floor(x), j = floor(y), u = smooth(x - i), v = smooth(y - j), a = (i + j * 271) & 65535;
    return lerp(lerp(table[a], table[(a + 1) & 65535], u),
      lerp(table[(a + 271) & 65535], table[(a + 272) & 65535], u), v);
  };
})();

// --- paintSky, time-sliced into an offscreen cache -----------------
// Identical math and rng sequence to the source; the per-pixel loop
// advances a few rows per step() so idle prewarm never blocks a
// frame for the whole sky. finish() completes synchronously (used
// if the user clicks before the idle slices are done).
export class SkyPainter {
  readonly canvas: HTMLCanvasElement;
  private c: Ctx;
  private E: NovaEnv;
  private P: NovaScheme;
  private rng = random(181);
  private tex: HTMLCanvasElement;
  private im: ImageData;
  private W: number;
  private H: number;
  private row = 0;
  private done = false;
  private L: [number, number, number];
  private R: [number, number, number];
  private A: [number, number, number];
  private B: [number, number, number];
  private gold: boolean;
  private pink: boolean;
  private horizon: boolean;
  private radius: number;

  constructor(E: NovaEnv, theme: number) {
    this.E = E;
    this.P = NOVA_SCHEMES[theme];
    this.gold = theme === 2;
    this.pink = theme === 1;
    this.horizon = !(this.gold || this.pink);
    const { w, h, cx, cy, unit: q } = E;
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.round(w * E.dpr);
    this.canvas.height = Math.round(h * E.dpr);
    this.c = this.canvas.getContext("2d")!;
    this.c.setTransform(E.dpr, 0, 0, E.dpr, 0, 0);
    const c = this.c, P = this.P;
    c.fillStyle = P.bg; c.fillRect(0, 0, w, h);
    c.save(); c.globalCompositeOperation = "lighter";
    haze(c, cx, cy, h * .77, h * .83, P.core, .63);
    haze(c, cx + q, cy - .5 * q, q * 3.97, q * 4.31, P.g2, .26);
    haze(c, cx - q, cy, q * 3.5, q * 3.61, P.g1, .24);
    this.tex = document.createElement("canvas");
    // Per-pixel sky at (near) backing resolution: the old 1540 cap
    // upscaled the sky on any wider stage. Painting is idle-sliced
    // and cached, so the higher cap costs idle time, not frames.
    this.W = this.tex.width = Math.min(2560, Math.ceil(w * E.dpr));
    this.H = this.tex.height = Math.round(this.W * h / w);
    this.im = this.tex.getContext("2d")!.createImageData(this.W, this.H);
    this.L = rgb(P.g1); this.R = rgb(P.g2); this.A = rgb(P.a); this.B = rgb(P.b);
    this.radius = max(w * 1.27, 11 * q);
  }

  private line(x: number): number {
    const { cx, cy, unit: q } = this.E;
    return cy + .74 * q + (x - cx) * (x - cx) / (2 * this.radius) + .062 * (x - cx);
  }

  /** Advance the per-pixel loop for up to budgetMs. True when done. */
  step(budgetMs: number): boolean {
    if (this.done) return true;
    const start = performance.now();
    const { w, h, cx, cy, unit: q } = this.E;
    const { W, H, L, R, A, B, horizon, pink, rng } = this;
    const d = this.im.data;
    const cirrus = (x: number, y: number) => {
      const a = noise(x, y);
      return .4 * a + .26 * noise(2.06 * x + a, 2.1 * y) + .16 * noise(4.7 * x, 4.51 * y + a)
        + .09 * noise(9.23 * x, 9.43 * y) + .06 * noise(19 * x, 19 * y) + .03 * noise(41.5 * x, 41 * y);
    };
    while (this.row < H) {
      const j = this.row;
      let i = j * W * 4;
      for (let k = 0; k < W; k++, i += 4) {
        const a = k * w / W, b = j * h / H, x = (a - cx) / q, y = (b - cy) / q;
        const z = (b - this.line(a)) / q, drift = y + .33 * x + .12 * sin(1.23 * x + 1) - .06;
        const center = exp(-.024 * x * x);
        const f = noise(x * .413 + 91, y * .57 + 1);
        const m = cirrus(.82 * x + 1.08 * f + 74, .86 * y + 1.7 * f + 1.7);
        const fd = abs(drift + (m - .5) * 1.8 + (f - .5) * 1.09);
        const hue = smooth(clamp01(x * .207 + .55));
        let amount = pow(m, 2.67) * exp(-.287 * drift * drift)
          * (.58 + 1.35 * exp(-2.7 * fd) + .78 * exp(-7 * fd)) * center;
        let white = 0, light = 0;
        if (horizon) {
          const v = abs(z);
          const spot = .4 + .56 * exp(-.69 * ((x + 2.96) ** 2));
          if (z < 0) {
            light = spot * (.86 * exp(-13 * v) + .34 * exp(-3.6 * v));
            white = .93 * exp(-76 * v) * spot;
          } else {
            const n = cirrus(x * .74 + 143, 3.8 * sqrt(z) + 6);
            amount = .5 * exp(-2.9 * v) + .16 * exp(-1.22 * v) + .19 * exp(-3 * v) * n;
            light = spot * (.55 * exp(-8 * v) + .87 * exp(-32 * v) + 1.35 * pow(n, 3.5) * exp(-1.38 * v));
            white = exp(-52 * v) * spot;
          }
          light *= center; white *= center;
        } else if (pink) {
          const cloud = cirrus(x * .52 + 5.8, y * .78 + 198);
          light = .87 * pow(cloud, 2.28) * exp(-.58 * (z + .2) ** 2) + .17 * pow(m, 2.11);
          amount *= .77;
        } else {
          const u = y - .102 * x + .18 * sin(x * .7 + f);
          amount = amount * .45 + .27 * exp(-abs(u) * 2) * m;
          light = .31 * pow(f, 2) * exp(-.55 * u * u);
        }
        const baseA = amount * (1 - hue), baseB = amount * hue;
        const br = light + amount * max(0, m - .617) * 2.7;
        const grain = (rng() - .5) * 3.8;
        for (let l = 0; l < 3; l++) {
          d[i + l] = baseA * L[l] + baseB * R[l]
            + br * (horizon ? A[l] : lerp(B[l], A[l], hue)) + 255 * white + grain;
        }
        d[i + 3] = 255;
      }
      this.row++;
      if ((this.row & 7) === 0 && performance.now() - start > budgetMs) return false;
    }
    this.finishComposite();
    this.done = true;
    return true;
  }

  finish(): HTMLCanvasElement {
    while (!this.step(Number.POSITIVE_INFINITY)) { /* complete now */ }
    return this.canvas;
  }

  private finishComposite() {
    const { w, h, cx, cy, unit: q, wide } = this.E;
    const c = this.c, P = this.P, rng = this.rng;
    const gold = this.gold, pink = this.pink, horizon = this.horizon;
    this.tex.getContext("2d")!.putImageData(this.im, 0, 0);
    c.drawImage(this.tex, 0, 0, w, h);
    if (horizon) {
      const x = cx - min(q * 2.97, w * .369), y = this.line(x);
      haze(c, x, y, q * 2.34, q * .77, P.g1, .65);
      haze(c, x, y, q * 1.12, q * .241, P.a, .72);
      haze(c, x, y, q * .35, q * .112, "#e2f9ff", .89);
      haze(c, x, y, q * 2.72, 1.98, "#c1fbff", .87);
      for (let i = 0; i < 4100; i++) {
        const sx = rng() * w, z = rng() ** 1.82 * 1.59;
        const density = noise(sx / q * 1.8, z * 6.03 + 5.67) + .3 * noise(sx / q * 6.9, z * 19.6);
        if (density < .73) continue;
        const sy = this.line(sx) + q * (z + .05), a = .68 * rng() * exp(-2.61 * z);
        c.fillStyle = color(i % 4 === 0 ? "#ffbb70" : P.a, a);
        c.fillRect(sx, sy, .69 + 1.76 * rng(), .54 + .65 * rng());
      }
    }
    for (let i = 0; i < w * h / (gold ? 723 : 479); i++) {
      const x = w * rng(), y = rng() * h, sz = rng() ** 9;
      if (horizon && y > this.line(x)) continue;
      const b = rng() * (.33 + .57 * sin(PI * y / h));
      c.fillStyle = color(i % 4 === 0 ? P.a : i % 3 === 0 ? P.b : "#f3f7ff", b);
      c.beginPath(); c.arc(x, y, .18 + .81 * sz, 0, TAU); c.fill();
      if (sz > .67) haze(c, x, y, sz * 4.6, sz * 4.6, i % 2 === 0 ? P.a : P.b, b * .53);
    }
    // Slow luminous curves are etched behind the foreground orbits.
    for (let i = 0; i < 94; i++) {
      const a = i / 93;
      const path = new Path2D();
      path.moveTo(cx - 12 * q, cy + q * (1.06 + 1.21 * a));
      path.bezierCurveTo(cx - 3.54 * q, cy + q * (2.12 - 1.61 * a),
        cx + 6 * q, cy + q * (.56 + a * 1.62), cx + 10 * q, cy - q * (2.6 + a * 2.32));
      const g = c.createLinearGradient(cx - 10 * q, 0, cx + 10 * q, 0);
      const stops: [number, string, number][] =
        [[0, P.g1, 0], [.32, P.a, .38], [.62, P.b, .96], [.84, P.a, .56], [1, P.b, .02]];
      for (const [stop, col, opacity] of stops) g.addColorStop(stop, color(col, opacity));
      c.strokeStyle = g; c.lineWidth = i % 12 === 0 ? .93 : .46;
      c.globalAlpha = (gold ? .24 : .098) * (.15 + rng() * .82);
      c.stroke(path);
    }
    c.restore();
    if (!gold && !wide) {
      const r = min(w * .042, q * .43);
      const x = cx + min(q * 4.56, w * .37), y = cy - 1.62 * q;
      c.save(); c.translate(x, y); c.rotate(pink ? -.68 : .62);
      haze(c, 0, 0, 2.1 * r, 2.1 * r, P.g2, .4);
      const g = c.createRadialGradient(.36 * r, .36 * r, .39 * r, .36 * r, .37 * r, 1.52 * r);
      const stops: [number, string][] =
        [[0, P.bg], [.53, P.p[0]], [.83, P.p[1]], [.96, P.p[2]], [1, "#ffecfd"]];
      for (const [a, b] of stops) g.addColorStop(a, b);
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill(); c.clip();
      for (let i = 0; i < 2400; i++) {
        const u = rng() * 2 - 1, v = rng() * 2 - 1;
        const density = noise(7 * u + 21, v * 10 + 15);
        c.fillStyle = color(P.a, density * density * rng() * .061);
        c.beginPath(); c.arc(u * r, v * r, .12 + r * rng() * .05, 0, TAU); c.fill();
      }
      c.restore();
    }
  }
}

const skyCache = new Map<string, HTMLCanvasElement>();
export function skyCacheKey(E: NovaEnv, theme: number): string {
  return `${theme}|${Math.round(E.w)}x${Math.round(E.h)}|${E.dpr.toFixed(3)}`;
}
export function cachedSky(E: NovaEnv, theme: number): HTMLCanvasElement | null {
  return skyCache.get(skyCacheKey(E, theme)) ?? null;
}
export function storeSky(E: NovaEnv, theme: number, canvas: HTMLCanvasElement) {
  if (skyCache.size >= 4) {
    const first = skyCache.keys().next().value;
    if (first !== undefined) skyCache.delete(first);
  }
  skyCache.set(skyCacheKey(E, theme), canvas);
}

function flare(c: Ctx, x: number, y: number, q: number, col: string,
  alpha: number, rotation = 0) {
  if (alpha <= .002) return;
  c.save(); c.translate(x, y); c.rotate(rotation);
  c.globalCompositeOperation = "lighter"; c.globalAlpha = clamp01(alpha);
  haze(c, 0, 0, q * 1.68, q * .215, col, .35);
  haze(c, 0, 0, q * 2.66, q * .023, col, .76);
  haze(c, 0, 0, q * 1.49, q * .009, "#fcfaff", .93);
  haze(c, 0, 0, q * .33, q * .187, "#ffffff", .87);
  haze(c, 0, 0, q * .054, q * .22, col, .64);
  c.restore();
}

// The tapered light trails are split at the depth plane, so they
// pass both behind and in front. Point buffer is preallocated.
const trailParts = new Float64Array(35 * 3);
function trail(c: Ctx, fn: (f: number) => [number, number, number], tail: number,
  tone: string, width: number, amount: number, front: boolean, opacity = 1) {
  if (amount < .01 || !opacity) return;
  const m = 34;
  for (let i = 0; i <= m; i++) {
    const p = fn(1 - i / m * tail);
    trailParts[i * 3] = p[0]; trailParts[i * 3 + 1] = p[1]; trailParts[i * 3 + 2] = p[2];
  }
  c.save(); c.lineCap = "round"; c.globalCompositeOperation = "lighter";
  const passes: [number, number, string][] =
    [[15, .051, tone], [6, .166, tone], [2.5, .47, tone], [.84, .89, "#edfbff"]];
  for (const [radius, alpha, col] of passes) {
    c.strokeStyle = col;
    for (let i = 1; i <= m; i++) {
      const ax = trailParts[(i - 1) * 3], ay = trailParts[(i - 1) * 3 + 1], az = trailParts[(i - 1) * 3 + 2];
      const bx = trailParts[i * 3], by = trailParts[i * 3 + 1];
      if ((az > 0) !== front) continue;
      const s = 1 - i / (m + 1);
      c.globalAlpha = clamp01(opacity * amount * alpha * s ** 1.36);
      c.lineWidth = max(.32, radius * width * (.15 + .85 * s) * (.66 + .27 * cos(i * .167)));
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
    }
  }
  const x = trailParts[0], y = trailParts[1], z = trailParts[2];
  if ((z > 0) === front) {
    haze(c, x, y, width * 14, width * 14, tone, amount * .75);
    haze(c, x, y, width * 5, width * 4, "#ffffff", amount);
  }
  c.restore();
}

function halo(c: Ctx, E: NovaEnv, P: NovaScheme, time: number, t: number, front: boolean) {
  const { cx, cy, unit: q } = E;
  const up = at(t, .02, .83), power = up * (1 - at(t, .84, 1.29));
  const glow = 1 - at(t, -.04, .45);
  const angle = 1.66 * time + 3.25 * up + 1.25 * at(t, .79, 1.04);
  const spread = at(t, .855, 1.27);
  const amount = (.46 + .34 * sin(.9 * time) ** 2) * glow + power;
  const size = 2.61 - .46 * power + 2.55 * spread;
  const dy = 1.05 - .88 * up;
  for (let j = 0; j < 2; j++) {
    const path = (f: number): [number, number, number] => {
      const a = angle + PI * j - 3.87 * (1 - f), x = cos(a) * size, z = sin(a);
      return [cx + q * x, cy + q * (z * (.51 + .13 * up) + dy - x * .255 + .068 * sin(a * 2. + t * .4)), z];
    };
    trail(c, path, 1, j ? P.a : P.b, q * .029, amount, front, j ? .85 : .65);
  }
  if (t > 1.38 && t < 3.08) {
    const out = at(t, 1.38, 2.02) * (1 - at(t, 2.54, 3.08))
      * (front ? 1 - .93 * at(t, 2.23, 2.58) : 1);
    const r = 1.24 + 2.14 * at(t, 1.44, 2.81);
    for (let k = 0; k < 2; k++) {
      const path = (f: number): [number, number, number] => {
        const a = 4.58 * (t - 1.38) + PI * k - 2.86 * (1 - f);
        const z = sin(a), x = r * cos(a);
        return [cx + q * x, cy + q * (-.45 + .64 * z + .398 * x + .28 * cos(2.73 * t)), z];
      };
      trail(c, path, 1, k ? P.a : P.b, q * .032, out, front, .86);
    }
  }
}

const rayCache = new Map<string, HTMLCanvasElement>();
export function rayTexture(tone: string): HTMLCanvasElement {
  const hit = rayCache.get(tone);
  if (hit) return hit;
  const a = document.createElement("canvas"); a.width = 104; a.height = 320;
  const c = a.getContext("2d")!, map = c.createImageData(104, 320), rgb0 = rgb(tone);
  for (let i = 0; i < 320; i++) {
    const v = 1 - i / 320;
    for (let j = 0; j < 104; j++) {
      const k = (i * 104 + j) * 4, b = (j - 52) / (4 + 48 * v);
      const luminance = exp(-4.6 * b * b) * .44 + .14 * exp(-1.5 * b * b);
      for (let ch = 0; ch < 3; ch++) map.data[k + ch] = lerp(253, rgb0[ch], smooth(clamp01(v * 1.4)));
      map.data[k + 3] = 255 * luminance * (1 - v) ** 1.4;
    }
  }
  c.putImageData(map, 0, 0); rayCache.set(tone, a); return a;
}

export function fieldAnimation(c: Ctx, E: NovaEnv, P: NovaScheme,
  time: number, t: number, pose: NovaPose) {
  const { w, h, cx: x, cy: y, unit: q } = E;
  const { charge, blast } = pose;
  const run = random(782);
  c.save(); c.globalCompositeOperation = "lighter";
  const flash = pulse(t, .932, .182), hit = pulse(t, 2.68, .17);
  for (let i = 0; i < 67; i++) {
    const a = run() * w, b = run() * h, s = 2 + run() ** 5 * 9;
    star(c, a, b, s, i % 2 ? P.a : P.b,
      .14 + .6 * (.5 + .5 * sin(time * 1.8 + i * 66)) ** 3, .17 * sin(time + i));
  }
  for (let i = 0; i < 5; i++) {
    const s = (.117 * time + i * .27 + run()) % 1;
    const dx = (i % 2 === 0 ? .12 : .86) + .27 * (.54 - s);
    const dy = .29 + (s - .5) * .22 + .034 * i;
    const a = sin(s * PI) ** 5;
    c.save(); c.translate(dx * w, dy * h); c.rotate(-.54);
    const col = i % 2 ? P.b : P.a;
    const n = (.47 + run() * 1.26) * q;
    const g = c.createLinearGradient(0, 0, n, 0);
    g.addColorStop(0, color("#ffffff", a));
    g.addColorStop(.24, color(col, .54 * a));
    g.addColorStop(1, color(col, 0));
    c.fillStyle = g;
    c.beginPath(); c.moveTo(0, -.6); c.lineTo(n, 0); c.lineTo(0, .6); c.fill();
    haze(c, 0, 0, 6, 6, col, .79 * a);
    haze(c, n * .32, 0, n * .62, 2.72, col, .27 * a);
    c.restore();
  }
  const py = y + 1.902 * q;
  c.save(); c.translate(x, py); c.scale(q, q);
  const s = 1 + .22 * charge + .39 * blast;
  haze(c, 0, 0, 4.73, .85, P.g1, .49);
  haze(c, 0, 0, 2.5, .334, P.a, .39 + .28 * blast);
  haze(c, 0, 0, 1.49, .133, "#ffffff", .42 + .49 * blast);
  for (let j = 0; j < 7; j++) {
    const r = [1.07, 1.51, 1.96, 2.48, 2.53, 2.96, 3.78][j] * s;
    const a = [.32, .48, .61, .87, .47, .33, .125][j];
    const g = c.createLinearGradient(-r, 0, r, 0);
    const stops: [number, string][] =
      [[0, P.g1], [.22, P.a], [.64, P.b], [.8, P.a], [1, P.g2]];
    for (const [f, col] of stops) g.addColorStop(f, color(col, a));
    ellipse(c, 0, 0, r, r * .124, g, (j === 3 ? 1.71 : .81) / q);
    if (j === 3 || j === 2) for (let b = 0; b < 4; b++) {
      c.globalAlpha = .2 / (b + 1);
      ellipse(c, 0, 0, r, r * .124, g, (3 + 6 * b) / q);
    }
    c.globalAlpha = 1;
  }
  for (let i = 0; i < 225; i++) {
    const r = (1.1 + run() ** 1.16 * 2.19) * s, th = run() * TAU + time * .25;
    const a = run(), b = run();
    c.fillStyle = color(i % 2 ? P.a : P.b, .17 + a * .79);
    const z = (.48 + b ** 3 * 1.4) / q;
    c.beginPath();
    c.arc(cos(th) * r, sin(th) * r * .13 - run() ** 5 * .41, z, 0, TAU);
    c.fill();
  }
  c.restore();
  for (let j = 0; j < 3; j++) {
    const path = (f: number): [number, number, number] => {
      const a = (.91 + .18 * j) * time + j * 2. - (1 - f) * 2.47 + 2.28 * charge;
      const r = (1.93 + j * .31) * s;
      return [x + q * r * cos(a), py + q * r * .124 * sin(a), -1];
    };
    trail(c, path, 1, j === 0 ? P.b : P.a, .023 * q, .96, false);
  }
  // Long exposure streaks, receding at a different rate at each depth.
  const pull = at(t, 0, .833), release = cubic(ramp(t, .848, 1.75));
  const speed = .93 * charge + flash;
  for (let i = 0; i < 334; i++) {
    const a = run() * TAU, b = run(), d = run(), k = run();
    const dist = 1.68 + 4.36 * d * d, depth = .25 + .76 * k;
    const pos = dist - pull * depth * 1.44 + release * depth * 7.1;
    const px = x + q * pos * cos(a), py2 = y + q * pos * sin(a) * .83;
    const alpha = (.12 + .78 * run()) * depth * (1 - at(t, 1.12, 1.85)) * (.38 + .74 * speed);
    if (!alpha) continue;
    const len = (.012 + speed * speed * .89 * b) * q;
    const hue = i % 2 ? P.a : P.b;
    c.save(); c.translate(px, py2); c.rotate(atan2(.83 * sin(a), cos(a)));
    if (speed > .08) {
      const beam = c.createLinearGradient(0, 0, len, 0);
      beam.addColorStop(0, color(hue, alpha * .08));
      beam.addColorStop(.21, color("#ffffff", alpha * .88));
      beam.addColorStop(.46, color(hue, alpha * .49));
      beam.addColorStop(1, color(hue, 0));
      c.fillStyle = beam;
      c.fillRect(0, -.76 * depth, len, 1.56 * depth);
      if (i % 3 === 0) haze(c, len * .21, 0, len * .73, .065 * q * depth, hue, alpha * .48);
    } else {
      c.fillStyle = color(hue, alpha); c.fillRect(0, 0, 1.35, 1.35);
    }
    c.restore();
  }
  const focus = at(t, 1.3, 2.13);
  haze(c, x, y - .13 * q, 3.9 * q, 3.49 * q, P.g2, .19 + .42 * focus + .32 * charge);
  haze(c, x, y, 3.77 * q, 2.61 * q, P.a, blast * .71 + focus * .25 + .44 * hit);
  if (t > .838 && t < 3.17) {
    const rays = at(t, .84, .984) * (1 - at(t, 1.43, 2.1)) + .37 * pulse(t, 2.722, .262);
    c.save(); c.translate(x, y + (.46 - .52 * blast) * q);
    for (let i = 0; i < 52; i++) {
      c.save(); c.rotate(run() * 2.53 - 1.266 + .093 * sin(time + i));
      const reach = q * (2.94 + run() * 3.43), span = (.05 + run() ** 2 * .64) * q;
      const alpha = .18 + .6 * run() ** 2;
      c.globalAlpha = alpha * rays;
      c.drawImage(rayTexture(i % 3 ? P.a : P.b), -span, -reach, span * 2, reach);
      c.restore();
    }
    c.restore();
    const rr = ramp(t, .858, 1.62), radius = q * (.3 + 6 * cubic(rr));
    if (rr < 1) for (let i = 0; i < 5; i++) {
      ellipse(c, x, y, radius, radius * .746,
        color(P.a, (1 - rr) ** 2 * .62 / (i + 1)), 1 + i * 3, -.08);
    }
  }
  c.restore();
  halo(c, E, P, time, t, false);
}

export function frontLight(c: Ctx, E: NovaEnv, P: NovaScheme,
  time: number, t: number, p: NovaPose, card: NovaCard) {
  const { cx: x, cy: y, unit: q } = E;
  halo(c, E, P, time, t, true);
  if (t < 0 || t > 3.43) return;
  const flash = pulse(t, .924, .12);
  const lock = at(t, .4, .86) * (1 - at(t, .867, 1.06));
  const seam = y - q * (p.offY + .18 * p.scale);
  c.save(); c.globalCompositeOperation = "lighter";
  flare(c, x, seam, q * .96, P.a, lock, -p.rz);
  haze(c, x, seam, q * 2.86, q * 2.3, P.a, flash * .75);
  haze(c, x, seam, q * 1.61, q * 1.12, "#ffffff", flash * .84);
  const stream = at(t, .86, .99) * (1 - at(t, 1.297, 1.702));
  const base = y - q * (p.offY + (.297 - p.fall) * p.scale);
  haze(c, x, base, q * p.scale * 1.72, q * .62, P.a, stream * .84);
  haze(c, x, base, q * p.scale * 1.39, q * .24, "#ffffff", stream);
  haze(c, x, base - q * .58, q * .73, q * 1.77, P.a, stream * .58);
  flare(c, x, base, q * .66, P.a, stream * .94, -.025);
  const run = random(7734);
  // Fireworks fade before the card settles (2.05–2.35s → 0) so the
  // burst never covers the card face; the burst itself is unchanged.
  const fireworksFade = 1 - at(t, 2.05, 2.35);
  for (let i = 0; i < 196; i++) {
    const age = t - .87 - run() * .39, a = run() * TAU, z = run(), len = run(), k = run();
    if (age <= 0 || age > 1.52 || fireworksFade <= 0) continue;
    const d = 1 - exp(-2.81 * age), r = (.35 + z * 3.71) * q;
    const xx = x + r * cos(a) * d;
    const yy = seam + q * (.12 + .82 * age * age - 1.92 * age) + r * sin(a) * d;
    const op = (1 - smooth(clamp01(age / 1.47))) * (.29 + .68 * k) * fireworksFade;
    if (t > 1.383 && abs(xx - x) < card.scale * 2.6 * q
      && abs(yy - y + card.y * q) < card.scale * 1.58 * q) continue;
    const delta = q * len * (.014 + .71 * exp(-7.19 * age));
    c.lineWidth = .73 + k * 1.55; c.lineCap = "round";
    c.strokeStyle = color(i % 2 ? "#fffaff" : P.a, op);
    c.beginPath(); c.moveTo(xx, yy);
    c.lineTo(xx - delta * cos(a), yy - delta * sin(a)); c.stroke();
    if (i % 3 === 0) haze(c, xx, yy, 8, 8, P.a, op * .7);
  }
  const dissolve = at(t, 1.395, 1.95);
  if (dissolve > 0 && dissolve < 1) {
    const dissolveY = y + (1.29 - 1.65 * dissolve) * q;
    haze(c, x, dissolveY, q * (1.42 - dissolve), .13 * q, P.a, sin(dissolve * PI));
    for (let i = 0; i < 136; i++) {
      const a = run() * 2 - 1, b = run(), k = run();
      const dx = a * q * (.78 + dissolve * .67);
      const dy = q * (.43 * b - .46 * dissolve * abs(a) + .046 * sin(i + 6 * dissolve));
      c.fillStyle = color(i % 2 ? P.a : "#f2fbff",
        sin(dissolve * PI) * (.26 + k * .71) * (1 - at(t, 1.65, 1.8)));
      c.fillRect(x + dx, dissolveY + dy, 1 + k * 1.15, 1 + k * .87);
    }
  }
  const clip = pulse(t, 2.023, .069);
  haze(c, x, y - .76 * q, .55 * q, 2.63 * q, P.a, clip * .62);
  flare(c, x, y - .76 * q, q * .97, P.a, clip, -.095);
  if (t > 2.504) {
    const strength = pulse(t, 2.827, .191);
    flare(c, x + q * (card.scan - .5) * 4.42, y - q * card.scale * 1.5,
      q * .92, P.a, strength, -.02);
  }
  c.restore();
}
