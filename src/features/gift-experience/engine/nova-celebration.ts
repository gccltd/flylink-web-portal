// Nova celebration flight, ported faithfully from
// Flink-StarGift-Nova (celebration.js): 46 stratified pieces —
// cut-crystal shards (tech), curled petals (cute), gold foil strips
// and ribbons (black-gold) — split into back/front depth layers,
// sampled from elapsed time so a skipped frame never changes a
// trajectory. The only deviation: pieces fade out 2.05–2.35s,
// before the card settles at 2.34–2.88s, so fireworks never cover
// the card face. Piece count, shapes and physics are unchanged.

import { at, clamp01, type NovaEnv } from "./nova-sky";

const { sin, cos, exp, min, max, abs, PI } = Math;
const tau = 2 * PI;
const ease = (x: number) => { x = min(1, max(0, x)); return x * x * (3 - 2 * x); };

type Ctx = CanvasRenderingContext2D;
type Piece = {
  n: number; near: boolean; direction: number; a: number;
  delay: number; lift: number; throwX: number; initialX: number;
  depth: number; drift: number; frequency: number; phase: number;
  speed: number; size: number; sink: number; lifetime: number;
  tint: number; roll: number;
};

let seed = 853552;
const rng = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
const flights: Piece[][] = [[], []];
// Stratified azimuth, three depth bands and a few defocused pieces
// crossing the lens.
for (let n = 0; n < 46; n++) {
  const near = n < 4, front = near || n % 3 === 0;
  const direction = n % 2 ? -1 : 1, a = (n * .381966 + .16 * rng()) % 1;
  flights[+front].push({
    n, near, direction, a,
    delay: near ? .14 + .29 * rng() : .035 + .26 * rng() ** 2,
    lift: near ? 2.1 + 5.8 * rng() : .46 + a * 12.3 + rng() * 1.6,
    throwX: near ? .76 + .25 * rng() : (.288 + .794 * rng()) * (1.27 - .485 * a),
    initialX: .12 + .69 * rng(),
    depth: (front ? 1 : -1) * (near ? 4.4 : .36 + 2.1 * rng()),
    drift: rng() * .41 - .115, frequency: 2.75 + 2.95 * rng(),
    phase: tau * rng(), speed: (2.3 + 4.6 * rng()) * (rng() > .5 ? 1 : -1),
    size: near ? .25 + .08 * rng() : (front ? .148 : .07) + .143 * rng() ** 1.7,
    sink: 2.47 + 1.34 * rng(), lifetime: 2.36 + 1.03 * rng(),
    tint: (n + (n >> 2)) % 4, roll: tau * rng(),
  });
}
for (const layer of flights) layer.sort((a, b) => a.depth - b.depth);

function gradient(c: Ctx, x: number, y: number, u: number, v: number, stops: string[]) {
  const g = c.createLinearGradient(x, y, u, v);
  for (let i = 0; i < stops.length; i++) g.addColorStop(i / (stops.length - 1), stops[i]);
  return g;
}
function halo(c: Ctx, size: number, color: string) {
  const g = c.createRadialGradient(0, 0, 0, 0, 0, size);
  g.addColorStop(0, color + "77"); g.addColorStop(.37, color + "38"); g.addColorStop(1, color + "00");
  c.fillStyle = g; c.fillRect(-size, -size, 2 * size, 2 * size);
}

// Project the crown and pavilion of a cut crystal. The reflected
// strip lights on adjacent facets move in opposite directions as
// their normals turn.
const crystals = [
  ["#1353ec", "#53ecff", "#e6feff"], ["#5626de", "#9d94ff", "#f7faff"],
  ["#005bcb", "#35afff", "#ddfaff"], ["#3958fd", "#64faff", "#f5fdff"],
];
function ice(c: Ctx, p: Piece, spin: number) {
  const [dark, mid, bright] = crystals[p.tint];
  const gleam = (.5 + .5 * sin(3 * spin + p.phase)) ** 5;
  const starPiece = p.n % 3 !== 1;
  const rad = starPiece ? .26 : .54, length = starPiece ? .77 : .63;
  const tilt = .56 + .44 * cos(1.55 * spin), shear = sin(spin);
  const points: [number, number][] = [
    [0, -length], [rad * .64 * tilt, -.16], [.54 * tilt, 0], [rad * .64 * tilt, .16],
    [0, length], [-rad * .64 * tilt, .16], [-.54 * tilt, 0], [-rad * .64 * tilt, -.16],
  ];
  if (starPiece) halo(c, 1.22 + .48 * gleam, mid);
  c.fillStyle = gradient(c, -.38, -.42, .28, .48, [bright, mid, dark, mid]);
  c.beginPath();
  for (const point of points) c.lineTo(point[0], point[1]);
  c.closePath(); c.fill();
  const top: [number, number] = [.115 * shear, -.09 * cos(spin)];
  for (let i = 0; i < 8; i++) {
    const sparkle = sin(spin * 1.6 + i * .783 + (i % 2) * 1.93);
    c.fillStyle = sparkle > .76 ? "#ffffff" : sparkle > .17 ? bright : sparkle > -.52 ? mid : dark;
    c.beginPath(); c.moveTo(top[0], top[1]);
    c.lineTo(points[i][0], points[i][1]);
    c.lineTo(points[(i + 1) % 8][0], points[(i + 1) % 8][1]);
    c.fill();
  }
  if (gleam > .1) {
    c.fillStyle = "#ffffff";
    c.beginPath(); c.arc(top[0], top[1], .125 * gleam, 0, tau); c.fill();
  }
}

// The notched edge and midrib follow separate Bézier arcs. A curled
// petal keeps a visible profile even as one side folds out of sight.
function petal(c: Ctx, p: Piece, spin: number) {
  const z = cos(spin), bend = .32 * sin(spin), width = .22 + .78 * abs(z);
  const light = p.tint & 1 ? "#fff5f5" : "#fff2fe";
  const deep = p.tint & 1 ? "#ff508e" : "#e341a7";
  const waist = .225 * width;
  c.beginPath(); c.moveTo(-.14 * bend, .65);
  c.bezierCurveTo(-.67 * width + bend, .33, -.65 * width + bend, -.63, -waist, -.57);
  c.quadraticCurveTo(-.06 * width, -.56, 0, -.38);
  c.quadraticCurveTo(.07 * width, -.59, waist, -.58);
  c.bezierCurveTo(.59 * width + bend, -.54, .67 * width + bend, .37, -.14 * bend, .65);
  c.closePath();
  c.fillStyle = gradient(c, bend * .55 - width * .49, -.37, bend * .55 + width * .51, .28,
    z > 0 ? [light, "#ffb4d6", "#ff84af", deep, "#ffc6d9"]
      : ["#ff8dae", deep, "#ff96c2", light, "#ffafd0"]);
  c.fill();
  c.save(); c.clip();
  c.beginPath(); c.moveTo(0, -.38);
  c.bezierCurveTo(.56 * bend, -.18, .8 * bend, .39, -.14 * bend, .65);
  c.lineTo(.95, .65); c.lineTo(.95, -.72); c.lineTo(0, -.72); c.closePath();
  c.fillStyle = gradient(c, 0, -.58, .18, .55, ["#fffbf6d0", "#ff91bc4d", "#d6277840"]);
  c.fill();
  c.beginPath(); c.moveTo(0, -.39);
  c.quadraticCurveTo(bend, .09, -.14 * bend, .65);
  c.strokeStyle = "#fff8fd56"; c.lineWidth = .023; c.stroke();
  c.restore();
}

const gold = ["#a14913", "#fbb13b", "#fff0a6", "#fffdf3", "#faad3b", "#9b4007", "#ffca59", "#fff6cc"];
function foil(c: Ctx, p: Piece, spin: number) {
  if (p.tint !== 0) {
    const bend = sin(spin) * .3;
    c.scale(.16 + .84 * abs(cos(spin)), 1);
    c.fillStyle = gradient(c, -.28, bend - .42, .23, .43 - bend, gold);
    c.beginPath(); c.moveTo(-.28, -.54);
    c.quadraticCurveTo(bend - .25, -.08, -.24, .54);
    c.lineTo(.31, .46);
    c.quadraticCurveTo(.32 + bend, .09, .23, -.6);
    c.closePath(); c.fill();
    return;
  }
  // The strip's apparent width equals the projection of its
  // twisting normal.
  const turns = 1.18 + .55 * p.a, height = 2.72 + p.a;
  const bands = 32;
  const right: [number, number][] = [];
  c.beginPath();
  for (let i = 0; i <= bands; i++) {
    const u = i / bands, a = turns * tau * u + spin;
    const x = .325 * cos(a) + .14 * sin(2.8 * u + spin), y = (u - .5) * height + .09 * sin(a);
    const r = .037 + .136 * abs(sin(a + .42));
    c.lineTo(x - r, y); right.push([x + r, y]);
  }
  for (let i = bands; i >= 0; i--) c.lineTo(right[i][0], right[i][1]);
  c.closePath();
  const g = c.createLinearGradient(0, -height * .5, 0, height * .5);
  for (let i = 0; i <= 28; i++) {
    const v = .5 + .5 * cos(turns * tau * i / 28 + spin + .45);
    g.addColorStop(i / 28, gold[Math.floor(v * 7.99)]);
  }
  c.fillStyle = g; c.fill();
}

const pieces = [ice, petal, foil];

export function celebration(c: Ctx, E: NovaEnv, mode: number, t: number, front: boolean) {
  if (!(t > .86 && t < 4.58 && E.unit > 0)) return;
  // Fireworks fade before the card settles (2.05–2.35s → 0).
  const fireworksFade = 1 - at(t, 2.05, 2.35);
  if (fireworksFade <= 0) return;
  const { cx, cy, w, h, unit: q } = E;
  const reach = min(5.85, .48 * w / q);
  const cardX = (E.cardW || q * 5) * .5, cardY = (E.cardH || q * 3) * .5;
  const fadeCenter = ease((t - 1.24) / .52);
  const opacity = c.globalAlpha;
  c.save();
  c.globalCompositeOperation = "source-over";
  for (const p of flights[+front]) {
    const age = t - .86 - p.delay;
    if (age <= 0 || age >= p.lifetime) continue;
    const pink = mode === 1;
    // Integrate a decaying launch velocity against terminal fall speed.
    const travel = 1 - exp(-age * 2.19), sink = p.sink * (pink ? .74 : 1);
    const flutter = p.frequency * age + p.phase, depth = 10 / (10 - p.depth * travel);
    const drift = (pink ? .43 : .235) * sin(flutter) + p.drift * age;
    const horizontal = p.initialX * (1 - travel)
      + reach * (p.throwX + .065 * max(0, 3.6 - reach)) * travel;
    const x = cx + q * depth * p.direction * (horizontal + drift * travel);
    const y = cy + q * depth * (-.24 + age * sink - (p.lift + sink) * travel / 2.19
      + (.1 + .095 * (pink ? 1 : 0)) * sin(flutter * 1.32) * travel);
    const r = p.size * q * depth * (mode === 2 ? .95 : 1);
    if (x < -r * 2 || x > w + 2 * r || y < -r * 2 || y > h + r * 2) continue;
    const distance = max(abs(x - cx) - cardX, abs(y - cy) - cardY);
    const cover = ease((distance - r * .75) / (.33 * q));
    let alpha = (front ? .94 : .77) * ease(age / .14) * ease((p.lifetime - age) / .64);
    alpha *= 1 - fadeCenter * (1 - cover);
    if (p.near) alpha *= .55;
    alpha *= fireworksFade;
    if (alpha < .012) continue;
    const spin = p.phase + p.speed * (age * .54 + .38 * travel);
    c.save(); c.globalAlpha = clamp01(opacity * alpha);
    c.translate(x, y);
    c.rotate(p.roll + p.direction * (travel * 1.58 + age * .93) + .42 * sin(flutter));
    if (p.near) c.filter = `blur(${min(7, r * .094 * (E.dpr || 1))}px)`;
    c.scale(r, r);
    pieces[mode](c, p, spin);
    c.restore();
  }
  c.restore();
}
