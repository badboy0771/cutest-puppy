// Draw the Cutest Puppy — make.fun program/v1 entry.
//
// A pure-TypeScript procedural illustration: a tiny golden retriever puppy
// fast asleep, curled up inside a big red rain boot, a little yellow
// butterfly resting on its nose. Everything is drawn with code — a small
// software rasterizer (paths, bezier curves, gradients, soft shadows)
// plus a hand-rolled PNG encoder. Node 22 standard library only:
// no dependencies, no network, no randomness, no clock — the output is
// byte-identical on every run.
//
// Usage:
//   node main.ts                              # writes /output/entry.png
//   MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts  # custom output path

import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const MAX_BYTES = 1_048_576;

// ---------------------------------------------------------------------------
// Colour helpers
// ---------------------------------------------------------------------------

type RGBA = [number, number, number, number]; // r, g, b, a  (0..255)

function rgba(r: number, g: number, b: number, a = 255): RGBA {
  return [r, g, b, a];
}

function mix(c1: RGBA, c2: RGBA, t: number): RGBA {
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * t),
    Math.round(c1[1] + (c2[1] - c1[1]) * t),
    Math.round(c1[2] + (c2[2] - c1[2]) * t),
    Math.round(c1[3] + (c2[3] - c1[3]) * t),
  ];
}

function withAlpha(c: RGBA, a: number): RGBA {
  return [c[0], c[1], c[2], Math.round(a)];
}

type Paint = (x: number, y: number) => RGBA;

function solid(c: RGBA): Paint {
  return () => c;
}

/** Linear gradient paint between two points. */
function linear(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: Array<[number, RGBA]>,
): Paint {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  return (x, y) => {
    let t = len2 === 0 ? 0 : ((x - x0) * dx + (y - y0) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    for (let i = 0; i < stops.length - 1; i++) {
      const [t0, c0] = stops[i];
      const [t1, c1] = stops[i + 1];
      if (t >= t0 && t <= t1) {
        return mix(c0, c1, t1 === t0 ? 0 : (t - t0) / (t1 - t0));
      }
    }
    return stops[stops.length - 1][1];
  };
}

/** Radial gradient paint, fading from centre to edge. */
function radial(
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  stops: Array<[number, RGBA]>,
): Paint {
  return (x, y) => {
    const d = Math.hypot(x - cx, y - cy);
    let t = r1 === r0 ? 0 : (d - r0) / (r1 - r0);
    t = Math.max(0, Math.min(1, t));
    for (let i = 0; i < stops.length - 1; i++) {
      const [t0, c0] = stops[i];
      const [t1, c1] = stops[i + 1];
      if (t >= t0 && t <= t1) {
        return mix(c0, c1, t1 === t0 ? 0 : (t - t0) / (t1 - t0));
      }
    }
    return stops[stops.length - 1][1];
  };
}

// ---------------------------------------------------------------------------
// Software canvas
// ---------------------------------------------------------------------------

type Pt = [number, number];

class Canvas {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8ClampedArray; // RGBA, row-major

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  /** Source-over blend of one pixel. */
  set(x: number, y: number, c: RGBA): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const o = (iy * this.w + ix) * 4;
    const sa = c[3] / 255;
    if (sa >= 1) {
      this.data[o] = c[0];
      this.data[o + 1] = c[1];
      this.data[o + 2] = c[2];
      this.data[o + 3] = 255;
      return;
    }
    if (sa <= 0) return;
    const da = this.data[o + 3] / 255;
    const out = sa + da * (1 - sa);
    if (out <= 0) return;
    this.data[o] = Math.round((c[0] * sa + this.data[o] * da * (1 - sa)) / out);
    this.data[o + 1] = Math.round((c[1] * sa + this.data[o + 1] * da * (1 - sa)) / out);
    this.data[o + 2] = Math.round((c[2] * sa + this.data[o + 2] * da * (1 - sa)) / out);
    this.data[o + 3] = Math.round(out * 255);
  }

  /** Fill a horizontal span with a paint. */
  span(y: number, x0: number, x1: number, paint: Paint): void {
    const iy = Math.round(y);
    if (iy < 0 || iy >= this.h) return;
    const a = Math.max(0, Math.ceil(Math.min(x0, x1)));
    const b = Math.min(this.w - 1, Math.floor(Math.max(x0, x1)));
    for (let x = a; x <= b; x++) this.set(x, iy, paint(x, iy));
  }

  /** Fill a polygon (non-zero winding rule) with a paint. */
  fillPath(pts: Pt[], paint: Paint): void {
    if (pts.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of pts) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const yStart = Math.max(0, Math.ceil(minY));
    const yEnd = Math.min(this.h - 1, Math.floor(maxY));
    for (let y = yStart; y <= yEnd; y++) {
      const yc = y + 0.5;
      const xs: Array<[number, number]> = []; // [x, winding direction]
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        if (y1 === y2) continue;
        if ((y1 <= yc && yc < y2) || (y2 <= yc && yc < y1)) {
          const x = x1 + ((yc - y1) * (x2 - x1)) / (y2 - y1);
          xs.push([x, y2 > y1 ? 1 : -1]);
        }
      }
      xs.sort((a, b) => a[0] - b[0]);
      let winding = 0;
      let prevX: number | null = null;
      for (const [x, dir] of xs) {
        if (prevX !== null && winding !== 0) this.span(y, prevX, x, paint);
        winding += dir;
        prevX = x;
      }
    }
  }

  /** Filled disc (scanline), used for dots, joints and stroke caps. */
  disc(cx: number, cy: number, r: number, paint: Paint): void {
    const y0 = Math.max(0, Math.ceil(cy - r));
    const y1 = Math.min(this.h - 1, Math.floor(cy + r));
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      const hw = Math.sqrt(Math.max(0, r * r - dy * dy));
      this.span(y, cx - hw, cx + hw, paint);
    }
  }

  /** Thick polyline stroke with round caps/joins. */
  stroke(pts: Pt[], width: number, paint: Paint): void {
    const r = width / 2;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      const len = Math.hypot(x2 - x1, y2 - y1);
      const steps = Math.max(1, Math.ceil(len));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        this.disc(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, r, paint);
      }
    }
    // Round end caps.
    this.disc(pts[0][0], pts[0][1], r, paint);
    this.disc(pts[pts.length - 1][0], pts[pts.length - 1][1], r, paint);
  }

  /** Composite another canvas on top of this one. */
  drawImage(layer: Canvas, dx: number, dy: number): void {
    for (let y = 0; y < layer.h; y++) {
      const ty = y + dy;
      if (ty < 0 || ty >= this.h) continue;
      for (let x = 0; x < layer.w; x++) {
        const tx = x + dx;
        if (tx < 0 || tx >= this.w) continue;
        const o = (y * layer.w + x) * 4;
        const a = layer.data[o + 3];
        if (a === 0) continue;
        this.set(tx, ty, [layer.data[o], layer.data[o + 1], layer.data[o + 2], a]);
      }
    }
  }

  /** Separable box blur (two passes), radius in pixels. */
  blur(radius: number): void {
    if (radius < 1) return;
    const w = this.w;
    const h = this.h;
    const src = new Float32Array(this.data);
    const tmp = new Float32Array(this.data.length);
    const k = radius * 2 + 1;
    // Horizontal pass.
    for (let y = 0; y < h; y++) {
      let sumR = 0, sumG = 0, sumB = 0, sumA = 0;
      const row = y * w * 4;
      for (let i = -radius; i <= radius; i++) {
        const x = Math.max(0, Math.min(w - 1, i));
        const o = row + x * 4;
        sumR += src[o]; sumG += src[o + 1]; sumB += src[o + 2]; sumA += src[o + 3];
      }
      for (let x = 0; x < w; x++) {
        const o = row + x * 4;
        tmp[o] = sumR / k; tmp[o + 1] = sumG / k;
        tmp[o + 2] = sumB / k; tmp[o + 3] = sumA / k;
        const xOut = x - radius;
        const xIn = x + radius + 1;
        const oOut = row + Math.max(0, Math.min(w - 1, xOut)) * 4;
        const oIn = row + Math.max(0, Math.min(w - 1, xIn)) * 4;
        sumR += src[oIn] - src[oOut];
        sumG += src[oIn + 1] - src[oOut + 1];
        sumB += src[oIn + 2] - src[oOut + 2];
        sumA += src[oIn + 3] - src[oOut + 3];
      }
    }
    // Vertical pass.
    for (let x = 0; x < w; x++) {
      let sumR = 0, sumG = 0, sumB = 0, sumA = 0;
      for (let i = -radius; i <= radius; i++) {
        const y = Math.max(0, Math.min(h - 1, i));
        const o = (y * w + x) * 4;
        sumR += tmp[o]; sumG += tmp[o + 1]; sumB += tmp[o + 2]; sumA += tmp[o + 3];
      }
      for (let y = 0; y < h; y++) {
        const o = (y * w + x) * 4;
        this.data[o] = Math.round(sumR / k);
        this.data[o + 1] = Math.round(sumG / k);
        this.data[o + 2] = Math.round(sumB / k);
        this.data[o + 3] = Math.round(sumA / k);
        const yOut = y - radius;
        const yIn = y + radius + 1;
        const oOut = (Math.max(0, Math.min(h - 1, yOut)) * w + x) * 4;
        const oIn = (Math.max(0, Math.min(h - 1, yIn)) * w + x) * 4;
        sumR += tmp[oIn] - tmp[oOut];
        sumG += tmp[oIn + 1] - tmp[oOut + 1];
        sumB += tmp[oIn + 2] - tmp[oOut + 2];
        sumA += tmp[oIn + 3] - tmp[oOut + 3];
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Path helpers — every shape below is built from these point lists.
// ---------------------------------------------------------------------------

/** Ellipse outline as a polygon (optionally rotated, in degrees). */
function ellipsePts(cx: number, cy: number, rx: number, ry: number, rot = 0, n = 56): Pt[] {
  const pts: Pt[] = [];
  const th = (rot * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const ex = Math.cos(a) * rx;
    const ey = Math.sin(a) * ry;
    pts.push([cx + ex * cos - ey * sin, cy + ex * sin + ey * cos]);
  }
  return pts;
}

/** Cubic bezier flattened to points. */
function bezier(
  p0: Pt, p1: Pt, p2: Pt, p3: Pt, steps = 20,
): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}

/** Quadratic bezier flattened to points. */
function quad(p0: Pt, p1: Pt, p2: Pt, steps = 16): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ]);
  }
  return pts;
}

/** Arc of an ellipse as a polyline (angles in degrees). */
function arcPts(
  cx: number, cy: number, rx: number, ry: number,
  a0: number, a1: number, steps = 24,
): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((a0 + ((a1 - a0) * i) / steps) * Math.PI) / 180;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

/** Rounded-rectangle outline as a polygon. */
function roundRect(x: number, y: number, w: number, h: number, r: number): Pt[] {
  const pts: Pt[] = [];
  const corners: Array<[number, number, number, number]> = [
    [x + w - r, y + r, 0, -90],
    [x + w - r, y + h - r, 90, 0],
    [x + r, y + h - r, 180, 90],
    [x + r, y + r, 270, 180],
  ];
  // Walk the four corners clockwise starting at the top edge.
  pts.push(...arcPts(x + w - r, y + r, r, r, -90, 0));
  pts.push(...arcPts(x + w - r, y + h - r, r, r, 0, 90).slice(1));
  pts.push(...arcPts(x + r, y + h - r, r, r, 90, 180).slice(1));
  pts.push(...arcPts(x + r, y + r, r, r, 180, 270).slice(1));
  void corners;
  return pts;
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

const SKY_TOP = rgba(255, 205, 224);
const SKY_MID = rgba(255, 236, 205);
const SKY_LOW = rgba(233, 246, 220);
const SUN = rgba(255, 214, 110);
const CLOUD = rgba(255, 255, 255, 235);
const HILL_BACK = rgba(183, 227, 160);
const HILL_FRONT = rgba(155, 209, 132);
const GRASS_DARK = rgba(110, 178, 92);
const BOOT_RED = rgba(232, 85, 63);
const BOOT_DARK = rgba(198, 58, 40);
const BOOT_LIGHT = rgba(244, 120, 92);
const BOOT_CUFF = rgba(255, 243, 217);
const BOOT_SOLE = rgba(142, 47, 36);
const FUR = rgba(243, 192, 120);
const FUR_DARK = rgba(217, 144, 63);
const FUR_DEEP = rgba(185, 111, 42);
const CREAM = rgba(253, 235, 208);
const NOSE = rgba(90, 50, 38);
const EYE = rgba(74, 44, 30);
const BLUSH = rgba(255, 159, 176, 150);
const BUTTERFLY = rgba(255, 217, 59);
const HEART = rgba(255, 140, 170, 220);

// ---------------------------------------------------------------------------
// Scene: background + boot (the puppy is added by the next pass)
// ---------------------------------------------------------------------------

function drawBackground(cv: Canvas): void {
  // Sky: soft pink dawn melting into warm cream.
  cv.fillPath(
    [[0, 0], [W, 0], [W, H], [0, H]],
    linear(0, 0, 0, H, [
      [0, SKY_TOP],
      [0.45, SKY_MID],
      [0.75, SKY_LOW],
      [1, SKY_LOW],
    ]),
  );

  // Sun with a warm glow, top-left.
  const glow = new Canvas(W, H);
  glow.fillPath(ellipsePts(168, 148, 150, 150), radial(168, 148, 10, 150, [
    [0, rgba(255, 220, 130, 170)],
    [1, rgba(255, 220, 130, 0)],
  ]));
  cv.drawImage(glow, 0, 0);
  cv.fillPath(ellipsePts(168, 148, 66, 66), solid(SUN));
  cv.fillPath(ellipsePts(150, 130, 22, 22), solid(rgba(255, 236, 170)));
  // Sun rays.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const x1 = 168 + Math.cos(a) * 84;
    const y1 = 148 + Math.sin(a) * 84;
    const x2 = 168 + Math.cos(a) * 112;
    const y2 = 148 + Math.sin(a) * 112;
    cv.stroke([[x1, y1], [x2, y2]], 7, solid(rgba(255, 214, 110, 200)));
  }

  // Fluffy clouds.
  const cloud = (cx: number, cy: number, s: number): void => {
    const parts: Array<[number, number, number, number]> = [
      [cx - 52 * s, cy + 8 * s, 46 * s, 30 * s],
      [cx, cy - 14 * s, 56 * s, 40 * s],
      [cx + 54 * s, cy + 8 * s, 44 * s, 28 * s],
      [cx, cy + 12 * s, 74 * s, 30 * s],
    ];
    for (const [ex, ey, rx, ry] of parts) {
      cv.fillPath(ellipsePts(ex, ey, rx, ry), solid(CLOUD));
    }
  };
  cloud(760, 118, 1.0);
  cloud(330, 215, 0.72);
  cloud(905, 285, 0.6);

  // Rolling hills.
  cv.fillPath(ellipsePts(300, 1060, 760, 300), solid(HILL_BACK));
  cv.fillPath(ellipsePts(760, 1120, 820, 320), solid(HILL_FRONT));

  // Soft shadow where the boot will sit.
  const shadow = new Canvas(W, H);
  shadow.fillPath(ellipsePts(560, 905, 260, 42), solid(rgba(60, 90, 40, 110)));
  shadow.blur(14);
  cv.drawImage(shadow, 0, 0);
}

function drawBoot(cv: Canvas): void {
  // Boot body: tall shaft, foot stretching right, rounded toe.
  const body: Pt[] = [
    ...bezier([398, 556], [392, 640], [392, 730], [400, 800], 18),
    ...bezier([400, 800], [404, 852], [420, 872], [470, 878], 14).slice(1),
    ...bezier([470, 878], [600, 884], [700, 884], [748, 856], 16).slice(1),
    ...bezier([748, 856], [782, 836], [782, 806], [752, 788], 14).slice(1),
    ...bezier([752, 788], [700, 762], [668, 730], [662, 660], 14).slice(1),
    ...bezier([662, 660], [658, 610], [656, 580], [654, 556], 12).slice(1),
    [398, 556],
  ];
  cv.fillPath(
    body,
    linear(398, 556, 780, 880, [
      [0, BOOT_LIGHT],
      [0.45, BOOT_RED],
      [1, BOOT_DARK],
    ]),
  );

  // Shading on the right side of the shaft.
  cv.fillPath(
    [
      ...bezier([600, 556], [612, 640], [612, 730], [606, 800], 14),
      ...bezier([606, 800], [604, 850], [620, 872], [660, 876], 10).slice(1),
      [662, 660],
      [654, 556],
    ],
    solid(rgba(198, 58, 40, 90)),
  );

  // Highlight stripe down the left of the shaft.
  cv.fillPath(
    [
      ...bezier([420, 570], [414, 640], [414, 730], [422, 800], 14),
      ...bezier([422, 800], [424, 830], [436, 850], [458, 856], 8).slice(1),
      ...bezier([458, 856], [440, 820], [436, 730], [442, 570], 12).slice(1),
    ],
    solid(rgba(255, 255, 255, 70)),
  );

  // Sole.
  const sole: Pt[] = [
    ...bezier([402, 812], [420, 862], [470, 884], [540, 886], 12),
    ...bezier([540, 886], [640, 888], [720, 884], [760, 852], 12).slice(1),
    ...bezier([760, 852], [772, 842], [772, 830], [756, 824], 8).slice(1),
    ...bezier([756, 824], [700, 852], [600, 856], [540, 854], 12).slice(1),
    ...bezier([540, 854], [470, 852], [420, 836], [402, 812], 10).slice(1),
  ];
  cv.fillPath(sole, solid(BOOT_SOLE));
  // Sole tread lines.
  for (const x of [470, 540, 610, 680]) {
    cv.stroke([[x, 838], [x + 8, 872]], 5, solid(rgba(255, 255, 255, 60)));
  }

  // Cream cuff around the rim.
  cv.fillPath(roundRect(384, 540, 284, 52, 22), solid(BOOT_CUFF));
  cv.fillPath(roundRect(384, 540, 284, 52, 22), solid(rgba(0, 0, 0, 0)));
  // Cuff stitching.
  for (let x = 400; x <= 652; x += 18) {
    cv.stroke([[x, 578], [x + 9, 578]], 4, solid(rgba(198, 58, 40, 160)));
  }
  // Cuff shadow where the puppy will rest.
  cv.fillPath(roundRect(384, 576, 284, 16, 8), solid(rgba(120, 60, 20, 55)));
}

// ---------------------------------------------------------------------------
// The puppy — a tiny golden retriever asleep, curled in the boot.
// ---------------------------------------------------------------------------

function drawPuppy(cv: Canvas): void {
  // ---- Curled body, peeking out of the boot opening -----------------------
  // The body is a warm ball of fur tucked behind the head; its curve
  // rises just above the cuff on the left.
  cv.fillPath(
    [
      ...bezier([392, 566], [400, 500], [450, 452], [520, 448], 18),
      ...bezier([520, 448], [590, 448], [636, 496], [640, 566], 16).slice(1),
      [392, 566],
    ],
    linear(390, 448, 640, 566, [
      [0, rgba(247, 203, 138)],
      [0.6, FUR],
      [1, FUR_DARK],
    ]),
  );
  // Fur tuft on the body's back.
  cv.stroke(
    [[470, 458], [462, 442], [456, 430]],
    7, solid(FUR_DARK),
  );
  cv.stroke(
    [[492, 454], [490, 436], [486, 422]],
    7, solid(FUR_DARK),
  );
  cv.stroke(
    [[514, 456], [520, 440], [528, 428]],
    7, solid(FUR_DARK),
  );

  // ---- Tail curled out of the boot's left side ---------------------------
  // Hugs the boot so it reads as a tail, not a handle.
  cv.stroke(
    [
      ...bezier([402, 700], [372, 688], [356, 660], [356, 626], 14),
      ...bezier([356, 626], [356, 600], [368, 584], [388, 580], 10).slice(1),
    ],
    24, solid(FUR_DARK),
  );
  cv.stroke(
    [
      ...bezier([402, 700], [372, 688], [356, 660], [356, 626], 14),
      ...bezier([356, 626], [356, 600], [368, 584], [388, 580], 10).slice(1),
    ],
    16, solid(FUR),
  );
  // Tail tip.
  cv.fillPath(ellipsePts(390, 580, 15, 13, -30), solid(CREAM));

  // ---- Floppy ears (drawn first so the head overlaps their roots) --------
  // Left ear: long, drooping over the boot's left rim.
  const leftEar: Pt[] = [
    ...bezier([428, 392], [392, 400], [368, 436], [362, 486], 16),
    ...bezier([362, 486], [358, 530], [366, 566], [392, 584], 12).slice(1),
    ...bezier([392, 584], [412, 596], [428, 580], [432, 548], 10).slice(1),
    ...bezier([432, 548], [438, 496], [442, 440], [452, 408], 12).slice(1),
    [428, 392],
  ];
  cv.fillPath(
    leftEar,
    linear(360, 392, 452, 584, [
      [0, FUR_DARK],
      [1, FUR_DEEP],
    ]),
  );
  // Inner-ear shadow + fur strokes.
  cv.fillPath(
    [
      ...bezier([408, 420], [392, 440], [384, 480], [386, 530], 12),
      ...bezier([386, 530], [388, 556], [402, 566], [412, 548], 8).slice(1),
      ...bezier([412, 548], [416, 500], [420, 456], [428, 428], 10).slice(1),
    ],
    solid(rgba(150, 84, 28, 110)),
  );
  cv.stroke([[392, 470], [384, 520], [388, 556]], 4, solid(rgba(150, 84, 28, 140)));
  cv.stroke([[414, 460], [410, 516], [414, 560]], 4, solid(rgba(150, 84, 28, 120)));

  // Right ear: mirrored, drooping over the right rim.
  const rightEar: Pt[] = [
    ...bezier([596, 392], [632, 400], [656, 436], [662, 486], 16),
    ...bezier([662, 486], [666, 530], [658, 566], [632, 584], 12).slice(1),
    ...bezier([632, 584], [612, 596], [596, 580], [592, 548], 10).slice(1),
    ...bezier([592, 548], [586, 496], [582, 440], [572, 408], 12).slice(1),
    [596, 392],
  ];
  cv.fillPath(
    rightEar,
    linear(664, 392, 572, 584, [
      [0, FUR_DARK],
      [1, FUR_DEEP],
    ]),
  );
  cv.fillPath(
    [
      ...bezier([616, 420], [632, 440], [640, 480], [638, 530], 12),
      ...bezier([638, 530], [636, 556], [622, 566], [612, 548], 8).slice(1),
      ...bezier([612, 548], [608, 500], [604, 456], [596, 428], 10).slice(1),
    ],
    solid(rgba(150, 84, 28, 110)),
  );
  cv.stroke([[632, 470], [640, 520], [636, 556]], 4, solid(rgba(150, 84, 28, 140)));
  cv.stroke([[610, 460], [614, 516], [610, 560]], 4, solid(rgba(150, 84, 28, 120)));

  // ---- Head: one big round sleepy face, tilted a touch to the left -------
  cv.fillPath(
    ellipsePts(512, 468, 118, 106, -4),
    linear(400, 360, 624, 576, [
      [0, rgba(247, 203, 138)],
      [0.55, FUR],
      [1, FUR_DARK],
    ]),
  );

  // Cowlick on top of the head.
  cv.stroke([[500, 366], [492, 348], [482, 338]], 8, solid(FUR_DARK));
  cv.stroke([[516, 364], [520, 344], [530, 332]], 8, solid(FUR_DARK));
  cv.stroke([[508, 366], [508, 346], [510, 332]], 7, solid(FUR_DARK));

  // ---- Muzzle: cream patch, nose, mouth ----------------------------------
  cv.fillPath(ellipsePts(512, 528, 66, 46, -2), solid(CREAM));
  // Shading under the muzzle where it meets the chin.
  cv.fillPath(ellipsePts(512, 556, 52, 14, -2), solid(rgba(217, 144, 63, 90)));

  // Nose: big, shiny, dark — the puppy's little heart-shaped button.
  const nose: Pt[] = [
    ...bezier([480, 496], [486, 478], [500, 472], [512, 472], 10),
    ...bezier([512, 472], [524, 472], [538, 478], [544, 496], 10).slice(1),
    ...bezier([544, 496], [540, 512], [526, 522], [512, 524], 10).slice(1),
    ...bezier([512, 524], [498, 522], [484, 512], [480, 496], 10).slice(1),
  ];
  cv.fillPath(nose, solid(NOSE));
  // Nose shine: two white glints.
  cv.fillPath(ellipsePts(498, 488, 9, 6, -25), solid(rgba(255, 255, 255, 235)));
  cv.fillPath(ellipsePts(522, 494, 5, 4, -15), solid(rgba(255, 255, 255, 160)));
  // Philtrum + mouth: a tiny sleepy "w".
  cv.stroke([[512, 524], [512, 534]], 5, solid(NOSE));
  cv.stroke(
    [
      ...quad([512, 534], [500, 548], [488, 540], 12),
      ...quad([512, 534], [524, 548], [536, 540], 12).slice(1),
    ],
    5, solid(NOSE),
  );

  // ---- Closed happy eyes + lashes ----------------------------------------
  // Left eye: a content downward curve, lashes fanning out.
  cv.stroke(arcPts(448, 452, 26, 20, 15, 165, 20), 7, solid(EYE));
  cv.stroke([[428, 440], [418, 430]], 5, solid(EYE));
  cv.stroke([[436, 434], [430, 420]], 5, solid(EYE));
  cv.stroke([[444, 432], [442, 418]], 5, solid(EYE));
  // Right eye.
  cv.stroke(arcPts(576, 452, 26, 20, 15, 165, 20), 7, solid(EYE));
  cv.stroke([[596, 440], [606, 430]], 5, solid(EYE));
  cv.stroke([[588, 434], [594, 420]], 5, solid(EYE));
  cv.stroke([[580, 432], [582, 418]], 5, solid(EYE));
  // Sleepy eyebrows, raised in a dream.
  cv.stroke(arcPts(448, 428, 24, 12, 195, 345, 14), 5, solid(rgba(185, 111, 42, 200)));
  cv.stroke(arcPts(576, 428, 24, 12, 195, 345, 14), 5, solid(rgba(185, 111, 42, 200)));

  // ---- Blush cheeks + freckles -------------------------------------------
  cv.fillPath(ellipsePts(414, 506, 26, 16, -8), solid(BLUSH));
  cv.fillPath(ellipsePts(610, 506, 26, 16, 8), solid(BLUSH));
  for (const [fx, fy] of [[472, 540], [486, 548], [552, 540], [538, 548]] as Pt[]) {
    cv.fillPath(ellipsePts(fx, fy, 2.5, 2.5), solid(rgba(120, 70, 40, 130)));
  }

  // ---- Tiny paws draped over the boot's rim -------------------------------
  // Left paw.
  cv.fillPath(ellipsePts(446, 596, 40, 26, -12), solid(CREAM));
  cv.fillPath(ellipsePts(446, 596, 40, 26, -12), solid(rgba(243, 192, 120, 70)));
  cv.stroke([[432, 584], [428, 602]], 4, solid(rgba(185, 111, 42, 170)));
  cv.stroke([[446, 580], [446, 600]], 4, solid(rgba(185, 111, 42, 170)));
  cv.stroke([[460, 584], [464, 602]], 4, solid(rgba(185, 111, 42, 170)));
  // Right paw.
  cv.fillPath(ellipsePts(584, 596, 40, 26, 12), solid(CREAM));
  cv.fillPath(ellipsePts(584, 596, 40, 26, 12), solid(rgba(243, 192, 120, 70)));
  cv.stroke([[570, 584], [566, 602]], 4, solid(rgba(185, 111, 42, 170)));
  cv.stroke([[584, 580], [584, 600]], 4, solid(rgba(185, 111, 42, 170)));
  cv.stroke([[598, 584], [602, 602]], 4, solid(rgba(185, 111, 42, 170)));
  // Pink toe beans peeking under each paw.
  cv.fillPath(ellipsePts(446, 618, 10, 6), solid(rgba(255, 150, 170, 200)));
  cv.fillPath(ellipsePts(584, 618, 10, 6), solid(rgba(255, 150, 170, 200)));

  // ---- Fur texture: short strokes along the head's edge ------------------
  const furStrokes: Array<[Pt, Pt]> = [
    [[404, 420], [392, 408]], [[398, 460], [384, 452]], [[404, 500], [390, 496]],
    [[620, 420], [632, 408]], [[626, 460], [640, 452]], [[620, 500], [634, 496]],
    [[452, 372], [446, 356]], [[512, 362], [512, 346]], [[572, 372], [578, 356]],
  ];
  for (const [a, b] of furStrokes) {
    cv.stroke([a, b], 5, solid(rgba(217, 144, 63, 150)));
  }
}
// ---------------------------------------------------------------------------
// Finishing details — the butterfly, the meadow, floating hearts.
// ---------------------------------------------------------------------------

function drawButterfly(cv: Canvas, cx: number, cy: number, s: number): void {
  // A tiny yellow butterfly asleep on the puppy's nose, wings half-open.
  const wing = (mirror: number): Pt[] => [
    ...bezier(
      [cx, cy - 4 * s], [cx + 16 * s * mirror, cy - 26 * s],
      [cx + 34 * s * mirror, cy - 18 * s], [cx + 26 * s * mirror, cy + 2 * s], 14,
    ),
    ...bezier(
      [cx + 26 * s * mirror, cy + 2 * s], [cx + 30 * s * mirror, cy + 12 * s],
      [cx + 16 * s * mirror, cy + 16 * s], [cx, cy + 6 * s], 12,
    ).slice(1),
    [cx, cy - 4 * s],
  ];
  // Wing fills: sunny yellow with a soft orange edge.
  cv.fillPath(wing(-1), linear(cx - 34 * s, cy - 26 * s, cx, cy + 16 * s, [
    [0, rgba(255, 236, 120)],
    [1, rgba(255, 190, 60)],
  ]));
  cv.fillPath(wing(1), linear(cx + 34 * s, cy - 26 * s, cx, cy + 16 * s, [
    [0, rgba(255, 236, 120)],
    [1, rgba(255, 190, 60)],
  ]));
  // Wing outlines + spots.
  cv.stroke(wing(-1), 3, solid(rgba(90, 50, 38, 220)));
  cv.stroke(wing(1), 3, solid(rgba(90, 50, 38, 220)));
  cv.fillPath(ellipsePts(cx - 15 * s, cy - 10 * s, 4 * s, 5 * s, -20), solid(rgba(255, 255, 255, 200)));
  cv.fillPath(ellipsePts(cx + 15 * s, cy - 10 * s, 4 * s, 5 * s, 20), solid(rgba(255, 255, 255, 200)));
  // Body + antennae.
  cv.fillPath(ellipsePts(cx, cy, 3.5 * s, 9 * s), solid(rgba(74, 44, 30)));
  cv.stroke([[cx - 2 * s, cy - 8 * s], [cx - 8 * s, cy - 18 * s]], 2.5, solid(rgba(74, 44, 30)));
  cv.stroke([[cx + 2 * s, cy - 8 * s], [cx + 8 * s, cy - 18 * s]], 2.5, solid(rgba(74, 44, 30)));
  cv.fillPath(ellipsePts(cx - 8 * s, cy - 18 * s, 2.5 * s, 2.5 * s), solid(rgba(74, 44, 30)));
  cv.fillPath(ellipsePts(cx + 8 * s, cy - 18 * s, 2.5 * s, 2.5 * s), solid(rgba(74, 44, 30)));
}

function drawDaisy(cv: Canvas, cx: number, cy: number, s: number): void {
  // Eight white petals around a sunny centre.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const px = cx + Math.cos(a) * 11 * s;
    const py = cy + Math.sin(a) * 11 * s;
    cv.fillPath(ellipsePts(px, py, 8 * s, 5 * s, (a * 180) / Math.PI), solid(rgba(255, 255, 255)));
  }
  cv.fillPath(ellipsePts(cx, cy, 7 * s, 7 * s), solid(rgba(255, 205, 60)));
  cv.fillPath(ellipsePts(cx - 2 * s, cy - 2 * s, 2.5 * s, 2.5 * s), solid(rgba(255, 236, 150)));
}

function drawHeart(cv: Canvas, cx: number, cy: number, s: number, paint: Paint): void {
  const top: Pt[] = [
    ...bezier([cx, cy + 12 * s], [cx - 18 * s, cy - 2 * s], [cx - 12 * s, cy - 14 * s], [cx, cy - 6 * s], 12),
    ...bezier([cx, cy - 6 * s], [cx + 12 * s, cy - 14 * s], [cx + 18 * s, cy - 2 * s], [cx, cy + 12 * s], 12).slice(1),
  ];
  cv.fillPath(top, paint);
}

function drawDetails(cv: Canvas): void {
  // The butterfly, resting on the very tip of the nose.
  drawButterfly(cv, 512, 482, 0.9);

  // Daisies in the grass.
  drawDaisy(cv, 178, 906, 1.0);
  drawDaisy(cv, 852, 924, 0.9);
  drawDaisy(cv, 296, 962, 0.8);
  drawDaisy(cv, 716, 968, 0.85);
  drawDaisy(cv, 928, 856, 0.7);
  drawDaisy(cv, 96, 862, 0.7);

  // Grass tufts: little three-blade fans.
  const tuft = (x: number, y: number, s: number): void => {
    cv.stroke([[x, y], [x - 8 * s, y - 18 * s]], 4, solid(GRASS_DARK));
    cv.stroke([[x, y], [x, y - 22 * s]], 4, solid(GRASS_DARK));
    cv.stroke([[x, y], [x + 8 * s, y - 18 * s]], 4, solid(GRASS_DARK));
  };
  tuft(120, 950, 1.0);
  tuft(250, 990, 1.1);
  tuft(420, 985, 0.9);
  tuft(620, 990, 1.0);
  tuft(790, 985, 0.9);
  tuft(940, 960, 1.0);
  tuft(60, 920, 0.8);
  tuft(970, 905, 0.85);

  // Floating hearts — the whole meadow is in love with this puppy.
  drawHeart(cv, 742, 262, 1.0, solid(HEART));
  drawHeart(cv, 812, 178, 0.75, solid(withAlpha(HEART, 180)));
  drawHeart(cv, 668, 330, 0.6, solid(withAlpha(HEART, 160)));
  drawHeart(cv, 268, 330, 0.55, solid(withAlpha(HEART, 150)));
  drawHeart(cv, 330, 140, 0.45, solid(withAlpha(HEART, 140)));

  // Sparkles around the puppy's head.
  const sparkle = (cx: number, cy: number, s: number): void => {
    const pts: Pt[] = [
      [cx, cy - 14 * s], [cx + 3.5 * s, cy - 3.5 * s],
      [cx + 14 * s, cy], [cx + 3.5 * s, cy + 3.5 * s],
      [cx, cy + 14 * s], [cx - 3.5 * s, cy + 3.5 * s],
      [cx - 14 * s, cy], [cx - 3.5 * s, cy - 3.5 * s],
    ];
    cv.fillPath(pts, solid(rgba(255, 255, 255, 230)));
  };
  sparkle(700, 420, 1.0);
  sparkle(330, 430, 0.8);
  sparkle(640, 330, 0.6);
  sparkle(392, 330, 0.6);
  sparkle(760, 520, 0.7);

  // Warm vignette: soft pink at the corners, focus stays on the puppy.
  const vig = new Canvas(W, H);
  vig.fillPath(
    [[0, 0], [W, 0], [W, H], [0, H]],
    radial(512, 500, 380, 760, [
      [0, rgba(255, 180, 200, 0)],
      [1, rgba(255, 150, 180, 70)],
    ]),
  );
  cv.drawImage(vig, 0, 0);
}

// ---------------------------------------------------------------------------
// PNG encoding (deterministic, stdlib zlib)
// ---------------------------------------------------------------------------

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}

function encodePNG(cv: Canvas): Buffer {
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    const rowOut = y * (W * 4 + 1);
    raw[rowOut] = 0; // filter: none
    Buffer.from(cv.data.buffer, cv.data.byteOffset + y * W * 4, W * 4).copy(raw, rowOut + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outDir, { recursive: true });

  const cv = new Canvas(W, H);
  drawBackground(cv);
  drawBoot(cv);
  drawPuppy(cv);
  drawDetails(cv);

  const png = encodePNG(cv);
  const outPath = `${outDir}/entry.png`;
  writeFileSync(outPath, png);

  // Self-checks: the gate the sealed scorer runs.
  if (png.length > MAX_BYTES) {
    throw new Error(`entry.png is ${png.length} bytes, over the 1 MiB gate`);
  }
  if (png[0] !== 0x89 || png[1] !== 0x50 || png[2] !== 0x4e || png[3] !== 0x47) {
    throw new Error("entry.png is not a PNG");
  }
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  if (w > 1024 || h > 1024) {
    throw new Error(`entry.png is ${w}x${h}, over the 1024x1024 gate`);
  }
  const sha = createHash("sha256").update(png).digest("hex");
  console.log(`wrote ${outPath}`);
  console.log(`size: ${png.length} bytes, dimensions: ${w}x${h}, sha256: ${sha}`);
}

main();
