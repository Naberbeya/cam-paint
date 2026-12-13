import { type Point, dist, resample, signedArea } from './geometry';
import type { Shape } from './recognize';

const ARROW_BARB = 28 * (Math.PI / 180);

export function arrowBarbs(a: Point, b: Point, head: number): [Point, Point] {
  const len = dist(a, b) || 1;
  const ux = (a.x - b.x) / len, uy = (a.y - b.y) / len;
  const at = (s: number) => ({
    x: b.x + (ux * Math.cos(s) - uy * Math.sin(s)) * head,
    y: b.y + (ux * Math.sin(s) + uy * Math.cos(s)) * head,
  });
  return [at(ARROW_BARB), at(-ARROW_BARB)];
}

/** Kusursuz şeklin yolunu tuvale çizer (stroke çağıran tarafta). */
export function traceShape(ctx: CanvasRenderingContext2D, s: Shape) {
  ctx.beginPath();
  switch (s.kind) {
    case 'line':
      ctx.moveTo(s.a.x, s.a.y); ctx.lineTo(s.b.x, s.b.y);
      break;
    case 'arrow': {
      const [l, r] = arrowBarbs(s.a, s.b, s.head);
      ctx.moveTo(s.a.x, s.a.y); ctx.lineTo(s.b.x, s.b.y);
      ctx.moveTo(l.x, l.y); ctx.lineTo(s.b.x, s.b.y); ctx.lineTo(r.x, r.y);
      break;
    }
    case 'circle':
      ctx.arc(s.c.x, s.c.y, s.r, 0, Math.PI * 2);
      break;
    case 'ellipse':
      ctx.ellipse(s.c.x, s.c.y, s.rx, s.ry, s.rot, 0, Math.PI * 2);
      break;
    default:
      s.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
  }
}

/** Şeklin çevresini ham vuruşla aynı başlangıç ve yönde n noktaya örnekler. */
export function shapeOutline(s: Shape, n: number, raw: Point[]): Point[] {
  const start = raw[0];
  switch (s.kind) {
    case 'line': {
      const [a, b] = dist(start, s.a) <= dist(start, s.b) ? [s.a, s.b] : [s.b, s.a];
      return resample([a, b], n);
    }
    case 'arrow': {
      const [l, r] = arrowBarbs(s.a, s.b, s.head);
      return resample([s.a, s.b, l, s.b, r], n);
    }
    case 'circle':
    case 'ellipse': {
      const rx = s.kind === 'circle' ? s.r : s.rx;
      const ry = s.kind === 'circle' ? s.r : s.ry;
      const rot = s.kind === 'circle' ? 0 : s.rot;
      const at = (t: number) => ({
        x: s.c.x + rx * Math.cos(t) * Math.cos(rot) - ry * Math.sin(t) * Math.sin(rot),
        y: s.c.y + rx * Math.cos(t) * Math.sin(rot) + ry * Math.sin(t) * Math.cos(rot),
      });
      const ring = Array.from({ length: 256 }, (_, i) => at((i / 256) * Math.PI * 2));
      return alignedLoop(ring, n, raw);
    }
    default:
      return alignedLoop(s.pts, n, raw);
  }
}

function alignedLoop(poly: Point[], n: number, raw: Point[]): Point[] {
  let ring = poly.slice();
  if (Math.sign(signedArea(ring)) !== Math.sign(signedArea(raw))) ring.reverse();
  const dense = resample([...ring, ring[0]], 512).slice(0, -1);
  let k = 0;
  dense.forEach((p, i) => { if (dist(p, raw[0]) < dist(dense[k], raw[0])) k = i; });
  ring = [...dense.slice(k), ...dense.slice(0, k)];
  return resample([...ring, ring[0]], n);
}

export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

export function lerpPoints(a: Point[], b: Point[], t: number): Point[] {
  return a.map((p, i) => ({ x: p.x + (b[i].x - p.x) * t, y: p.y + (b[i].y - p.y) * t }));
}

export function shapeBounds(s: Shape) {
  switch (s.kind) {
    case 'line':
      return pointsBounds([s.a, s.b]);
    case 'arrow':
      return pointsBounds([s.a, s.b, ...arrowBarbs(s.a, s.b, s.head)]);
    case 'circle':
      return { x: s.c.x - s.r, y: s.c.y - s.r, w: s.r * 2, h: s.r * 2 };
    case 'ellipse': {
      const r = Math.max(s.rx, s.ry);
      return { x: s.c.x - r, y: s.c.y - r, w: r * 2, h: r * 2 };
    }
    default:
      return pointsBounds(s.pts);
  }
}

export function pointsBounds(pts: Point[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
