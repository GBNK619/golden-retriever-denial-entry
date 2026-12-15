// THE CUSHION STARTED IT. — a golden retriever denying everything.
// Self-contained Node program: own rasterizer + own PNG encoder, no deps.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const W = 1024;
const H = 1024;

// ---------- deterministic PRNG (mulberry32) ----------
let seed = 0x9e3779b9;
function rand(): number {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function rr(a: number, b: number): number {
  return a + rand() * (b - a);
}

// ---------- palette ----------
type RGB = [number, number, number];
const INK: RGB = [43, 33, 24];
const CREAM: RGB = [246, 234, 210];
const WALL: RGB = [247, 236, 214];
const FLOOR: RGB = [222, 190, 150];
const FLOOR_D: RGB = [201, 166, 124];
const TEAL: RGB = [31, 122, 114];
const TEAL_D: RGB = [20, 79, 74];
const TEAL_L: RGB = [72, 160, 150];
const TEAL_XL: RGB = [126, 199, 188];
const HOLE: RGB = [18, 38, 36];
const FLUFF: RGB = [255, 253, 247];
const FLUFF_S: RGB = [216, 226, 232];
const FLUFF_O: RGB = [150, 168, 178];
const GOLD: RGB = [232, 168, 62];
const GOLD_L: RGB = [242, 188, 90];
const GOLD_D: RGB = [196, 126, 38];
const EAR: RGB = [176, 106, 32];
const CHEST: RGB = [250, 232, 196];
const MUZZLE: RGB = [252, 240, 214];
const NOSE: RGB = [36, 26, 22];
const PINK: RGB = [226, 140, 140];
const BAND: RGB = [43, 33, 24];
const PAPER: RGB = [252, 246, 230];

// ---------- canvas ----------
const px = new Uint8ClampedArray(W * H * 4);

function blend(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 4;
  const ia = 1 - a;
  px[i] = c[0] * a + px[i] * ia;
  px[i + 1] = c[1] * a + px[i + 1] * ia;
  px[i + 2] = c[2] * a + px[i + 2] * ia;
  px[i + 3] = 255;
}

function fillAll(c: RGB): void {
  for (let i = 0; i < W * H; i++) {
    px[i * 4] = c[0];
    px[i * 4 + 1] = c[1];
    px[i * 4 + 2] = c[2];
    px[i * 4 + 3] = 255;
  }
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB, a = 1): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W - 1, Math.ceil(x + w));
  const y1 = Math.min(H - 1, Math.ceil(y + h));
  for (let yy = y0; yy <= y1; yy++)
    for (let xx = x0; xx <= x1; xx++) blend(xx, yy, c, a);
}

// Ellipse with a 1.5px distance-based soft edge.
function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  const x0 = Math.max(0, Math.floor(cx - rx - 2));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx + 2));
  const y0 = Math.max(0, Math.floor(cy - ry - 2));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry + 2));
  const edge = 1.5 / Math.min(rx, ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 1 - edge) blend(x, y, c, a);
      else if (d < 1 + edge) blend(x, y, c, a * (1 - (d - (1 - edge)) / (2 * edge)));
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  fillEllipse(cx, cy, r, r, c, a);
}

// Ellipse ring (outline), width in px.
function strokeEllipse(
  cx: number, cy: number, rx: number, ry: number,
  width: number, c: RGB, a = 1,
  a0 = 0, a1 = Math.PI * 2,
): void {
  const pad = width + 2;
  const x0 = Math.max(0, Math.floor(cx - rx - pad));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx + pad));
  const y0 = Math.max(0, Math.floor(cy - ry - pad));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry + pad));
  const half = width / 2 / Math.min(rx, ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const d = Math.sqrt(dx * dx + dy * dy);
      const off = Math.abs(d - 1);
      if (off > half + 0.02) continue;
      if (a0 !== 0 || a1 !== Math.PI * 2) {
        let ang = Math.atan2(dy, dx);
        if (ang < 0) ang += Math.PI * 2;
        let s = a0;
        let e = a1;
        if (s < 0) s += Math.PI * 2;
        if (e < 0) e += Math.PI * 2;
        const inside = s <= e ? ang >= s && ang <= e : ang >= s || ang <= e;
        if (!inside) continue;
      }
      const cov = off <= half ? 1 : Math.max(0, 1 - (off - half) / 0.02);
      blend(x, y, c, a * cov);
    }
  }
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number, width: number, c: RGB, a = 1): void {
  strokeEllipse(cx, cy, r, r, width, c, a, a0, a1);
}

function fillRoundedRect(x: number, y: number, w: number, h: number, r: number, c: RGB, a = 1): void {
  const x0 = Math.max(0, Math.floor(x - 2));
  const x1 = Math.min(W - 1, Math.ceil(x + w + 2));
  const y0 = Math.max(0, Math.floor(y - 2));
  const y1 = Math.min(H - 1, Math.ceil(y + h + 2));
  for (let yy = y0; yy <= y1; yy++) {
    for (let xx = x0; xx <= x1; xx++) {
      const qx = Math.max(x + r - xx, 0, xx - (x + w - r));
      const qy = Math.max(y + r - yy, 0, yy - (y + h - r));
      const d = Math.sqrt(qx * qx + qy * qy);
      if (d < r - 0.75) blend(xx, yy, c, a);
      else if (d < r + 0.75) blend(xx, yy, c, a * (1 - (d - (r - 0.75)) / 1.5));
    }
  }
}

type Pt = [number, number];

function pointInPoly(x: number, y: number, pts: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function fillPolygon(pts: Pt[], c: RGB, a = 1): void {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(W - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(H - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (pointInPoly(x + 0.5, y + 0.5, pts)) blend(x, y, c, a);
}

// Polygon with a dark outline: draw stroked edges over the fill.
function outlinedPolygon(pts: Pt[], fill: RGB, lineW = 7, line: RGB = INK): void {
  fillPolygon(pts, fill);
  polyline(pts, lineW, line, true);
}

function distToSeg(pxx: number, pyy: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((pxx - x1) * dx + (pyy - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const ex = x1 + t * dx - pxx;
  const ey = y1 + t * dy - pyy;
  return Math.sqrt(ex * ex + ey * ey);
}

function thickLine(x1: number, y1: number, x2: number, y2: number, width: number, c: RGB, a = 1): void {
  const pad = width / 2 + 2;
  const bx0 = Math.max(0, Math.floor(Math.min(x1, x2) - pad));
  const bx1 = Math.min(W - 1, Math.ceil(Math.max(x1, x2) + pad));
  const by0 = Math.max(0, Math.floor(Math.min(y1, y2) - pad));
  const by1 = Math.min(H - 1, Math.ceil(Math.max(y1, y2) + pad));
  const half = width / 2;
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const d = distToSeg(x, y, x1, y1, x2, y2);
      if (d < half - 0.75) blend(x, y, c, a);
      else if (d < half + 0.75) blend(x, y, c, a * (1 - (d - (half - 0.75)) / 1.5));
    }
  }
}

function polyline(pts: Pt[], width: number, c: RGB, close = false, a = 1): void {
  const n = close ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    thickLine(x1, y1, x2, y2, width, c, a);
  }
  for (const [x, y] of pts) fillCircle(x, y, width / 2, c, a);
}

// Outlined ellipse: dark rim slightly larger, then fill.
function outlinedEllipse(cx: number, cy: number, rx: number, ry: number, fill: RGB, rim = 6, line: RGB = INK): void {
  fillEllipse(cx, cy, rx + rim, ry + rim, line);
  fillEllipse(cx, cy, rx, ry, fill);
}

function outlinedRoundedRect(x: number, y: number, w: number, h: number, r: number, fill: RGB, rim = 7): void {
  fillRoundedRect(x - rim, y - rim, w + rim * 2, h + rim * 2, r + rim, INK);
  fillRoundedRect(x, y, w, h, r, fill);
}

// One clump of torn cushion stuffing: irregular overlapping flattened
// ellipses of varying size (never a single perfect circle, no highlight
// dot), with grey-blue shading pooled at the bottom of each lobe and a
// few loose fibre strokes so it reads as filling, not soap bubbles.
function fluffPuff(cx: number, cy: number, r: number): void {
  // Deterministic per-clump wobble so neighbouring clumps differ.
  const wob = (n: number): number =>
    0.84 + 0.32 * Math.abs(Math.sin(cx * 0.37 + cy * 0.53 + n * 1.71));
  // [dx, dy, rx, ry] in units of r: a lopsided, slightly flattened cluster.
  const lobes: [number, number, number, number][] = [
    [-0.56, 0.2, 0.6, 0.46],
    [-0.08, -0.26, 0.76, 0.6],
    [0.58, 0.16, 0.56, 0.42],
    [-0.2, 0.3, 0.7, 0.48],
    [0.34, -0.08, 0.5, 0.4],
    [0.06, 0.08, 0.62, 0.5],
  ];
  // Grey-blue shadow mass underneath the whole clump.
  for (let i = 0; i < lobes.length; i++) {
    const [dx, dy, rx, ry] = lobes[i];
    fillEllipse(cx + dx * r, cy + (dy + 0.2) * r, rx * r * wob(i), ry * r, FLUFF_S);
  }
  // Main off-white lobes.
  for (let i = 0; i < lobes.length; i++) {
    const [dx, dy, rx, ry] = lobes[i];
    fillEllipse(cx + dx * r, cy + dy * r, rx * r * wob(i + 10), ry * r * wob(i + 20), FLUFF);
  }
  // Shading pooled at the bottom of each lobe.
  for (let i = 0; i < lobes.length; i++) {
    const [dx, dy, rx, ry] = lobes[i];
    fillEllipse(
      cx + dx * r, cy + (dy + ry * 0.58) * r,
      rx * r * 0.7, ry * r * 0.36, FLUFF_S, 0.7,
    );
  }
  // Partial cool outline only along the undersides of the outer lobes.
  for (const i of [0, 2, 3]) {
    const [dx, dy, rx, ry] = lobes[i];
    strokeEllipse(
      cx + dx * r, cy + dy * r, rx * r * wob(i + 10), ry * r * wob(i + 20),
      3, FLUFF_O, 0.65, Math.PI * 0.12, Math.PI * 0.88,
    );
  }
  // Loose fibre strokes wandering across the clump.
  const fibres: Pt[][] = [
    [[-0.72, 0.02], [-0.34, -0.2], [0.08, -0.06], [0.44, -0.28]],
    [[-0.5, 0.34], [-0.1, 0.14], [0.3, 0.3], [0.68, 0.12]],
    [[-0.24, -0.44], [0.02, -0.18], [-0.06, 0.12], [0.22, 0.36]],
  ];
  for (const f of fibres) {
    polyline(
      f.map(([fx, fy]): Pt => [cx + fx * r, cy + fy * r]),
      Math.max(2.5, r * 0.07), FLUFF_O, false, 0.45,
    );
  }
}

// Visible wreckage at seat level, either side of the dog: dark torn holes
// behind the stuffing pile, jagged teal fabric flaps sticking outward,
// zipper teeth along the inner torn edges, and loose stuffing strands
// trailing out of the holes. Drawn over the seat cushions, under the fluff.
function tornCushionEvidence(): void {
  // Dark torn holes the stuffing burst out of.
  outlinedPolygon(
    [[326, 604], [424, 590], [456, 648], [424, 716], [322, 720], [288, 658]],
    HOLE, 6,
  );
  outlinedPolygon(
    [[698, 604], [600, 590], [568, 648], [600, 716], [702, 720], [736, 658]],
    HOLE, 6,
  );
  // Jagged teal fabric flaps sticking out left and right.
  outlinedPolygon(
    [[398, 620], [302, 582], [332, 632], [236, 620], [308, 668], [248, 708], [360, 710], [408, 664]],
    TEAL_L, 7,
  );
  outlinedPolygon(
    [[626, 620], [722, 582], [692, 632], [788, 620], [716, 668], [776, 708], [664, 710], [616, 664]],
    TEAL_L, 7,
  );
  // Paler inner lining on each flap.
  outlinedPolygon(
    [[386, 634], [326, 612], [344, 646], [292, 642], [340, 676], [372, 690], [392, 660]],
    TEAL_XL, 5,
  );
  outlinedPolygon(
    [[638, 634], [698, 612], [680, 646], [732, 642], [684, 676], [652, 690], [632, 660]],
    TEAL_XL, 5,
  );
  // Zipper teeth marching down each inner torn edge.
  for (let i = 0; i < 8; i++) {
    const ly = 612 + i * 13;
    fillCircle(356 - (i % 2) * 8, ly, 6, [210, 214, 218]);
    strokeEllipse(356 - (i % 2) * 8, ly, 6, 6, 2.5, INK);
    fillCircle(668 + (i % 2) * 8, ly, 6, [210, 214, 218]);
    strokeEllipse(668 + (i % 2) * 8, ly, 6, 6, 2.5, INK);
  }
  // Loose stuffing strands trailing out of the holes onto the seat.
  const strands: Pt[][] = [
    [[368, 656], [318, 686], [334, 722], [290, 750]],
    [[398, 700], [352, 730], [366, 760]],
    [[656, 656], [706, 686], [690, 722], [734, 750]],
    [[626, 700], [672, 730], [658, 760]],
  ];
  for (const s of strands) {
    polyline(s, 11, FLUFF_S);
    polyline(s, 6, FLUFF);
  }
}

// ---------- PNG encoder (CRC32 + zlib deflate) ----------
const CRC_TABLE = (() => {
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
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(width: number, height: number, rgba: Uint8ClampedArray): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // no interlace
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- tiny stroke font (uppercase, unit box, y down) ----------
function arcPts(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 14): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

const GLYPHS: Record<string, Pt[][]> = {
  T: [[[0, 0], [1, 0]], [[0.5, 0], [0.5, 1]]],
  H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
  E: [[[1, 0], [0, 0], [0, 1], [1, 1]], [[0, 0.5], [0.72, 0.5]]],
  // Open C: sweep from the upper-right terminal, over the top, down the
  // left and along the bottom to the lower-right terminal, leaving a wide
  // gap on the right. Short flat horizontal terminals cap both ends.
  C: [
    arcPts(0.52, 0.5, 0.46, 0.5, -0.85, -(Math.PI * 2 - 0.85), 22),
    [[0.8, 0.12], [0.97, 0.12]],
    [[0.8, 0.88], [0.97, 0.88]],
  ],
  U: [[[0, 0], [0, 0.68], ...arcPts(0.5, 0.68, 0.5, 0.32, Math.PI, 0, 12), [1, 0]]],
  S: [[
    [0.92, 0.18], [0.68, 0.02], [0.34, 0.02], [0.1, 0.2], [0.12, 0.4],
    [0.38, 0.52], [0.72, 0.58], [0.92, 0.74], [0.86, 0.94], [0.58, 1],
    [0.24, 0.98], [0.06, 0.84],
  ]],
  I: [[[0.5, 0], [0.5, 1]], [[0.14, 0], [0.86, 0]], [[0.14, 1], [0.86, 1]]],
  O: [arcPts(0.5, 0.5, 0.48, 0.5, 0, Math.PI * 2, 24)],
  N: [[[0, 1], [0, 0], [1, 1], [1, 0]]],
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.23, 0.64], [0.77, 0.64]]],
  R: [
    [[0, 1], [0, 0], [0.58, 0], ...arcPts(0.58, 0.26, 0.34, 0.26, -Math.PI / 2, Math.PI / 2, 10), [0, 0.52]],
    [[0.44, 0.52], [1, 1]],
  ],
  D: [[[0, 1], [0, 0], [0.46, 0], ...arcPts(0.46, 0.5, 0.52, 0.5, -Math.PI / 2, Math.PI / 2, 14), [0, 1]]],
};

function drawCaption(text: string, cy: number): void {
  const charH = 58;
  const charW = 34;
  const gap = 7;
  const total = text.length * (charW + gap) - gap;
  let x = (W - total) / 2;
  const y = cy - charH / 2;
  for (const ch of text) {
    if (ch === ".") {
      fillCircle(x + charW / 2, y + charH - 5, 6, INK);
    } else if (ch !== " ") {
      const strokes = GLYPHS[ch];
      if (strokes) {
        for (const stroke of strokes) {
          const pts: Pt[] = stroke.map(([gx, gy]) => [x + gx * charW, y + gy * charH]);
          polyline(pts, 9.5, INK);
        }
      }
    }
    x += charW + gap;
  }
}

// ---------- scene ----------
function drawScene(): void {
  fillAll(WALL);
  // subtle wall dots
  for (let i = 0; i < 46; i++) {
    fillCircle(rr(20, 1004), rr(18, 700), rr(3, 6), FLOOR, 0.35);
  }
  // floor
  fillRect(0, 742, W, 182, FLOOR);
  thickLine(0, 742, W, 742, 7, INK);
  for (let i = 0; i < 7; i++) {
    thickLine(60 + i * 150, 742, 10 + i * 150, 922, 4, FLOOR_D, 0.7);
  }
  fillEllipse(512, 852, 430, 52, FLOOR_D, 0.55); // rug shadow

  // crooked picture frame, knocked askew by the "accident"
  const frame: Pt[] = [[118, 96], [306, 72], [330, 238], [142, 264]];
  outlinedPolygon(frame, [146, 96, 58], 8);
  const inner: Pt[] = [[140, 112], [290, 92], [310, 222], [160, 244]];
  fillPolygon(inner, [196, 226, 220]);
  fillCircle(258, 128, 24, [244, 190, 84]); // sun in the picture
  fillPolygon([[150, 238], [205, 168], [248, 212], [278, 182], [306, 220]], TEAL);
  // paw print on the wall, right side
  fillEllipse(852, 168, 30, 24, GOLD_D, 0.55);
  for (const [dx, dy] of [[-42, -30], [-14, -44], [16, -44], [44, -28]] as Pt[]) {
    fillEllipse(852 + dx, 168 + dy, 13, 17, GOLD_D, 0.55);
  }

  // ----- sofa -----
  // legs
  for (const lx of [168, 818]) {
    outlinedPolygon([[lx, 792], [lx + 34, 792], [lx + 28, 850], [lx + 6, 850]], [120, 78, 46], 6);
  }
  // backrest
  outlinedRoundedRect(104, 292, 816, 356, 64, TEAL, 8);
  fillRoundedRect(140, 322, 744, 120, 48, TEAL_L, 0.45);
  // backrest buttons
  for (const bx of [238, 512, 786]) {
    for (const by of [392, 512]) {
      if (bx === 512) continue; // hidden behind the king
      fillCircle(bx, by, 13, TEAL_D);
      fillCircle(bx - 4, by - 4, 4, TEAL_XL);
    }
  }
  // intact side seat cushions
  outlinedRoundedRect(196, 596, 196, 116, 30, TEAL_L, 7);
  outlinedRoundedRect(632, 596, 196, 116, 30, TEAL_L, 7);
  thickLine(214, 654, 374, 654, 5, TEAL_D, 0.8);
  thickLine(650, 654, 810, 654, 5, TEAL_D, 0.8);
  // seat base / front rail
  outlinedRoundedRect(150, 690, 724, 116, 34, TEAL, 8);
  fillRoundedRect(180, 712, 664, 34, 16, TEAL_L, 0.5);

  // ----- burst centre cushion -----
  fillEllipse(512, 652, 238, 104, HOLE); // gaping hole
  strokeEllipse(512, 652, 238, 104, 8, INK);
  // torn fabric flaps, jagged
  outlinedPolygon(
    [[356, 612], [268, 566], [312, 626], [238, 636], [318, 676], [262, 716], [368, 700], [392, 648]],
    TEAL_XL, 7,
  );
  outlinedPolygon(
    [[668, 612], [756, 562], [714, 624], [790, 632], [708, 674], [764, 714], [656, 700], [634, 646]],
    TEAL_XL, 7,
  );
  outlinedPolygon(
    [[428, 586], [470, 522], [512, 574], [556, 518], [598, 588], [512, 616]],
    TEAL_L, 7,
  );
  // zipper teeth along the left torn edge
  for (let i = 0; i < 9; i++) {
    const zx = 352 - i * 7;
    const zy = 618 + i * 9;
    fillCircle(zx, zy, 6, [210, 214, 218]);
    strokeEllipse(zx, zy, 6, 6, 2.5, INK);
  }
  // zipper pull dangling
  thickLine(292, 700, 272, 742, 6, INK);
  outlinedEllipse(266, 758, 13, 19, [210, 214, 218], 4);

  // armrests (in front of backrest, behind fluff spill)
  outlinedRoundedRect(66, 452, 148, 330, 56, TEAL, 8);
  outlinedRoundedRect(810, 452, 148, 330, 56, TEAL, 8);
  fillEllipse(140, 500, 52, 34, TEAL_L, 0.7);
  fillEllipse(884, 500, 52, 34, TEAL_L, 0.7);

  // Torn holes, jagged flaps, zipper teeth and strands, over the seat
  // cushions and armrests but behind the stuffing pile and the dog.
  tornCushionEvidence();

  // ----- fluff eruption, back layer -----
  const backPuffs: Pt[] = [
    [300, 640], [368, 606], [660, 606], [728, 642], [262, 700], [766, 700],
    [330, 726], [700, 726], [238, 596], [792, 592], [408, 580], [620, 578],
  ];
  for (const [x, y] of backPuffs) fluffPuff(x + rr(-8, 8), y + rr(-6, 6), rr(38, 58));
  // airborne puffs escaping the scene
  for (const [x, y, r] of [[196, 392, 30], [150, 486, 24], [836, 380, 32], [884, 478, 24], [742, 300, 22], [282, 306, 22]] as [number, number, number][]) {
    fluffPuff(x, y, r);
  }

  // ----- the dog, sitting like a king on the wreckage -----
  // tail curling out right, with wag arcs
  polyline([[648, 716], [742, 716], [806, 668], [822, 612]], 64, INK);
  polyline([[648, 716], [742, 716], [806, 668], [822, 612]], 48, GOLD);
  fillCircle(822, 606, 27, CHEST);
  arc(838, 612, 52, -0.7, 0.9, 7, INK, 0.75);
  arc(838, 612, 82, -0.6, 0.8, 7, INK, 0.5);

  // hind legs splayed
  outlinedEllipse(356, 764, 104, 54, GOLD, 7);
  outlinedEllipse(668, 764, 104, 54, GOLD, 7);
  outlinedEllipse(322, 792, 62, 34, GOLD_L, 6);
  outlinedEllipse(702, 792, 62, 34, GOLD_L, 6);
  for (const tx of [296, 322, 348]) thickLine(tx, 772, tx, 800, 5, INK);
  for (const tx of [676, 702, 728]) thickLine(tx, 772, tx, 800, 5, INK);

  // body + cream chest
  outlinedEllipse(512, 612, 178, 192, GOLD, 8);
  fillEllipse(512, 648, 108, 142, CHEST);
  // chest fur zigzag
  polyline([[452, 560], [482, 596], [512, 562], [542, 596], [572, 560]], 6, GOLD_D, false, 0.8);

  // planted front leg (viewer left), paw firm on the fluff
  thickLine(442, 612, 428, 756, 78, INK);
  thickLine(442, 612, 428, 756, 60, GOLD);
  outlinedEllipse(424, 780, 60, 38, GOLD_L, 6);
  for (const tx of [398, 424, 450]) thickLine(tx, 758, tx, 788, 5, INK);

  // raised front leg (viewer right): the universal "not me" gesture
  thickLine(588, 584, 692, 486, 78, INK);
  thickLine(588, 584, 692, 486, 60, GOLD);
  outlinedEllipse(716, 448, 60, 68, GOLD_L, 7);
  fillEllipse(716, 468, 30, 24, PINK); // main pad
  for (const [dx, dy] of [[-36, -34], [-12, -46], [14, -46], [38, -32]] as Pt[]) {
    fillEllipse(716 + dx, 448 + dy, 12, 15, PINK);
  }
  // gag (c): fluff stuck on the raised paw
  fluffPuff(668, 402, 24);
  fluffPuff(694, 384, 17);

  // ears
  outlinedEllipse(372, 368, 64, 128, EAR, 7);
  outlinedEllipse(652, 368, 64, 128, EAR, 7);
  fillEllipse(380, 386, 34, 88, GOLD_D, 0.8);
  fillEllipse(644, 386, 34, 88, GOLD_D, 0.8);

  // head
  outlinedEllipse(512, 348, 160, 144, GOLD_L, 8);
  fillEllipse(512, 300, 118, 74, [248, 206, 122], 0.8); // forehead light

  // gag (b): fluff tuft perched on his head like a wig
  fluffPuff(468, 214, 34);
  fluffPuff(516, 196, 40);
  fluffPuff(562, 216, 30);

  // muzzle + nose
  outlinedEllipse(512, 420, 90, 64, MUZZLE, 5);
  outlinedEllipse(512, 388, 40, 28, NOSE, 4);
  fillEllipse(498, 378, 13, 8, PAPER, 0.9);
  thickLine(512, 414, 512, 438, 6, INK);
  // smug closed-mouth smile, tilted
  polyline([[462, 440], [496, 458], [540, 456], [566, 436]], 7, INK);
  // gag (a): strand of stuffing hanging from the corner of his mouth
  polyline([[566, 438], [584, 472], [572, 504], [588, 532]], 13, FLUFF_S);
  polyline([[566, 438], [584, 472], [572, 504], [588, 532]], 8, FLUFF);
  fluffPuff(590, 544, 18);

  // side-eye: half-lidded, pupils slid away from the wreckage (viewer left)
  for (const ex of [444, 580]) {
    fillEllipse(ex, 338, 30, 24, PAPER);
    strokeEllipse(ex, 338, 30, 24, 5, INK);
    fillCircle(ex - 13, 342, 12, NOSE); // pupil, looking away
    fillCircle(ex - 17, 337, 4, PAPER);
    // heavy lid covering the top half
    fillEllipse(ex, 320, 32, 17, GOLD_L);
    arc(ex, 338, 30, Math.PI * 1.08, Math.PI * 1.92, 7, INK);
  }
  // one eyebrow raised in innocence, the other flat
  arc(444, 292, 34, Math.PI * 1.15, Math.PI * 1.85, 9, EAR);
  thickLine(548, 300, 614, 294, 9, EAR);
  // blush of total innocence
  fillEllipse(404, 404, 26, 15, PINK, 0.55);
  fillEllipse(620, 404, 26, 15, PINK, 0.55);

  // ----- fluff, front layer: pile under him + spill trail -----
  const frontPuffs: Pt[] = [
    [286, 792], [372, 822], [470, 836], [566, 836], [660, 822], [748, 792],
    [330, 760], [700, 758], [512, 812], [214, 836], [816, 836],
  ];
  for (const [x, y] of frontPuffs) fluffPuff(x + rr(-8, 8), y + rr(-5, 5), rr(34, 52));
  // trail spilling across the floor toward the viewer
  for (const [x, y, r] of [[238, 888, 30], [356, 896, 24], [640, 894, 26], [776, 886, 32], [512, 888, 20]] as [number, number, number][]) {
    fluffPuff(x, y, r);
  }
  // a few stray puffs on the armrests
  fluffPuff(140, 452, 26);
  fluffPuff(884, 452, 26);

  // ----- caption strip -----
  fillRect(0, 922, W, 102, CREAM);
  thickLine(0, 922, W, 922, 8, INK);
  drawCaption("THE CUSHION STARTED IT.", 973);
}

// ---------- main ----------
function main(): void {
  drawScene();
  if (W !== 1024 || H !== 1024) throw new Error("canvas must be exactly 1024x1024");
  const png = encodePNG(W, H, px);
  if (png.length > 1024 * 1024) throw new Error("entry.png exceeds 1 MiB");
  const here = dirname(fileURLToPath(import.meta.url));
  const outDir = process.env.MAKEFUN_OUTPUT_DIR;
  const candidates: string[] = [];
  if (outDir) candidates.push(join(outDir, "entry.png"));
  candidates.push("/output/entry.png");
  candidates.push(join(here, "entry.png"));
  let lastErr: unknown = null;
  for (const target of candidates) {
    try {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, png);
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("could not write entry.png");
}

main();
