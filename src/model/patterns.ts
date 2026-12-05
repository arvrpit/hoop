// The starter patterns, built around the four stitches we have (running, back, satin, French knot).
// Each teaches when to use what: back vs running stitch for lines, satin for small shapes,
// French knots for dots, and splitting big shapes because long satin sags.
import { hexToRgb255, rgb255ToHsl } from './color';
import { pointInPolygon, type Pattern } from './pattern';
import type { Thread, ThreadMaterial, Vec2 } from './types';

const kit = (id: string, name: string, hex: string, material: ThreadMaterial, strands: number): Thread => ({
  id,
  name,
  color: rgb255ToHsl(hexToRgb255(hex)!),
  material,
  strands,
});

/** Rotate by `deg` about the origin, then move by (dx, dy). */
const place = (pts: Vec2[], deg: number, dx = 0, dy = 0): Vec2[] => {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  return pts.map((p) => ({ x: p.x * c - p.y * s + dx, y: p.x * s + p.y * c + dy }));
};

/** A leaf outline from (0,0) to (len,0), pointed at both ends. */
function leaf(len: number, width: number, n = 16): Vec2[] {
  const w = (t: number) => (width / 2) * Math.sin(Math.PI * t);
  const upper = Array.from({ length: n + 1 }, (_, i) => ({ x: (i / n) * len, y: w(i / n) }));
  const lower = Array.from({ length: n - 1 }, (_, i) => {
    const t = (n - 1 - i) / n;
    return { x: t * len, y: -w(t) };
  });
  return [...upper, ...lower];
}

/** A smooth path through `f(t)`, t from 0 to 1. */
const path = (f: (t: number) => Vec2, n = 24): Vec2[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));

/** The part of a polygon between x0 and x1 (Sutherland–Hodgman, two vertical edges). */
function clipX(poly: Vec2[], x0: number, x1: number): Vec2[] {
  const cut = (pts: Vec2[], inside: (p: Vec2) => boolean, x: number) => {
    const out: Vec2[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      if (inside(a)) out.push(a);
      if (inside(a) !== inside(b)) out.push({ x, y: a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x) });
    }
    return out;
  };
  return cut(
    cut(poly, (p) => p.x >= x0, x0),
    (p) => p.x <= x1,
    x1,
  );
}

const linen = rgb255ToHsl([212, 200, 178]);
const white = rgb255ToHsl([238, 233, 222]);

// ---------------------------------------------------------------------------------------------

const leafBase = { x: -16, y: -15 }; // leaf centred near (4, 2), tilted 40°
const leafOutline = place(leaf(52, 26, 18), 40, leafBase.x, leafBase.y);
const firstLeaf: Pattern = {
  id: 'leaf',
  title: 'First leaf',
  blurb: 'A single leaf: learn when a line should be solid and when it can be light.',
  difficulty: 1,
  fabric: 'linen',
  fabricColor: linen,
  hoopDiameterMm: 100,
  threads: [
    kit('t-dark', 'Forest green', '#2f5a2a', 'floss', 2),
    kit('t-light', 'Spring green', '#7aa84e', 'floss', 2),
  ],
  regions: [
    {
      id: 'outline',
      label: 'Leaf outline',
      kind: 'line',
      points: [...leafOutline, leafOutline[0]!],
      threadId: 't-dark',
      best: 'back',
    },
    {
      id: 'vein',
      label: 'Vein',
      kind: 'line',
      points: place(
        path((t) => ({ x: 5 + 42 * t, y: 1.2 * Math.sin(Math.PI * t) }), 16),
        40,
        leafBase.x,
        leafBase.y,
      ),
      threadId: 't-light',
      best: 'running',
      ok: ['back'],
      notes: {
        back: 'Back stitch works, but it makes a heavy, solid vein. Running stitch gives the light, dashed look this one has.',
      },
    },
    {
      id: 'stem',
      label: 'Stem',
      kind: 'line',
      points: place(
        path((t) => ({ x: -13 * t, y: -3.5 * t * t }), 8),
        40,
        leafBase.x,
        leafBase.y,
      ),
      threadId: 't-dark',
      best: 'back',
    },
  ],
  milestones: [
    {
      id: 'm-outline',
      title: 'Outline the leaf',
      lesson:
        'Back stitch makes a solid, unbroken line. Keep stitches about 2–3 mm, a little shorter round the tip.',
      regionIds: ['outline'],
    },
    {
      id: 'm-details',
      title: 'Add the vein and stem',
      lesson:
        'Running stitch leaves small gaps on purpose: right for a light vein. The stem should read as one line, so back stitch again.',
      regionIds: ['vein', 'stem'],
    },
  ],
};

// ---------------------------------------------------------------------------------------------

const stemX = (y: number) => -1 + 1.6 * Math.sin(((y + 40) / 66) * Math.PI);
const lavender: Pattern = {
  id: 'lavender',
  title: 'Lavender sprig',
  blurb: 'A stem, two small leaves and a head of flowers: satin for small shapes, knots for texture.',
  difficulty: 2,
  fabric: 'linen',
  fabricColor: linen,
  hoopDiameterMm: 100,
  threads: [
    kit('t-green', 'Sage green', '#5f7f3e', 'floss', 2),
    kit('t-leaf', 'Leaf green', '#6f8f52', 'floss', 3),
    kit('t-purple', 'Lavender', '#7b5ea7', 'floss', 3),
  ],
  regions: [
    {
      id: 'stem',
      label: 'Stem',
      kind: 'line',
      points: path((t) => ({ x: stemX(-40 + 66 * t), y: -40 + 66 * t }), 14),
      threadId: 't-green',
      best: 'back',
    },
    {
      id: 'leaf-l',
      label: 'Left leaf',
      kind: 'fill',
      points: place(leaf(16, 4.4), 125, stemX(-22) - 0.6, -22),
      threadId: 't-leaf',
      best: 'satin',
      satinAngleDeg: 35,
    },
    {
      id: 'leaf-r',
      label: 'Right leaf',
      kind: 'fill',
      points: place(leaf(15, 4.2), 55, stemX(-14) + 0.6, -14),
      threadId: 't-leaf',
      best: 'satin',
      satinAngleDeg: 145,
    },
    {
      id: 'buds',
      label: 'Flowers',
      kind: 'dots',
      points: [
        ...Array.from({ length: 12 }, (_, i) => {
          const y = -1 + i * 2.6;
          return { x: stemX(y) + (i % 2 ? 1.7 : -1.7), y };
        }),
        { x: stemX(29), y: 29.6 },
      ],
      threadId: 't-purple',
      best: 'knot',
      notes: {
        satin: 'Tiny satin blobs look flat. French knots give lavender its bumpy, beady texture.',
      },
    },
  ],
  milestones: [
    {
      id: 'm-stem',
      title: 'Stitch the stem',
      lesson: 'Back stitch for a solid stem. Follow the curve with short stitches.',
      regionIds: ['stem'],
    },
    {
      id: 'm-leaves',
      title: 'Fill the leaves',
      lesson:
        'Satin fills a small shape smoothly: stitches side by side, straight across the leaf, edge to edge. Three strands make each stitch wide enough to touch the next.',
      regionIds: ['leaf-l', 'leaf-r'],
    },
    {
      id: 'm-flowers',
      title: 'Add the flowers',
      lesson:
        'French knots are raised dots. Use more strands for bigger knots, and give each knot its own hole.',
      regionIds: ['buds'],
    },
  ],
};

// ---------------------------------------------------------------------------------------------

/** Berry outline: a rounded top (y 6 to 14) narrowing to a point at y −18. Widest 31 mm. */
function berry(): Vec2[] {
  const w = (y: number) =>
    y >= 6 ? 15.5 * Math.sqrt(Math.max(0, 1 - ((y - 6) / 8) ** 2)) : 15.5 * ((y + 18) / 24) ** 0.7;
  const ys = Array.from({ length: 33 }, (_, i) => 14 - i); // 14 … −18
  const right = ys.slice(0, -1).map((y) => ({ x: w(y), y }));
  const left = ys
    .slice(1, -1)
    .reverse()
    .map((y) => ({ x: -w(y), y }));
  return [{ x: 0, y: 14 }, ...right.slice(1), { x: 0, y: -18 }, ...left];
}
const berryOutline = berry();
const bands = [-15.5, -7.75, 0, 7.75, 15.5];
const seeds: Vec2[] = [
  { x: -9, y: 8 },
  { x: 0, y: 9 },
  { x: 9, y: 8 },
  { x: -11, y: 2 },
  { x: -4, y: 3 },
  { x: 4, y: 2 },
  { x: 11, y: 3 },
  { x: -7, y: -4 },
  { x: 1, y: -4 },
  { x: 8, y: -5 },
  { x: -3, y: -10 },
  { x: 4, y: -11 },
].filter((p) => pointInPolygon(p, berryOutline));
const bandNames = ['left', 'middle left', 'middle right', 'right'];

const strawberry: Pattern = {
  id: 'strawberry',
  title: 'Strawberry',
  blurb: 'A berry too big for one row of satin: split it into sections, then dot the seeds on top.',
  difficulty: 3,
  fabric: 'cotton',
  fabricColor: white,
  hoopDiameterMm: 100,
  threads: [
    kit('t-red', 'Strawberry red', '#c0303a', 'floss', 3),
    kit('t-leaf', 'Leaf green', '#4f7a3a', 'floss', 2),
    kit('t-seed', 'Lemon', '#f3e04b', 'floss', 2),
  ],
  regions: [
    {
      id: 'outline',
      label: 'Berry outline',
      kind: 'line',
      points: [...berryOutline, berryOutline[0]!],
      threadId: 't-red',
      best: 'back',
    },
    ...bandNames.map((name, i) => ({
      id: `berry-${i + 1}`,
      label: `Berry, ${name}`,
      kind: 'fill' as const,
      points: clipX(berryOutline, bands[i]!, bands[i + 1]!),
      threadId: 't-red',
      best: 'satin' as const,
      satinAngleDeg: 0,
    })),
    ...[150, 112, 68, 30].map((deg, i) => ({
      id: `calyx-${i + 1}`,
      label: `Leaf, ${['far left', 'left', 'right', 'far right'][i]}`,
      kind: 'fill' as const,
      // Each leaf starts 2.5 mm out from the stem top, so neighbours don't overlap.
      points: place(
        leaf(9, 3, 12),
        deg,
        2.5 * Math.cos((deg * Math.PI) / 180),
        15 + 2.5 * Math.sin((deg * Math.PI) / 180),
      ),
      threadId: 't-leaf',
      best: 'satin' as const,
      satinAngleDeg: deg + 90,
    })),
    {
      id: 'stem',
      label: 'Stem',
      kind: 'line',
      points: path((t) => ({ x: 1.2 * t * t, y: 17 + 7 * t }), 6),
      threadId: 't-leaf',
      best: 'back',
    },
    {
      id: 'seeds',
      label: 'Seeds',
      kind: 'dots',
      points: seeds,
      threadId: 't-seed',
      best: 'knot',
    },
  ],
  milestones: [
    {
      id: 'm-outline',
      title: 'Outline the berry',
      lesson:
        'Back stitch the outline first. The satin will cover it, and it gives the edge a crisp, slightly raised line.',
      regionIds: ['outline'],
    },
    {
      id: 'm-berry',
      title: 'Fill the berry, one section at a time',
      lesson:
        'Satin stitches longer than about 8 mm sag and snag, so a big shape is split into sections. Fill each one with stitches side by side, from edge to edge.',
      regionIds: ['berry-1', 'berry-2', 'berry-3', 'berry-4'],
    },
    {
      id: 'm-top',
      title: 'Add the leaves, stem and seeds',
      lesson:
        'Small pointed leaves are quick satin shapes: angle the stitches across each leaf. The seeds are French knots on top of the satin; two strands keep them small.',
      regionIds: ['calyx-1', 'calyx-2', 'calyx-3', 'calyx-4', 'stem', 'seeds'],
    },
  ],
};

export const patterns: Record<string, Pattern> = { leaf: firstLeaf, lavender, strawberry };
