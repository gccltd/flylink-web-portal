// Gift Experience engine — faithful Nova source integration (P1,
// incorporating the #89 faithful-layers work).
//
// Yi's ruling (2026-12-14): the full Flink-StarGift-Nova source
// effect replaces the simplified port. Everything the source has
// is here: fullscreen multi-level bloom (mipmap highlight pyramid
// over an MSAA render target), the per-pixel painted sky layer,
// animated field/front-light 2D layers (stars, meteors, platform,
// trails, streaks, god rays, halo, flares), the original
// celebration particle system (crystal/petal/foil pieces, back +
// front depth layers), box/lid/ribbon geometry, satin shader,
// metal-edged double-sided card and the 0–3.8s timeline, plus
// drag-to-turn before opening and hover tilt after settle.
//
// Sanctioned jank fixes only (no visual simplification):
//  - Idle prewarm before the click: shaders compiled (scene +
//    bloom overlay), card texture uploaded + mipmapped, bloom
//    target allocated, ray textures built, and the sky painted
//    into an offscreen cache in time-sliced row chunks — so the
//    1.20s card reveal never compiles/uploads/paints mid-flight.
//  - DPR tiered by pixel budget with slow-frame adaptation.
//  - 2D layer allocation caches (color strings, haze gradients,
//    trail buffer) that do not change the visuals.
// Fireworks fade out 2.05–2.35s, before the card settles
// (2.34–2.88s), so they never cover the card face; the burst
// itself keeps the source particle count and shapes.
//
// Portal adaptations kept: per-theme packaging geometry
// (tech hologram rings / Flink robot ears+antenna+face /
// black-gold trim+pedestal), dynamic card face texture (real
// face value, brand line only, no baked amount, no theme name).
// Sound lives in gift-experience-sound.ts (default muted). Loaded
// via dynamic import only, so three.js
// never enters the first-screen bundle.

import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { PortalGiftcardThemeId } from "../../user-portal/giftcard/giftcard-theme";
import { publicAssetUrl } from "../../../shared/public-asset";
import {
  GIFT_EXPERIENCE_TIMELINE, resolveGiftExperienceBaseDpr,
} from "../gift-experience-config";
import {
  NOVA_SCHEMES, SkyPainter, at, cachedSky, cubic, fieldAnimation,
  frontLight, pulse, ramp, rayTexture, star, storeSky,
  type NovaEnv,
} from "./nova-sky";
import { celebration } from "./nova-celebration";

export type GiftExperienceLayers = {
  sky: HTMLCanvasElement;
  field: HTMLCanvasElement;
  lights: HTMLCanvasElement;
};

export type GiftExperienceFace = {
  /** Brand line, e.g. "Flink · 礼品卡". Never a theme name. */
  brand: string;
  /** Real face value headline, e.g. "500 Coins" / "50GB/月 · 30 天". */
  headline: string;
  detail: string | null;
  badge: string | null;
  /** Preview: draw the original Nova art untouched (no scrim/text cover). */
  artOnly?: boolean;
};

export type GiftExperienceStats = {
  frames: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  dpr: number;
  tier: number;
  /** Actual GL drawing-buffer size (CSS size × effective DPR). */
  renderWidth: number;
  renderHeight: number;
  /** Bloom pass active (Nova render-target composite). */
  bloom: boolean;
  /** Celebration fully faded by this phase second (< card settle). */
  celebrationFadeEnd: number;
};

export type GiftExperienceEngine = {
  /** Compile shaders + upload textures; call during idle time. */
  prewarm(): void;
  /** Redraw the dynamic card face (cheap; uploads on next frame). */
  setFace(face: GiftExperienceFace): void;
  /** Start the opening timeline. onOpened fires once at settle. */
  play(onOpened: () => void): void;
  /** Reset to idle and play again (重播). */
  replay(onOpened: () => void): void;
  /** Back to the idle box without playing. */
  reset(): void;
  /** Jump straight to the settled card. */
  skip(): void;
  resize(width: number, height: number): void;
  /** Release RAF/listeners/WebGL resources. Idempotent. */
  dispose(): void;
  stats(): GiftExperienceStats;
};

// Back-compat aliases for the pre-P1 names.
export type GiftcardUnboxLayers = GiftExperienceLayers;
export type GiftcardUnboxFace = GiftExperienceFace;
export type GiftcardUnboxStats = GiftExperienceStats;
export type GiftcardUnboxEngine = GiftExperienceEngine;

const THEME_INDEX: Record<PortalGiftcardThemeId, number> = {
  "tech-future": 0,
  "cute-flink": 1,
  "black-gold": 2,
};

// deep, body, tint, rib, edge, pop (same palettes as the Nova source)
const PALETTES: number[][] = [
  [0x030939, 0x2043d8, 0x305bed, 0x869dff, 0x5ce5ff, 0x813bff],
  [0x661148, 0xfb3e90, 0xd96eae, 0xff839e, 0xffdfdb, 0xff66b9],
  [0x020205, 0x332d2b, 0x834612, 0xf59a3e, 0xffce91, 0xd68134],
];

const CARD_FACE_ART = [
  publicAssetUrl("/assets/gift-experience/card-tech.webp"),
  publicAssetUrl("/assets/gift-experience/card-pink.webp"),
  publicAssetUrl("/assets/gift-experience/card-gold.webp"),
];
// Scrim over the baked headline zone of the Nova art, per theme.
const FACE_SCRIMS = ["rgba(3,16,52,", "rgba(255,241,247,", "rgba(8,7,5,"];
const FACE_PALETTES = [
  { from: "#04122e", mid: "#0a2a6b", to: "#123a8f", glowA: "rgba(56,225,255,0.5)", glowB: "rgba(124,58,237,0.55)", text: "#ffffff", accent: "#38e1ff" },
  { from: "#fff1f7", mid: "#e3efff", to: "#fdf4ff", glowA: "rgba(255,183,213,0.8)", glowB: "rgba(147,197,253,0.7)", text: "#27356b", accent: "#ec4899" },
  { from: "#050505", mid: "#171410", to: "#262017", glowA: "rgba(212,175,55,0.38)", glowB: "rgba(146,110,32,0.4)", text: "#f5e7c8", accent: "#d4af37" },
];


const OPENED_AT = GIFT_EXPERIENCE_TIMELINE.completeAt; // settle 2.68s, complete 3.4s
// Slow-frame steps below the base DPR; the extra floor tier lets
// weak GPUs shed the higher clarity budget without losing effects.
const DPR_TIERS = [1, 0.85, 0.7]; // quality floor: never degrade below 0.7× base DPR

function drawCardFace(canvas: HTMLCanvasElement, theme: number, face: GiftExperienceFace, art?: HTMLImageElement | null) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const w = canvas.width;
  const h = canvas.height;
  // Decor was authored against a 1024-wide face; scale its absolute
  // stroke/radius sizes so the 2048-wide texture looks identical.
  const s = w / 1024;
  const p = FACE_PALETTES[theme];
  if (art && art.complete && art.naturalWidth > 0) {
    // Original Nova illustrated face (cards.png frame) at full
    // bleed — the flat canvas decor below cannot match its quality.
    // A soft left scrim covers the baked headline/subtitle zone;
    // dynamic brand/badge/headline/detail render over it in the
    // original layout positions. Artwork, chips and badge art stay.
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.drawImage(art, 0, 0, w, h);
    if (face.artOnly) return; // original icons/copy stay uncovered
    const scrim = c.createLinearGradient(0, 0, w * 0.68, 0);
    scrim.addColorStop(0, `${FACE_SCRIMS[theme]}0.985)`);
    scrim.addColorStop(0.72, `${FACE_SCRIMS[theme]}0.96)`);
    scrim.addColorStop(1, `${FACE_SCRIMS[theme]}0)`);
    c.fillStyle = scrim;
    c.fillRect(0, h * 0.19, w * 0.68, h * 0.35);
    c.fillStyle = p.text;
    c.textBaseline = "alphabetic";
    const pad = w * 0.055;
    if (face.badge) {
      c.font = `700 ${Math.round(h * 0.05)}px system-ui, sans-serif`;
      const tw = c.measureText(face.badge).width;
      const bx = pad;
      const by = h * 0.225;
      c.strokeStyle = p.accent;
      c.lineWidth = 2.5 * s;
      c.beginPath();
      c.roundRect(bx, by, tw + h * 0.085, h * 0.1, h * 0.05);
      c.stroke();
      c.fillText(face.badge, bx + h * 0.042, by + h * 0.072);
    }
    let size = h * 0.165;
    c.font = `800 ${Math.round(size)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
    while (c.measureText(face.headline).width > w * 0.58 && size > h * 0.06) {
      size *= 0.92;
      c.font = `800 ${Math.round(size)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
    }
    c.shadowColor = theme === 1 ? "rgba(255,255,255,0.65)" : "rgba(0,0,0,0.45)";
    c.shadowBlur = 18 * s;
    c.fillText(face.headline, pad, h * 0.475);
    c.shadowBlur = 0;
    if (face.detail) {
      c.globalAlpha = 0.92;
      let dSize = h * 0.058;
      c.font = `500 ${Math.round(dSize)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
      while (c.measureText(face.detail).width > w * 0.56 && dSize > h * 0.038) {
        dSize *= 0.92;
        c.font = `500 ${Math.round(dSize)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
      }
      c.fillText(face.detail, pad, h * 0.565);
      c.globalAlpha = 1;
    }
    return;
  }
  const grad = c.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, p.from);
  grad.addColorStop(0.58, p.mid);
  grad.addColorStop(1, p.to);
  c.fillStyle = grad;
  c.fillRect(0, 0, w, h);
  const glow = (x: number, y: number, r: number, color: string) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  };
  glow(w * 0.88, 0, w * 0.62, p.glowA);
  glow(w * 0.06, h, w * 0.55, p.glowB);
  // Decorative orbit rings, drawn once into the texture.
  c.strokeStyle = p.accent;
  c.globalAlpha = 0.35;
  for (const [rx, ry, rr] of [[0.82, 0.62, 0.30], [0.82, 0.62, 0.42], [0.82, 0.62, 0.54]] as const) {
    c.beginPath();
    c.ellipse(w * rx, h * ry, w * rr, h * rr * 0.62, -0.35, 0, Math.PI * 2);
    c.lineWidth = 3 * s;
    c.stroke();
  }
  c.globalAlpha = 1;
  // Per-theme card-face presentation (decor only; business data below
  // is dynamic, theme names never appear).
  if (theme === 0) {
    // Tech: circuit traces with nodes, top-right.
    c.strokeStyle = p.accent;
    c.fillStyle = p.accent;
    c.lineWidth = 3 * s;
    c.globalAlpha = 0.75;
    const traces: [number, number, number, number][] = [
      [0.66, 0.16, 0.84, 0.16], [0.84, 0.16, 0.84, 0.30],
      [0.72, 0.26, 0.92, 0.26], [0.92, 0.26, 0.92, 0.40],
      [0.78, 0.36, 0.88, 0.36],
    ];
    for (const [x1, y1, x2, y2] of traces) {
      c.beginPath(); c.moveTo(w * x1, h * y1); c.lineTo(w * x2, h * y2); c.stroke();
      c.beginPath(); c.arc(w * x2, h * y2, 6 * s, 0, Math.PI * 2); c.fill();
    }
    c.globalAlpha = 0.5;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
      c.beginPath(); c.arc(w * (0.70 + i * 0.055), h * (0.72 + j * 0.09), 3.5 * s, 0, Math.PI * 2); c.fill();
    }
    c.globalAlpha = 1;
  } else if (theme === 1) {
    // Cute: Flink robot portrait (ears, antenna, face, blush).
    const cx = w * 0.815;
    const cy = h * 0.40;
    const rw = w * 0.115;
    const rh = h * 0.19;
    c.fillStyle = "#ffffff";
    c.strokeStyle = p.accent;
    c.lineWidth = 5 * s;
    for (const sgn of [-1, 1]) {
      c.beginPath();
      c.roundRect(cx + sgn * rw - rw * 0.30, cy - rh * 1.28, rw * 0.60, rh * 0.72, rw * 0.28);
      c.fill(); c.stroke();
      c.fillStyle = "#ffd3e8";
      c.beginPath();
      c.roundRect(cx + sgn * rw - rw * 0.16, cy - rh * 1.12, rw * 0.32, rh * 0.44, rw * 0.15);
      c.fill();
      c.fillStyle = "#ffffff";
    }
    c.strokeStyle = p.accent;
    c.lineWidth = 6 * s;
    c.beginPath(); c.moveTo(cx, cy - rh); c.lineTo(cx, cy - rh * 1.34); c.stroke();
    c.fillStyle = p.accent;
    c.beginPath(); c.arc(cx, cy - rh * 1.44, rh * 0.14, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#ffffff";
    c.strokeStyle = p.accent;
    c.lineWidth = 5 * s;
    c.beginPath(); c.roundRect(cx - rw, cy - rh, rw * 2, rh * 2, rh * 0.55); c.fill(); c.stroke();
    c.fillStyle = "#27356b";
    for (const sgn of [-1, 1]) {
      c.beginPath(); c.ellipse(cx + sgn * rw * 0.42, cy - rh * 0.18, rw * 0.13, rh * 0.20, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#ffffff";
      c.beginPath(); c.arc(cx + sgn * rw * 0.42 + rw * 0.04, cy - rh * 0.26, rw * 0.045, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#27356b";
    }
    c.strokeStyle = "#27356b";
    c.lineWidth = 5 * s;
    c.beginPath(); c.arc(cx, cy + rh * 0.28, rw * 0.30, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
    c.fillStyle = "rgba(244,114,182,0.65)";
    for (const sgn of [-1, 1]) {
      c.beginPath(); c.ellipse(cx + sgn * rw * 0.68, cy + rh * 0.30, rw * 0.20, rh * 0.13, 0, 0, Math.PI * 2); c.fill();
    }
  } else {
    // Black-gold: double gold frame + corner diamonds.
    c.strokeStyle = p.accent;
    c.globalAlpha = 0.9;
    c.lineWidth = 4 * s;
    c.beginPath(); c.roundRect(22 * s, 22 * s, w - 44 * s, h - 44 * s, 34 * s); c.stroke();
    c.globalAlpha = 0.55;
    c.lineWidth = 2 * s;
    c.beginPath(); c.roundRect(38 * s, 38 * s, w - 76 * s, h - 76 * s, 26 * s); c.stroke();
    c.globalAlpha = 1;
    c.fillStyle = p.accent;
    for (const [dx, dy] of [[22 * s, 22 * s], [w - 22 * s, 22 * s], [22 * s, h - 22 * s], [w - 22 * s, h - 22 * s]] as const) {
      c.save(); c.translate(dx, dy); c.rotate(Math.PI / 4);
      c.fillRect(-9 * s, -9 * s, 18 * s, 18 * s); c.restore();
    }
  }
  c.fillStyle = p.text;
  c.textBaseline = "alphabetic";
  const pad = w * 0.07;
  c.font = `800 ${Math.round(h * 0.075)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
  c.fillText(face.brand, pad, h * 0.20);
  if (face.badge) {
    c.font = `700 ${Math.round(h * 0.052)}px system-ui, sans-serif`;
    const tw = c.measureText(face.badge).width;
    const bx = pad;
    const by = h * 0.26;
    c.strokeStyle = p.accent;
    c.lineWidth = 2.5 * s;
    c.beginPath();
    c.roundRect(bx, by, tw + h * 0.09, h * 0.105, h * 0.052);
    c.stroke();
    c.fillText(face.badge, bx + h * 0.045, by + h * 0.075);
  }
  // Headline shrinks to fit one line; real face value, never baked art.
  let size = h * 0.17;
  c.font = `800 ${Math.round(size)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
  while (c.measureText(face.headline).width > w * 0.86 && size > h * 0.06) {
    size *= 0.92;
    c.font = `800 ${Math.round(size)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
  }
  c.fillText(face.headline, pad, h * 0.62);
  if (face.detail) {
    c.globalAlpha = 0.88;
    let dSize = h * 0.062;
    c.font = `500 ${Math.round(dSize)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
    while (c.measureText(face.detail).width > w * 0.86 && dSize > h * 0.04) {
      dSize *= 0.92;
      c.font = `500 ${Math.round(dSize)}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
    }
    c.fillText(face.detail, pad, h * 0.76);
    c.globalAlpha = 1;
  }
}

const VERT = `
varying vec3 p,n,v,w,localN;
varying vec2 tc;
uniform int model;
uniform float charge,t,fly;
void main(){
  p=position;localN=normal;
  if(model==3){
    float a=pow(uv.y,3.)*smoothstep(.0,.2,position.z-.84);
    p.y+=a*(.75*fly*sin(fly*3.8)+charge*.055*sin(t*22.));
    p.z+=a*(fly*.49+charge*.06);
    p.x+=a*fly*.33;
  }
  n=normalize(normalMatrix*normal);
  vec4 mv=modelViewMatrix*vec4(p,1.);
  v=-mv.xyz;
  w=(modelMatrix*vec4(p,1.)).xyz;
  tc=uv;
  gl_Position=projectionMatrix*mv;
}`;

// Satin/foil shader from the Nova source (display-RGB softbox strips).
const FRAG = `
varying vec3 p,n,v,w,localN;
varying vec2 tc;
uniform vec3 deep,body,tint,rib,edge,pop;
uniform float t,charge,blast,theme,finish,fly,dissolve;
uniform vec3 size;
uniform int model;
float sat(float a){return clamp(a,0.,1.);}
float sq(float a){return a*a;}
float hash(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float light(float v,float width){return exp(-sq(v/width));}
float noise(vec2 p){
 vec2 k=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(k),hash(k+vec2(1,0)),f.x),mix(hash(k+vec2(0,1)),hash(k+1.),f.x),f.y);
}
float rbox(vec2 s,vec2 d,float r){vec2 q=abs(s)-d+r;return min(max(q.x,q.y),0.)+length(max(q,0.))-r;}
void main(){
 vec3 N=normalize(n), V=normalize(v),M=abs(normalize(localN));
 if(!gl_FrontFacing)N=-N;
 vec3 R=reflect(-V,N);
 float F=pow(1.-sat(dot(N,V)),2.);
 float side=sat(abs(N.x)*1.25-.2);
 float key=dot(N,normalize(vec3(-.4,.72,.48)));
 float shift=.09*sin(t*1.31);
 float fine=hash(floor(gl_FragCoord.xy))-.5;
 float gold=step(1.8,theme);
 float ray=R.x+.34*R.y+.13*w.x+.11*w.y+shift;
 float sheen=light(ray+.72,.068)+.6*light(ray-.18,.22)+.9*light(ray-.84,.16)+light(R.y-.81,.12);
 float lightLine=light(ray+.76,.016)+light(ray-.74,.03)+light(R.y-.74,.034);
 vec3 c=vec3(0.);
 if(model==0||model==1){
   bool cover=model==1;
   if(!cover&&p.y>size.y-.004&&rbox(p.xz,vec2(1.291,1.017),.072)<0.) discard;
   vec3 d=size-abs(p);
   float border=max(min(d.x,d.y),min(max(d.x,d.y),d.z));
   float hot=1.-smoothstep(.0,.065,border);
   vec2 coord=vec2(M.x>.68?p.z:p.x,M.y>.68?p.z:p.y);
   float X=p.x+p.z*.55, Y=p.y;
   float band=X-.52*Y+.6*R.x-shift;
   float bottom=sat(.5-Y/(size.y*2.));
   float layer=pow(noise(coord*2.36+R.xy*.12)*.54+noise(coord*6.12+R.xy*.21)*.29+noise(coord*14.1)*.17,2.);
   float caustic=abs(sin(4.*coord.x+2.*coord.y+R.x*.68+layer*3.)+.55*cos(coord.y*7.+R.y));
   float curl=light(caustic,.05)+light(caustic,.3)*.22;
   float striation=light(band+.76,.13)*.16+light(band+.91,.034)*.11+light(band+1.23,.25)*.27+light(band-.81,.19)*.24;
   float core=light(coord.x,.68)*light(coord.y,.62);
   float ink=.12+.3*layer+.14*key+.075*sin(X*4.-Y)+.13*bottom;
   c=mix(deep,body,sat(ink+.34*core+.11*side));
   c+=tint*(striation+.105*sheen+.29*side*layer)*(1.-gold*.81);
   c+=mix(pop,edge,sat(.34+X*.45))*(.52*pow(bottom,5.)+.23*pow(1.-bottom,7.)+.18*light(border,.18)+.2*curl*layer)*(1.-gold*.83);
   c+=mix(vec3(1.),edge,.53)*(.055*sheen+.07*lightLine+.14*F+.62*hot*sheen+.42*hot*F);
   c+=mix(pop,edge,sat(.68+.4*sin(X*5.+Y*4.)))*(.32*hot+.43*light(border-.053,.008)+.17*light(border-.11,.005)+.43*light(border-.018,.01));
   vec2 dots=(coord+.036*R.xy)*35.;
   float seed=hash(floor(dots));
   float glitter=step(.893,seed)*light(length(fract(dots)-.5),.10+.09*seed)*(.59+.39*sin(2.*seed*t+seed*759.));
   c+=mix(edge,vec3(1.),.51)*glitter*(1.-gold*.76);
   if(!cover){
    c*=1.-.8*exp(-(size.y-Y)*7.2)*(1.-blast);
    c*=1.-.58*light(abs(coord.x)-1.037,.217);
    if(p.z>1.08) c+=edge*(.091+.12*charge)*light(p.x,.5)*light(p.y,.45);
   }else if(localN.y>.4){
    c*=.92-.79*light(p.z,.49)*light(p.x,1.11);
   }
   c+=edge*(.82*charge+1.3*blast)*exp(-abs(cover?Y+size.y:Y-size.y)*6.5);
   c+=fine*.022;
 }else if(model==2||model==3||model==4){
   bool loop=model==3;
   float u=loop?tc.x:p.x/size.x*.5+.5;
   float rim=abs(u-.5);
   float k=dot(R,vec3(.61,.69,.24))+.058*sin(w.x*3.-w.y*2.+t*.7);
   float l=.11+.16*sat(N.z+.32*N.y)+.105*sin(6.283*u+.3);
   l+=.66*light(k+.56,.176)+.54*light(k-.07,.268)+.47*light(k-.8,.14)+.17*sheen;
   l+=.19*light(k+.32,.04)+.14*light(k-.72,.025)+.13*lightLine;
   if(!loop)l=.16+.29*l+.18*sin(p.y*5.+w.x*3.1+R.z*2.1+shift)+.32*light(u-.22,.15)+.25*light(u-.92,.1)+.11*sheen;
   if(loop)l=l*.89-.02;
   l+=.22*smoothstep(.4,.485,rim)-.099*light(rim-.421,.01);
   if(loop)l-=.09*smoothstep(.15,.4,1.-N.z);
   l=clamp(l,0.,1.18);
   vec3 velvet=mix(mix(deep,body,.43),rib,.21)*.69;
   c=mix(velvet,rib,smoothstep(.02,.6,l));
   c=mix(c,mix(edge,vec3(1.),.48),smoothstep(.51,.87,l));
   c=mix(c,vec3(1.,.996,1.),smoothstep(.84,1.18,l));
   c+=mix(rib,vec3(1.),.38)*(.34*light(rim-.467,.018)+.13*light(rim-.382,.008)+.29*F);
   c+=fine*.035+.012*sin(u*265.);
   if(model==2)c*=1.-.67*exp(-(size.y-p.y)*8.)*(1.-blast);
   if(model==4&&N.y>.42)c*=1.-.51*light(w.z,.53)*light(w.x,.92);
 }else if(model==5){
   float foil=.55+.2*sin(w.y*8.+w.x*5.+t)+.49*sheen;
   c=mix(edge,vec3(1.),sat(foil))*(.64+.38*abs(N.z))+.13*charge;
 }else if(model==6){
   c=mix(pop,edge,sat(.5+.29*sin(w.x*4.+w.z*2.+t)+.42*sin(w.x*6.-w.z*3.)));
   c*=.74+.55*sheen+.5*lightLine+blast;
 }else if(model==7){
   vec2 a=p.xz;
   float haze=light(a.x,1.05)*light(a.y,.72);
   c=mix(deep,edge,haze*blast)+blast*haze*.98;
 }else if(model==8){
   if(p.y>size.y-.001)discard;
   c=mix(deep,edge,(.17+.55*blast)*sat(.63-p.y));
   c+=edge*light(p.y-.68,.035)*.77;
 }else if(model==9){
   c=mix(deep,edge,.28+.56*light(abs(p.x)-1.17,.09)+.55*light(abs(p.z)-.92,.04))+.17*sheen;
 }
 if(dissolve>0.){
   vec2 cell=floor(w.xy*33.);
   float sweep=w.y+1.46-2.47*dissolve+.21*noise(cell*.14)+.11*hash(cell);
   if(sweep<0.)discard;
   c+=mix(edge,vec3(1.),.48)*(1.-smoothstep(.0,.21,sweep));
 }
 gl_FragColor=vec4(c,1.);
}`;

// Card front samples the dynamic face texture; back/edge are shaded.
const CARD_FRAG = `
varying vec3 p,n,v,w,localN;
uniform sampler2D face;
uniform vec3 deep,body,pop,edge,rib;
uniform float t,finish;
float spark(float x,float d){return exp(-(x*x)/(d*d));}
float rad(vec2 p,vec2 size, float r){vec2 q=abs(p)-size+r;return min(0.,max(q.x,q.y))+length(max(q,0.))-r;}
void main(){
 vec3 N=normalize(n),R=reflect(-normalize(v),N);
 vec2 uv=p.xy/vec2(5.,2.96)+.5;
 vec2 xy=p.xy;
 float r=-rad(xy,vec2(2.5,1.48),.213);
 float fresnel=pow(1.-max(dot(N,normalize(v)),0.),2.);
 float ray=R.x+.4*R.y+.26*p.x+.12*p.y+.11*sin(t);
 float edgeLit=.14+.43*spark(ray,.44)+.6*spark(ray-.79,.15)+.21*sin(p.x*4.+t*2.+p.y*5.)+.8*fresnel;
 vec3 metal=mix(rib*.45,edge,clamp(edgeLit+.2,.0,1.))+.63*edgeLit;
 vec3 c;
 float scan=uv.x-uv.y*.31+.15-(finish*1.88-.45);
 if(r<.036||abs(localN.z)<.8) c=metal;
 else if(localN.z>.0){
  vec2 sampleUV=(uv-.5)*vec2(1.015,1.026)+.5;
  c=texture2D(face,sampleUV).rgb;
  vec3 iridescent=mix(edge,rib,.5+.5*sin(scan*25.));
  c+=iridescent*(.31*spark(scan,.12)+.16*spark(scan-.15,.026)+.22*spark(scan+.07,.024))*(1.-c*.58);
  c+=.21*fresnel+.071*spark(ray-.53,.16);
  c+=metal*(.32*spark(r-.044,.012)+.16*spark(r,.14));
 }else{
  float rho=length(xy),angle=atan(p.y,p.x);
  float R1=rho-.078*cos(angle*12.+rho*4.3);
  float stripe=.5+.5*cos(87.*R1);
  float pattern=smoothstep(.27,.98,stripe)*(.59+.41*sin(22.*rho+angle*8.));
  vec3 ink=mix(edge,pop,.5+.5*sin(2.*p.x+2.3*p.y+.11*t));
  c=mix(deep,body,.18+.27*max(.0,sin(ray*4.)));
  c+=ink*((.064+.28*pattern)*smoothstep(.82,1.36,rho)+.31*spark(rho-.911,.013)+.23*spark(rho-.944,.008));
  c+=metal*(.68*spark(r-.13,.013)+.41*spark(r-.172,.006)+.51*spark(rho-.985,.016));
  c+=.19*ink*(1.-smoothstep(.0,1.19,rho))+.125*spark(ray-.29,.26);
 }
 gl_FragColor=vec4(c,1.);
}`;

export function createGiftExperienceEngine(
  canvas: HTMLCanvasElement,
  themeId: PortalGiftcardThemeId,
  face: GiftExperienceFace,
  layers: GiftExperienceLayers,
  hooks: { onSkyReady?: () => void; onRequestOpen?: () => void } = {},
): GiftExperienceEngine | null {
  const theme = THEME_INDEX[themeId];
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    depth: true,
    stencil: false,
    powerPreference: "high-performance",
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  });
  if (!gl) return null;
  const renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36, 1, 0.1, 90);
  camera.position.z = 13;
  const group = (parent: T.Object3D, x = 0, y = 0, z = 0) => {
    const g = new T.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const root = group(scene);
  const base = group(root);
  const lid = group(root);
  const bow = group(lid, 0, 0.241, 0);

  const uniforms: Record<string, T.IUniform> = {};
  for (const k of ["deep", "body", "tint", "rib", "edge", "pop"]) {
    uniforms[k] = { value: new T.Vector3() };
  }
  for (const k of ["t", "theme", "charge", "blast", "finish", "fly", "dissolve"]) {
    uniforms[k] = { value: 0 };
  }
  uniforms.theme.value = theme;
  PALETTES[theme].forEach((num, i) => {
    (uniforms[["deep", "body", "tint", "rib", "edge", "pop"][i]].value as T.Vector3)
      .set(num >> 16, (num >> 8) & 255, num & 255)
      .multiplyScalar(1 / 255);
  });

  function add(parent: T.Object3D, geo: T.BufferGeometry, type: number,
    x: number, y: number, z: number, sizes?: T.Vector3) {
    const mat = new T.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: type === 3 ? T.DoubleSide : type === 8 ? T.BackSide : T.FrontSide,
      uniforms: { ...uniforms, model: { value: type }, size: { value: sizes ?? new T.Vector3(1, 1, 1) } },
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  function box(parent: T.Object3D, x: number, y: number, z: number,
    width: number, height: number, depth: number, radius: number, type: number) {
    return add(parent, new RoundedBoxGeometry(width, height, depth, 3, radius),
      type, x, y, z, new T.Vector3(width / 2, height / 2, depth / 2));
  }

  const mid = -0.5;
  box(base, 0, mid, 0, 2.74, 1.69, 2.2, 0.075, 0);
  box(base, 0, mid, 0, 2.582, 1.683, 2.034, 0.062, 8);
  box(base, 0, -0.134, 0, 2.628, 0.044, 2.155, 0.021, 7);
  box(base, 0, -1.307, 0, 2.724, 0.015, 2.185, 0.007, 6);
  box(lid, 0, 0, 0, 2.93, 0.47, 2.37, 0.066, 1);
  box(lid, 0, -0.237, 0, 2.52, 0.046, 1.955, 0.022, 9);
  box(lid, 0, -0.206, 0, 2.905, 0.021, 2.356, 0.01, 6);
  for (const s of [-1, 1]) {
    for (const z of [-1, 1]) box(base, s * 1.025, mid, z * 1.1, 0.32, 1.693, 0.042, 0.02, 2);
    box(lid, s * 1.025, 0, 0, 0.33, 0.496, 2.4, 0.031, 4);
    box(base, s * 1.375, mid, 0, 0.32, 1.696, 0.038, 0.018, 2).rotation.y = Math.PI / 2;
    box(lid, s * 1.47, 0, 0, 0.336, 0.49, 0.037, 0.018, 4).rotation.y = Math.PI / 2;
    const sash = box(lid, s * 0.49, 0.228, 0, 0.31, 0.032, 1.33, 0.015, 4);
    sash.rotation.y = -s * 0.89;
    const rev = sash.clone();
    rev.rotation.y = s * 0.89;
    lid.add(rev);
  }
  function emblem(parent: T.Object3D, x: number, y: number, z: number, spin: number, scale: number) {
    const logo = group(parent, x, y, z);
    logo.rotation.y = spin;
    logo.scale.set(scale, -scale, scale);
    const shapes: T.Shape[] = [];
    let f = new T.Shape();
    f.moveTo(0, 4); f.lineTo(53, 4); f.quadraticCurveTo(49, 17, 39, 17);
    f.lineTo(13, 17); f.quadraticCurveTo(4, 17, 0, 4); shapes.push(f);
    f = new T.Shape();
    f.moveTo(7, 47); f.lineTo(13, 26); f.quadraticCurveTo(15, 21, 21, 21);
    f.lineTo(42, 21); f.quadraticCurveTo(39, 33, 31, 33); f.lineTo(23, 33);
    f.lineTo(21, 39); f.quadraticCurveTo(19, 47, 10, 47); shapes.push(f);
    const geo = new T.ExtrudeGeometry(shapes, {
      depth: 1.15, bevelThickness: 0.56, bevelSize: 0.6, bevelSegments: 4, curveSegments: 16,
    });
    add(logo, geo, 5, -26.5, -24, 0);
    const aura = add(logo, geo, 6, -27.9, -25.5, -0.5);
    aura.scale.set(1.065, 1.075, 0.8);
  }
  // Cute packaging shows the robot face on the front instead.
  if (theme !== 1) emblem(base, 0.024, -0.485, 1.125, 0, 0.017);

  function silk(points: number[][], width: number, twists: number[], mode: number, mirror: number) {
    const curve = new T.CatmullRomCurve3(
      points.map(([x, y, z]) => new T.Vector3(x * mirror, y, z)), false, "centripetal");
    const pos: number[] = [];
    const uv: number[] = [];
    const ids: number[] = [];
    const M = 100;
    const J = 14;
    for (let i = 0; i <= M; i++) {
      const k = i / M;
      const midPt = curve.getPoint(k);
      const tan = curve.getTangent(k).normalize();
      const pitch = k * (twists.length - 1);
      const idx = Math.min(twists.length - 2, Math.floor(pitch));
      const angle = T.MathUtils.lerp(twists[idx], twists[idx + 1], pitch - idx);
      const span = mode === 0 ? new T.Vector3(0, 0, 1) : new T.Vector3(0.8 * mirror, 0, -0.58);
      span.addScaledVector(tan, -span.dot(tan)).normalize().applyAxisAngle(tan, angle * mirror);
      const norm = tan.clone().cross(span).normalize().multiplyScalar(mirror);
      for (let j = 0; j <= J; j++) {
        const u = j / J;
        const a = u * 2 - 1;
        const wide = width * (mode === 0 ? 0.67 + 0.47 * Math.sin(k * Math.PI)
          : 0.6 + 0.48 * Math.sqrt(k));
        const pt = midPt.clone()
          .addScaledVector(span, wide * a * 0.5)
          .addScaledVector(norm, (1 - a * a) * 0.028 + Math.cos(2 * a * Math.PI) * 0.002);
        if (mode === 1) pt.addScaledVector(tan, -0.125 * (1 - Math.abs(a)) * k ** 8);
        pos.push(pt.x, pt.y, pt.z);
        uv.push(u, k);
        const hIdx = i * (J + 1) + j;
        if (i < M && j < J) ids.push(hIdx, hIdx + 1, hIdx + J + 1, hIdx + 1, hIdx + J + 2, hIdx + J + 1);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(ids);
    geo.computeVertexNormals();
    add(bow, geo, 3, 0, 0, 0);
  }
  for (const s of [-1, 1]) {
    const rise = s === 1 ? 0.076 : 0.014;
    silk([[0.045, 0.13, 0], [0.25, 0.44, 0], [0.59, 0.744 + rise, -0.08], [0.853, 0.806 + rise, -0.097],
      [1.085, 0.682 + rise, -0.08], [1.117, 0.47, 0.015], [0.924, 0.261, 0.10], [0.626, 0.139, 0.128],
      [0.303, 0.10, 0.09], [0.05, 0.14, 0.04]], 0.515,
    s === 1 ? [0.12, -0.38, -0.68, -0.6, -0.47, -0.26, 0.02, 0.16, 0.32, 0.23]
      : [-0.09, 0.32, 0.36, 0.14, -0.19, -0.41, -0.32, -0.19, -0.12, 0.23], 0, s);
    silk([[0.075, 0.142, 0.07], [0.29, 0.128, 0.34], [0.452, 0.094, 0.64], [0.66, 0.115, 0.89],
      [0.737, 0.068, 1.14], [0.767, -0.084, 1.259], [0.78, -0.276, 1.313], [0.824, -0.43 + (s > 0 ? 0.085 : 0), 1.365]],
    0.36, [0.08, 0.15, 0.07, -0.1, -0.15, -0.12, 0.025, 0.22], 1, s);
  }
  box(bow, 0, 0.165, 0.086, 0.46, 0.364, 0.484, 0.157, 4).rotation.set(0.08, -0.1, 0.08);

  // --- Per-theme packaging (geometry, not just palette) ---
  // Same shader programs as the box, so idle prewarm still compiles
  // everything before the click; extras dissolve with the box.
  let hologramRings: T.Group | null = null;
  const robotEars: T.Group[] = [];
  let antennaBall: T.Mesh | null = null;
  let pedestalRing: T.Mesh | null = null;
  if (theme === 0) {
    // Tech hologram: orbiting rings + floating shards around the box.
    hologramRings = group(root, 0, -0.18, 0);
    const ring1 = add(hologramRings, new T.TorusGeometry(2.08, 0.02, 10, 96), 6, 0, 0, 0);
    ring1.rotation.x = Math.PI / 2 - 0.42;
    const ring2 = add(hologramRings, new T.TorusGeometry(2.34, 0.013, 10, 96), 5, 0, 0.12, 0);
    ring2.rotation.x = Math.PI / 2 + 0.30;
    ring2.rotation.y = 0.5;
    const ring3 = add(hologramRings, new T.TorusGeometry(1.86, 0.011, 10, 96), 6, 0, -0.55, 0);
    ring3.rotation.x = Math.PI / 2 - 0.10;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const shard = add(hologramRings,
        new T.OctahedronGeometry(0.085 + (i % 3) * 0.035), i % 2 ? 5 : 6,
        Math.cos(a) * 2.2, Math.sin(a * 2.3) * 0.85 - 0.1, Math.sin(a) * 1.15);
      shard.rotation.set(a, a * 1.7, 0.4);
    }
  } else if (theme === 1) {
    // Cute robot packaging: ears + antenna ride the lid; the glowing
    // robot face sits on the box front. Flink robot identity kept.
    for (const sgn of [-1, 1]) {
      const ear = group(lid, sgn * 1.24, 0.66, -0.1);
      ear.rotation.z = -sgn * 0.16;
      box(ear, 0, 0, 0, 0.54, 0.68, 0.20, 0.20, 2);
      box(ear, 0, -0.02, 0.115, 0.32, 0.44, 0.05, 0.14, 4);
      robotEars.push(ear);
    }
    const antenna = add(lid, new T.CylinderGeometry(0.035, 0.045, 0.62, 10), 5, 0.62, 0.66, -0.55);
    antenna.rotation.x = 0.22;
    antennaBall = add(lid, new T.SphereGeometry(0.16, 20, 16), 6, 0.62, 1.04, -0.62);
    for (const sgn of [-1, 1]) {
      const eye = add(base, new T.SphereGeometry(0.115, 18, 14), 6, sgn * 0.44, -0.38, 1.10);
      eye.scale.set(1, 1.35, 0.45);
      const blush = add(base, new T.CircleGeometry(0.105, 20), 2, sgn * 0.74, -0.66, 1.115);
      blush.scale.set(1.35, 0.8, 1);
    }
    const smile = add(base, new T.TorusGeometry(0.21, 0.038, 10, 32, Math.PI), 6, 0, -0.60, 1.11);
    smile.rotation.z = Math.PI;
  } else {
    // Black-gold box: gold-foil trim bands, corner protectors, pedestal.
    box(base, 0, -1.40, 0, 3.08, 0.09, 2.52, 0.04, 4);
    pedestalRing = add(root, new T.TorusGeometry(1.92, 0.02, 10, 96), 4, 0, -1.48, 0);
    pedestalRing.rotation.x = Math.PI / 2;
    for (const y of [-0.22, -1.24]) {
      box(base, 0, y, 1.115, 2.78, 0.075, 0.045, 0.02, 4);
      box(base, 0, y, -1.115, 2.78, 0.075, 0.045, 0.02, 4);
      box(base, 1.385, y, 0, 0.045, 0.075, 2.24, 0.02, 4);
      box(base, -1.385, y, 0, 0.045, 0.075, 2.24, 0.02, 4);
    }
    box(lid, 0, -0.20, 1.20, 2.97, 0.07, 0.045, 0.02, 4);
    box(lid, 0, -0.20, -1.20, 2.97, 0.07, 0.045, 0.02, 4);
    box(lid, 1.48, -0.20, 0, 0.045, 0.07, 2.41, 0.02, 4);
    box(lid, -1.48, -0.20, 0, 0.045, 0.07, 2.41, 0.02, 4);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      box(base, sx * 1.34, -1.28, sz * 1.07, 0.20, 0.34, 0.20, 0.05, 4);
      box(base, sx * 1.34, -0.30, sz * 1.07, 0.20, 0.26, 0.20, 0.05, 4);
    }
  }

  // Card with dynamic face texture (2048×1216, drawn once per face;
  // 2× the old 1024×640 so the settled card stays crisp fullscreen).
  const token = group(scene);
  token.visible = false;
  const shell = new T.Shape();
  const ax = 2.477;
  const ay = 1.457;
  const r = 0.186;
  shell.moveTo(-ax + r, -ay); shell.lineTo(ax - r, -ay);
  shell.quadraticCurveTo(ax, -ay, ax, -ay + r);
  shell.lineTo(ax, ay - r); shell.quadraticCurveTo(ax, ay, ax - r, ay);
  shell.lineTo(-ax + r, ay); shell.quadraticCurveTo(-ax, ay, -ax, ay - r);
  shell.lineTo(-ax, -ay + r); shell.quadraticCurveTo(-ax, -ay, -ax + r, -ay);
  const cardGeometry = new T.ExtrudeGeometry(shell, {
    depth: 0.039, bevelEnabled: true, bevelSize: 0.023, bevelThickness: 0.019,
    bevelSegments: 4, curveSegments: 14,
  });
  cardGeometry.translate(0, 0, -0.0195);
  const faceCanvas = document.createElement("canvas");
  faceCanvas.width = 2048;
  faceCanvas.height = 1216; // matches Nova art 728x432 ratio
  let faceArt: HTMLImageElement | null = null;
  let currentFace = face;
  drawCardFace(faceCanvas, theme, face);
  const faceTexture = new T.CanvasTexture(faceCanvas);
  const artImg = new Image();
  artImg.decoding = "async";
  artImg.onload = () => {
    faceArt = artImg;
    drawCardFace(faceCanvas, theme, currentFace, faceArt);
    faceTexture.needsUpdate = true;
  };
  artImg.src = CARD_FACE_ART[theme];
  faceTexture.colorSpace = T.SRGBColorSpace;
  faceTexture.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  faceTexture.minFilter = T.LinearMipmapLinearFilter;
  faceTexture.generateMipmaps = true;
  const cardMaterial = new T.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: CARD_FRAG,
    uniforms: { ...uniforms, model: { value: 10 }, face: { value: faceTexture } },
  });
  token.add(new T.Mesh(cardGeometry, cardMaterial));
  emblem(token, -0.012, 0.04, -0.048, Math.PI, 0.024);
  token.traverse((m) => {
    if (m instanceof T.Mesh && m.material !== cardMaterial) {
      (m.material as T.ShaderMaterial).uniforms.dissolve = { value: 0 };
    }
  });

  // --- Fullscreen bloom (Nova gift.js, verbatim): the scene renders
  // into an MSAA target with a mipmap chain; the overlay shader adds
  // a three-level highlight pyramid back over it.
  const overlay = new T.Scene();
  const flatCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  const bloomTarget = new T.WebGLRenderTarget(8, 8, {
    minFilter: T.LinearMipmapLinearFilter, generateMipmaps: true, samples: 4,
  });
  const bloom = {
    image: { value: bloomTarget.texture },
    factor: { value: 1 },
    radius: { value: 1 },
  };
  overlay.add(new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    uniforms: bloom, depthTest: false, depthWrite: false,
    vertexShader: "varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `
   varying vec2 u;uniform sampler2D image;uniform float radius,factor;
   vec3 highlight(float lod){
    vec4 s=textureLod(image,u,lod);
    vec3 rgb=s.rgb/max(.06,s.a);
    float k=smoothstep(.38,.94,dot(rgb,vec3(.29,.6,.11)));
    return k*s.rgb;
   }
   void main(){
    vec4 f=textureLod(image,u,0.);
    vec3 glow=highlight(1.86+radius)*.17+highlight(3.26+radius)*.25+highlight(4.6+radius)*.3;
    glow*=factor;
    gl_FragColor=vec4(f.rgb+glow*(1.-f.rgb),max(f.a,max(glow.r,max(glow.b,glow.g))));
   }`,
  })));
  const sparkLocations: [number, number, number][] = [
    [-1.398, -.16, 1.15], [1.428, .177, 1.15], [-1.035, .232, 1.2],
    [.95, .958, -.1], [-.17, .44, .26], [1.465, -.16, -.9],
  ];

  // 2D layers (sky behind, field behind the box, lights in front).
  const skyCtx = layers.sky.getContext("2d");
  const fieldCtx = layers.field.getContext("2d");
  const fxCtx = layers.lights.getContext("2d");
  const scheme = NOVA_SCHEMES[theme];

  // --- runtime state ---
  let width = 640;
  let height = 400;
  let baseDpr = 1;
  let tier = 0;
  try {
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererName = debug
      ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) ?? "")
      : "";
    // Software GL (headless/CI): start at the lowest DPR tier so the
    // faithful layers stay interactive; visuals unchanged.
    if (/swiftshader|llvmpipe|software/i.test(rendererName)) {
      tier = DPR_TIERS.length - 1;
    }
  } catch { /* keep tier 0 */ }
  let disposed = false;
  let raf = 0;
  let lastTick = 0;
  let state: "idle" | "opening" | "opened" = "idle";
  let beganAt = 0;
  let openedCallback: (() => void) | null = null;
  let openedFired = false;
  let slowFrames = 0;
  let fastFrames = 0;
  const frameTimes: number[] = [];
  // Drag-to-turn (idle) and hover tilt (opened), Nova main.js.
  let wantX = 0, wantY = 0, turn = 0, pitch = 0;
  let yaw = 0, tilt = 0, hoverX = 0, hoverY = 0;
  let drag: { x: number; y: number; id: number; moved: boolean } | null = null;
  // Sky precompute state.
  let env: NovaEnv | null = null;
  let skyPainter: SkyPainter | null = null;
  let skyReady = false;
  let skyTimer = 0;

  function computeEnv(): NovaEnv {
    const w = width, h = height;
    const wide = h <= 570 && w / h >= 1.3;
    const dpr = baseDpr * DPR_TIERS[tier];
    const unit = wide
      ? Math.min(w * 0.114, h * 0.176)
      : Math.min(w * 0.198, h * 0.127, 186);
    const cardW = Math.min(w * (wide ? 0.441 : 0.865), unit * 5.22);
    return {
      w, h, dpr, wide, unit,
      cx: w / 2, cy: wide ? h * 0.514 : h * 0.47,
      cardW, cardH: cardW * 432 / 728,
    };
  }

  function fitLayer(c: CanvasRenderingContext2D | null, el: HTMLCanvasElement, dpr: number) {
    el.width = Math.round(width * dpr);
    el.height = Math.round(height * dpr);
    c?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function blitSky(source: HTMLCanvasElement) {
    if (!skyCtx || !env) return;
    skyCtx.save();
    skyCtx.setTransform(1, 0, 0, 1, 0, 0);
    skyCtx.clearRect(0, 0, layers.sky.width, layers.sky.height);
    skyCtx.drawImage(source, 0, 0, layers.sky.width, layers.sky.height);
    skyCtx.restore();
  }

  // Start (or reuse) the offscreen sky for the current env. Painting
  // advances in time slices from the render loop during idle time;
  // a cached sky for the same size/theme blits immediately.
  function prepareSky() {
    if (!env) return;
    const hit = cachedSky(env, theme);
    if (hit) {
      skyPainter = null;
      blitSky(hit);
      if (!skyReady) { skyReady = true; hooks.onSkyReady?.(); }
      return;
    }
    skyReady = false;
    skyPainter = new SkyPainter(env, theme);
    scheduleSky();
  }

  // Drive sky slices from timers as well as the render loop, so
  // precompute finishes during idle time even when frames are slow.
  function scheduleSky() {
    if (skyTimer || disposed) return;
    skyTimer = window.setTimeout(() => {
      skyTimer = 0;
      if (disposed || state !== "idle" || !skyPainter) return;
      stepSky(32);
      if (skyPainter) scheduleSky();
    }, 0);
  }

  function stepSky(budgetMs: number) {
    if (!skyPainter || !env) return;
    if (skyPainter.step(budgetMs)) {
      const done = skyPainter.canvas;
      skyPainter = null;
      storeSky(env, theme, done);
      blitSky(done);
      skyReady = true;
      hooks.onSkyReady?.();
    }
  }

  function applyDpr() {
    const dpr = baseDpr * DPR_TIERS[tier];
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    bloomTarget.setSize(canvas.width, canvas.height);
    fitLayer(fieldCtx, layers.field, dpr);
    fitLayer(fxCtx, layers.lights, dpr);
    // Sky backing store keeps the layout DPR; the browser scales the
    // static image, so slow-frame adaptation never repaints it.
    fitLayer(skyCtx, layers.sky, baseDpr);
    env = computeEnv();
    if (skyReady) {
      const hit = cachedSky(env, theme);
      if (hit) blitSky(hit);
    }
  }
  function resize(w: number, h: number) {
    if (disposed || w <= 0 || h <= 0) return;
    const changed = Math.abs(w - width) > 1 || Math.abs(h - height) > 1;
    width = w;
    height = h;
    // Clarity budget: native device pixels (DPR ≤ 3, slight
    // supersampling on low-DPR desktops) within a capability-tiered
    // pixel budget; slow frames step the tier down from there. The
    // bloom target and 2D layers follow via applyDpr, so every
    // layer renders at the same effective resolution.
    baseDpr = resolveGiftExperienceBaseDpr({
      width: w,
      height: h,
      devicePixelRatio: window.devicePixelRatio || 1,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: (navigator as { deviceMemory?: number }).deviceMemory,
    });
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    applyDpr();
    if (changed) prepareSky();
  }

  // Timeline poses (Nova motion.js, verbatim math incl. drag/hover).
  function poseAt(time: number, t: number) {
    const push = at(t, 0.01, 0.75);
    const release = at(t, 0.85, 1.23);
    const land = at(t, 0.94, 1.64);
    const idle = 1 - push;
    const lift = ramp(t, 0.852, 1.72);
    const drop = ramp(t, 1.39, 2.34);
    const charge = at(t, 0.04, 0.81) * (1 - at(t, 0.85, 1.01));
    const blast = at(t, 0.82, 0.944) * (1 - at(t, 1.27, 1.92));
    const shiver = 0.021 * charge * charge;
    const recoil = Math.sin(19 * (t - 0.86)) * pulse(t, 0.995, 0.18);
    const damp = pulse(t, 0.91, 0.26);
    return {
      rx: 0.214 + idle * (0.052 * Math.sin(time * 0.98) + tilt) - 0.106 * push + 0.27 * land + 0.049 * recoil + 0.06 * drop ** 3,
      ry: -0.427 + idle * (0.157 * Math.sin(time * 0.77) + yaw) + 0.534 * push - 0.46 * release + 0.389 * land + shiver * Math.cos(t * 42),
      rz: -0.038 + idle * 0.043 * Math.sin(time * 1.2) + shiver * Math.sin(t * 49) + 0.105 * charge - 0.06 * recoil,
      offY: 0.075 * idle * Math.sin(time * 1.45) + 0.115 * pulse(t, 0.33, 0.17) - 0.136 * charge - 0.086 * recoil - 0.19 * release - 0.12 * land,
      scale: 1.015 + 0.184 * push + 0.061 * damp - 0.586 * land - 0.28 * drop,
      charge, blast, lift, fall: drop * 1.31, tumble: 0.12 * drop,
      throwX: 2.42 * lift + 9.26 * lift * lift,
      throwY: 0.078 * charge + 10.83 * lift + 1.26 * lift * lift,
    };
  }
  function cardAt(time: number, t: number) {
    const rise = cubic(ramp(t, 1.203, 1.98));
    const flip = at(t, 1.719, 2.339);
    const coast = at(t, 1.92, 2.68);
    const arc = pulse(t, 1.846, 0.38);
    const settle = at(t, 2.34, 2.88);
    const bounce = pulse(t, 2.488, 0.161);
    const surge = 0.075 * pulse(t, 2.43, 0.172) - 0.023 * pulse(t, 2.688, 0.12);
    const e = env ?? computeEnv();
    return {
      rx: 0.59 * (1 - rise) + 0.14 * arc - 0.215 * Math.sin(flip * Math.PI)
        + settle * (0.016 * Math.sin(time * 1.65) + hoverY * 0.09),
      ry: Math.PI * (1 - flip) + 0.43 * (1 - rise) - 0.19 * arc - 0.17 * bounce
        + settle * (0.027 * Math.sin(time * 1.245) + hoverX * 0.18),
      rz: 0.065 * (1 - rise) + 0.103 * arc - 0.112 * Math.sin(flip * Math.PI)
        + 0.024 * bounce + settle * 0.011 * Math.sin(time * 1.34),
      x: -0.154 * Math.sin(rise * Math.PI) + 0.11 * Math.sin(flip * Math.PI),
      y: -0.31 + 1.17 * rise - 0.86 * coast + 0.076 * arc + settle * 0.058 * Math.sin(time * 1.67),
      z: 0.001 + 0.69 * Math.sin(flip * Math.PI) + 0.295 * bounce,
      scale: (e.cardW / (5 * e.unit))
        * (0.085 + 0.264 * rise + 0.298 * at(t, 1.46, 1.86) + 0.353 * coast + surge),
      scan: at(t, 2.454, 3.365),
    };
  }

  function renderFrame(time: number, phase: number) {
    if (!env) env = computeEnv();
    const e = env;
    const pose = poseAt(time, phase);
    const card = cardAt(time, phase);
    // Sky drift/charge zoom (Nova motion.js draw()).
    const bgScale = 1.016 + 0.064 * pose.charge + 0.025 * pose.blast + 0.01 * Math.sin(0.5 * time);
    layers.sky.style.transform =
      `scale(${bgScale}) translate(${yaw * -0.72}%, ${tilt * 1.6}%)`;
    if (fieldCtx) {
      fieldCtx.clearRect(0, 0, e.w, e.h);
      fieldAnimation(fieldCtx, e, scheme, time, phase, pose);
      celebration(fieldCtx, e, theme, phase, false);
    }
    // --- GL scene through the bloom target (Nova gift.js paint) ---
    uniforms.t.value = time;
    uniforms.charge.value = pose.charge;
    uniforms.blast.value = pose.blast;
    uniforms.fly.value = pose.lift;
    uniforms.finish.value = card.scan;
    uniforms.dissolve.value = at(phase, 1.4, 1.954);
    root.visible = phase < 1.955;
    token.visible = phase > 1.202;
    if (token.visible) {
      token.rotation.set(card.rx, card.ry, card.rz, "ZXY");
      token.position.set(card.x, card.y, card.z);
      token.scale.setScalar(card.scale);
    }
    root.rotation.set(pose.rx, pose.ry, pose.rz, "ZXY");
    root.scale.setScalar(pose.scale);
    root.position.y = pose.offY;
    lid.rotation.set(0.87 * pose.lift, -1.6 * pose.lift, -1.4 * pose.lift - 0.052 * pose.charge);
    lid.position.set(pose.throwX, 0.59 + pose.throwY, -pose.lift * 1.12);
    bow.rotation.z = Math.sin(21 * time) * pose.charge * 0.026 + 0.11 * Math.sin(pose.lift * 8);
    bow.scale.y = 1 - 0.11 * pose.charge + 0.15 * Math.sin(pose.lift * 9);
    if (hologramRings) {
      hologramRings.rotation.y = time * 0.55;
      hologramRings.rotation.z = Math.sin(time * 0.8) * 0.08;
      hologramRings.scale.setScalar(1 + pose.charge * 0.07 + pose.blast * 0.38);
    }
    robotEars.forEach((ear, i) => {
      ear.rotation.z = (i === 0 ? 0.16 : -0.16)
        + Math.sin(time * 2.4 + i * 1.3) * (0.05 + pose.charge * 0.16);
    });
    if (antennaBall) {
      antennaBall.scale.setScalar(1 + 0.16 * Math.sin(time * 3.2) + pose.charge * 0.35);
    }
    if (pedestalRing) pedestalRing.rotation.z = time * 0.35;
    base.rotation.x = pose.tumble;
    base.rotation.z = pose.tumble * 0.42;
    base.position.y = -pose.fall;
    lid.visible = pose.lift < 0.96;
    camera.fov = 2 * Math.atan(e.h / (26 * e.unit)) * 180 / Math.PI;
    camera.aspect = e.w / e.h;
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = 1 - 2 * e.cx / e.w;
    camera.projectionMatrix.elements[9] = 2 * e.cy / e.h - 1;
    bloom.factor.value = token.visible ? 0.136 : 0.735 + 0.41 * pose.charge + 0.53 * pose.blast;
    bloom.radius.value = Math.max(0, Math.log2(e.unit * renderer.getPixelRatio() / 119));
    renderer.setRenderTarget(bloomTarget);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(overlay, flatCam);
    // --- front lights + sparkle stars + front celebration ---
    if (fxCtx) {
      fxCtx.clearRect(0, 0, e.w, e.h);
      const flashStar = (x: number, y: number, r: number, i: number) => {
        const k = i < 10
          ? 0.06 + 0.98 * (0.5 + 0.5 * Math.cos(time * 2.41 + i * 1.756)) ** 6
          : at(phase, 1.65, 2.52)
            * (0.39 + 0.38 * Math.sin(time * 2 + i * 3.19) + 0.57 * pulse(phase, 2.75, 0.12));
        star(fxCtx, x, y, r * k + 0.2, i % 2 ? scheme.a : scheme.b, Math.min(1, k * 1.43), 0.143);
      };
      if (token.visible) {
        const corners: [number, [number, number, number]][] =
          [[0, [-2.45, 1.33, 0.04]], [1, [2.45, -1.33, 0.04]]];
        for (const [i, p] of corners) {
          const a = token.localToWorld(new T.Vector3(p[0], p[1], p[2])).project(camera);
          flashStar(e.w * (a.x + 1) * 0.5, e.h * (1 - a.y) * 0.5, 0.26 * e.unit, 10 + i);
        }
      }
      if (root.visible && uniforms.dissolve.value <= 0.29) {
        const dot = (g: T.Object3D, p: [number, number, number], r: number, i: number) => {
          const a = g.localToWorld(new T.Vector3(p[0], p[1], p[2])).project(camera);
          flashStar(e.w * (a.x + 1) * 0.5, e.h * (1 - a.y) * 0.5, r * e.unit * pose.scale, i);
        };
        if (pose.lift < 0.51) sparkLocations.forEach((p, i) => dot(lid, p, 0.18, i));
        dot(base, [-1.301, -1.297, 1.09], 0.24, 6);
        dot(base, [1.306, -1.30, 1.085], 0.174, 7);
        dot(base, [0.32, -0.185, 1.16], 0.105, 8);
      }
      frontLight(fxCtx, e, scheme, time, phase, pose, card);
      celebration(fxCtx, e, theme, phase, true);
    }
  }

  function adaptDpr(frameMs: number) {
    if (frameMs > 21) {
      slowFrames += frameMs > 50 ? 6 : frameMs > 34 ? 3 : 1;
      fastFrames = 0;
    } else if (frameMs < 11.5) {
      fastFrames += 1;
      slowFrames = 0;
    } else {
      slowFrames = 0;
      fastFrames = 0;
    }
    if (slowFrames >= 24 && tier < DPR_TIERS.length - 1) {
      tier += 1;
      slowFrames = 0;
      applyDpr();
    } else if (fastFrames >= 240 && tier > 0) {
      tier -= 1;
      fastFrames = 0;
      applyDpr();
    }
  }

  function loop(now: number) {
    raf = 0;
    if (disposed || document.hidden) return;
    const frameMs = lastTick ? now - lastTick : 16.7;
    const dt = Math.min(0.058, Math.max(0.001, frameMs / 1000));
    lastTick = now;
    const time = now * 0.001;
    // Idle sky precompute slices (never during the opening flight).
    // On slow frames, spend more of the idle budget finishing the
    // sky than on idle smoothness.
    if (state === "idle") stepSky(frameMs > 34 ? 24 : 16);
    else if (state === "opening" && skyPainter) stepSky(8);
    if (state !== "opening") adaptDpr(frameMs);
    const k = 1 - Math.exp(-11 * dt);
    hoverX += (wantX - hoverX) * k;
    hoverY += (wantY - hoverY) * k;
    yaw += (turn - yaw) * k;
    tilt += (pitch - tilt) * k;
    if (!drag) {
      turn *= Math.exp(-dt * 2.95);
      pitch *= Math.exp(-dt * 2.95);
    }
    let phase = -1;
    if (state === "opening") {
      phase = (now - beganAt) * 0.001;
      if (frameTimes.length < 1200) frameTimes.push(frameMs);
      adaptDpr(frameMs);
      if (phase >= OPENED_AT) {
        state = "opened";
        if (!openedFired) {
          openedFired = true;
          openedCallback?.();
        }
      }
    } else if (state === "opened") {
      phase = Math.max(OPENED_AT, (now - beganAt) * 0.001);
    }
    renderFrame(time, phase);
    raf = requestAnimationFrame(loop);
  }
  function requestLoop() {
    if (!raf && !disposed) {
      lastTick = 0;
      raf = requestAnimationFrame(loop);
    }
  }
  const onVisibility = () => {
    if (!document.hidden) requestLoop();
  };
  document.addEventListener("visibilitychange", onVisibility);

  // Pointer: drag turns the box before opening, a tap on the box
  // opens it, mouse hover tilts the settled card (Nova main.js).
  const onPointerDown = (event: PointerEvent) => {
    if (!env || state !== "idle" || event.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    if (Math.abs(x - env.cx) > env.unit * 1.96 || Math.abs(y - env.cy) > env.unit * 1.98) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { x, y, id: event.pointerId, moved: false };
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!env) return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    if (drag && drag.id === event.pointerId) {
      const dx = x - drag.x, dy = y - drag.y;
      turn = Math.max(-0.59, Math.min(1.12, dx / env.unit * 0.78));
      pitch = Math.max(-0.167, Math.min(0.32, dy / env.unit * 0.35));
      if (Math.abs(dx) + Math.abs(dy) > 9) drag.moved = true;
    }
    const central = Math.abs(x - env.cx) < 2.14 * env.unit
      && Math.abs(y - env.cy) < 1.93 * env.unit;
    canvas.style.cursor = state === "idle" && central
      ? (drag?.moved ? "grabbing" : "pointer") : "default";
    if (state === "opened" && event.pointerType === "mouse") {
      wantX = Math.max(-1, Math.min(1, (x - env.cx) / env.cardW));
      wantY = Math.max(-1, Math.min(1, (env.cy - y) / env.cardH));
    }
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id) return;
    const wasTap = !drag.moved && state === "idle";
    drag = null;
    if (wasTap) hooks.onRequestOpen?.();
  };
  const onPointerCancel = () => { drag = null; };
  const onPointerLeave = () => { wantX = 0; wantY = 0; };
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("pointerleave", onPointerLeave);

  return {
    prewarm() {
      if (disposed) return;
      // Compile every program and upload every texture now, during
      // idle time — scene, bloom overlay, card texture with
      // mipmaps, bloom target, ray textures — and start painting
      // the sky into its offscreen cache in time slices. Hidden
      // frames at several phases cover box, burst and card, so
      // the 1.20s reveal costs nothing.
      if (!env) env = computeEnv();
      prepareSky();
      rayTexture(scheme.a);
      rayTexture(scheme.b);
      renderer.initTexture(faceTexture);
      renderer.compile(scene, camera);
      renderer.compile(overlay, flatCam);
      const now = performance.now() * 0.001;
      renderFrame(now, 0.9);
      renderFrame(now, 1.5);
      renderFrame(now, 2.7);
      renderFrame(now, state === "idle" ? -1 : OPENED_AT);
      requestLoop();
    },
    setFace(next) {
      if (disposed) return;
      currentFace = next;
      drawCardFace(faceCanvas, theme, next, faceArt);
      faceTexture.needsUpdate = true;
      if (state !== "opening") {
        renderer.initTexture(faceTexture);
      }
    },
    play(onOpened) {
      if (disposed || state !== "idle") return;
      // Never finish the sky synchronously here: that blocked the
      // main thread on the opening tap (freeze). Remaining slices
      // run in the render loop during the charge phase instead.
      state = "opening";
      openedCallback = onOpened;
      beganAt = performance.now();
      frameTimes.length = 0;
      requestLoop();
    },
    replay(onOpened) {
      if (disposed) return;
      state = "idle";
      openedFired = false;
      turn = pitch = wantX = wantY = 0;
      this.play(onOpened);
    },
    reset() {
      if (disposed) return;
      state = "idle";
      openedFired = false;
      openedCallback = null;
      turn = pitch = wantX = wantY = 0;
      renderFrame(performance.now() * 0.001, -1);
      requestLoop();
    },
    skip() {
      if (disposed || state === "opened") return;
      if (skyPainter) stepSky(Number.POSITIVE_INFINITY);
      state = "opened";
      beganAt = performance.now() - OPENED_AT * 1000;
      renderFrame(performance.now() * 0.001, OPENED_AT + 0.4);
      if (!openedFired) {
        openedFired = true;
        openedCallback?.();
      }
      requestLoop();
    },
    resize,
    stats(): GiftExperienceStats {
      const sorted = [...frameTimes].sort((a, b) => a - b);
      const avg = sorted.length
        ? sorted.reduce((sum, v) => sum + v, 0) / sorted.length : 0;
      return {
        frames: sorted.length,
        avgMs: Math.round(avg * 100) / 100,
        p95Ms: sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] * 100) / 100 : 0,
        maxMs: sorted.length ? Math.round(sorted[sorted.length - 1] * 100) / 100 : 0,
        dpr: Math.round(baseDpr * DPR_TIERS[tier] * 100) / 100,
        tier,
        renderWidth: canvas.width,
        renderHeight: canvas.height,
        bloom: true,
        celebrationFadeEnd: GIFT_EXPERIENCE_TIMELINE.celebrationFadeEnd,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (skyTimer) window.clearTimeout(skyTimer);
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      scene.traverse((obj) => {
        if (obj instanceof T.Mesh) {
          obj.geometry?.dispose();
          const mat = obj.material as T.Material | T.Material[];
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat?.dispose();
        }
      });
      overlay.traverse((obj) => {
        if (obj instanceof T.Mesh) {
          obj.geometry?.dispose();
          (obj.material as T.Material)?.dispose();
        }
      });
      faceTexture.dispose();
      bloomTarget.dispose();
      renderer.dispose();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

export const createGiftcardUnboxEngine = createGiftExperienceEngine;
