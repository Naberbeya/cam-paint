import {
  type Point, bbox, centroid, cornerAngle, dist, distToPolygon, pathLength, pca, pointSegDist,
  rdp, resample, rotate, selfIntersects, signedArea,
} from './geometry';

export type Shape =
  | { kind: 'line'; a: Point; b: Point }
  | { kind: 'arrow'; a: Point; b: Point; head: number }
  | { kind: 'circle'; c: Point; r: number }
  | { kind: 'ellipse'; c: Point; rx: number; ry: number; rot: number }
  | { kind: 'rect' | 'triangle' | 'polygon'; pts: Point[] };

export type ShapeKind = Shape['kind'];

export type Recognition = { shape: Shape; confidence: number };

/** Tüm eşikler tek yerde. Oranlar şeklin köşegenine ya da yol uzunluğuna göredir. */
export const CONFIG = {
  samples: 64,
  minLength: 24,          // px; daha kısa vuruş tanınmaz
  lineStraightness: 0.95, // uç mesafe / yol uzunluğu
  lineMaxDev: 0.06,       // en büyük sapma / uç mesafe
  angleSnapDeg: 4,        // 0/45/90°'ye yapışma toleransı
  closeGapRatio: 0.15,    // kapalı sayılmak için uç boşluğu / çevre
  circleCV: 0.12,         // yarıçap varyasyon katsayısı
  circleAspect: 1.2,      // eksen oranı bunun altındaysa daire
  ellipseErr: 0.075,      // ortalama normalize radyal hata
  ellipseAxisSnapDeg: 8,
  rdpEpsRatio: 0.07,      // köşe bulma toleransı / köşegen
  polyMeanErr: 0.03,      // çokgene ortalama uzaklık / köşegen
  polyMaxErr: 0.085,
  collinearDeg: 155,      // bundan geniş köşe düz sayılır
  rectAngleTol: 22,       // dik açıdan sapma
  rectAxisSnapDeg: 6,
  maxPolyVertices: 8,
  arrowBarbRatio: 0.5,    // ok ucu kolu / gövde
  minConfidence: 0.15,
};

export type Config = typeof CONFIG;

const DEG = Math.PI / 180;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const conf = (err: number, limit: number) => clamp01(1 - err / limit);

export function recognize(raw: Point[], cfg: Config = CONFIG): Recognition | null {
  if (raw.length < 4) return null;
  const pts = resample(raw, cfg.samples);
  const L = pathLength(pts);
  if (L < cfg.minLength) return null;

  const result = tryLine(pts, L, cfg) ?? tryArrow(pts, L, cfg) ?? tryClosed(pts, cfg);
  if (!result || result.confidence < cfg.minConfidence) return null;
  return result;
}

function tryLine(pts: Point[], L: number, cfg: Config): Recognition | null {
  const a = pts[0], b = pts[pts.length - 1];
  const chord = dist(a, b);
  if (chord / L < cfg.lineStraightness) return null;
  let maxDev = 0;
  for (const p of pts) maxDev = Math.max(maxDev, pointSegDist(p, a, b));
  const dev = maxDev / chord;
  if (dev > cfg.lineMaxDev) return null;

  // 0/45/90° yakınsa açıyı kilitle; orta nokta sabit kalır.
  let ang = Math.atan2(b.y - a.y, b.x - a.x);
  const snapped = Math.round(ang / (45 * DEG)) * 45 * DEG;
  if (Math.abs(ang - snapped) <= cfg.angleSnapDeg * DEG) ang = snapped;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const h = chord / 2;
  const dx = Math.cos(ang) * h, dy = Math.sin(ang) * h;
  return {
    shape: { kind: 'line', a: { x: mid.x - dx, y: mid.y - dy }, b: { x: mid.x + dx, y: mid.y + dy } },
    confidence: Math.min(conf(dev, cfg.lineMaxDev), conf(1 - chord / L, 1 - cfg.lineStraightness) * 0.5 + 0.5),
  };
}

/** Tek vuruşla ok: gövde A→B, sonra B çevresinde iki kısa kol (A,B,C,D ya da A,B,C,B',D). */
function tryArrow(pts: Point[], L: number, cfg: Config): Recognition | null {
  const v = rdp(pts, 0.04 * L);
  if (v.length !== 4 && v.length !== 5) return null;
  const A = v[0], B = v[1];
  const shaft = dist(A, B);
  if (shaft < 0.4 * L) return null;
  const rest = v.slice(1);
  for (let i = 1; i < rest.length; i++) {
    if (dist(rest[i - 1], rest[i]) > cfg.arrowBarbRatio * shaft * 1.6) return null;
  }
  let barbs: Point[];
  if (v.length === 5) {
    if (dist(v[3], B) > 0.2 * shaft) return null;
    barbs = [v[2], v[4]];
  } else {
    if (pointSegDist(B, v[2], v[3]) > 0.2 * shaft) return null;
    barbs = [v[2], v[3]];
  }
  // Kollar gövdenin iki yanında ve geriye bakmalı.
  const side = (p: Point) => Math.sign((B.x - A.x) * (p.y - A.y) - (B.y - A.y) * (p.x - A.x));
  if (side(barbs[0]) * side(barbs[1]) >= 0) return null;
  for (const c of barbs) {
    const ang = cornerAngle(A, B, c);
    if (ang > 75 || ang < 8) return null;
    if (dist(B, c) > cfg.arrowBarbRatio * shaft) return null;
  }
  const head = (dist(B, barbs[0]) + dist(B, barbs[1])) / 2;
  return { shape: { kind: 'arrow', a: A, b: B, head }, confidence: 0.8 };
}

function tryClosed(pts: Point[], cfg: Config): Recognition | null {
  // Kapanış: son %40'taki en yakın nokta başlangıca yeterince yakın mı? Taşan kısım kırpılır.
  const n = pts.length;
  let gap = Infinity, cut = n - 1;
  for (let i = Math.floor(n * 0.6); i < n; i++) {
    const d = dist(pts[0], pts[i]);
    if (d < gap) { gap = d; cut = i; }
  }
  const perimeter = pathLength(pts.slice(0, cut + 1)) + gap;
  if (gap > cfg.closeGapRatio * perimeter) return null;

  const loop = resample([...pts.slice(0, cut + 1), pts[0]], cfg.samples + 1).slice(0, -1);
  const box = bbox(loop);
  const diag = Math.hypot(box.w, box.h);
  if (diag < 16) return null;

  const verts = closedVertices(loop, cfg.rdpEpsRatio * diag, cfg);
  let meanErr = 0, maxErr = 0;
  for (const p of loop) {
    const d = distToPolygon(p, verts) / diag;
    meanErr += d; maxErr = Math.max(maxErr, d);
  }
  meanErr /= loop.length;
  const polyOk = verts.length >= 3 && meanErr < cfg.polyMeanErr && maxErr < cfg.polyMaxErr && !selfIntersects(verts);
  const polyConf = conf(meanErr, cfg.polyMeanErr);

  if (polyOk && verts.length === 3) {
    return { shape: { kind: 'triangle', pts: verts }, confidence: polyConf };
  }
  if (polyOk && verts.length === 4) {
    const rightAngles = verts.every((_, i) =>
      Math.abs(cornerAngle(verts[(i + 3) % 4], verts[i], verts[(i + 1) % 4]) - 90) < cfg.rectAngleTol);
    if (rightAngles) return { shape: { kind: 'rect', pts: regularRect(verts, cfg) }, confidence: polyConf };
    return { shape: { kind: 'polygon', pts: verts }, confidence: polyConf };
  }

  const ell = fitEllipse(loop);
  if (ell.err < cfg.ellipseErr) {
    const c = centroid(loop);
    const radii = loop.map((p) => dist(p, c));
    const mean = radii.reduce((s, r) => s + r, 0) / radii.length;
    const sd = Math.sqrt(radii.reduce((s, r) => s + (r - mean) ** 2, 0) / radii.length);
    const cv = sd / mean;
    const aspect = Math.max(ell.rx, ell.ry) / Math.min(ell.rx, ell.ry);
    if (cv < cfg.circleCV && aspect < cfg.circleAspect) {
      return { shape: { kind: 'circle', c, r: mean }, confidence: Math.min(conf(cv, cfg.circleCV), conf(ell.err, cfg.ellipseErr)) };
    }
    let { rot, rx, ry } = ell;
    const snap = Math.round(rot / (90 * DEG)) * 90 * DEG;
    if (Math.abs(rot - snap) <= cfg.ellipseAxisSnapDeg * DEG) {
      if (Math.round(snap / (90 * DEG)) % 2 !== 0) [rx, ry] = [ry, rx];
      rot = 0;
    }
    return { shape: { kind: 'ellipse', c: ell.c, rx, ry, rot }, confidence: conf(ell.err, cfg.ellipseErr) };
  }

  if (polyOk && verts.length >= 5 && verts.length <= cfg.maxPolyVertices && isConvex(verts)) {
    return { shape: { kind: 'polygon', pts: verts }, confidence: polyConf };
  }
  return null;
}

/** Kapalı eğrinin köşeleri: merkeze en uzak noktadan başla, ona en uzak noktadan ikiye böl, RDP uygula. */
function closedVertices(loop: Point[], eps: number, cfg: Config): Point[] {
  const c = centroid(loop);
  let s = 0;
  loop.forEach((p, i) => { if (dist(p, c) > dist(loop[s], c)) s = i; });
  const ring = [...loop.slice(s), ...loop.slice(0, s)];
  let f = 0;
  ring.forEach((p, i) => { if (dist(p, ring[0]) > dist(ring[f], ring[0])) f = i; });
  const closed = [...ring, ring[0]];
  let verts = [...rdp(closed.slice(0, f + 1), eps).slice(0, -1), ...rdp(closed.slice(f), eps).slice(0, -1)];

  // Neredeyse düz köşeleri ve birbirine çok yakın köşeleri at.
  let changed = true;
  while (changed && verts.length > 3) {
    changed = false;
    for (let i = 0; i < verts.length; i++) {
      const prev = verts[(i - 1 + verts.length) % verts.length], next = verts[(i + 1) % verts.length];
      if (cornerAngle(prev, verts[i], next) > cfg.collinearDeg || dist(prev, verts[i]) < eps) {
        verts = verts.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return verts;
}

function isConvex(poly: Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], c = poly[(i + 2) % poly.length];
    const cross = Math.sign((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x));
    if (cross !== 0 && sign !== 0 && cross !== sign) return false;
    if (cross !== 0) sign = cross;
  }
  return true;
}

/** PCA ekseninde döndürülmüş sınır kutusundan elips. */
function fitEllipse(loop: Point[]) {
  const { center, angle } = pca(loop);
  const local = loop.map((p) => rotate(p, center, -angle));
  const b = bbox(local);
  const rx = b.w / 2 || 1, ry = b.h / 2 || 1;
  const lc = { x: b.minX + rx, y: b.minY + ry };
  let err = 0;
  for (const p of local) {
    const u = (p.x - lc.x) / rx, v = (p.y - lc.y) / ry;
    err += Math.abs(Math.hypot(u, v) - 1);
  }
  err /= local.length;
  return { c: rotate(lc, center, angle), rx, ry, rot: angle, err };
}

/** Dört köşeyi dik açılı dikdörtgene çevirir; eksene yakınsa hizalar. */
function regularRect(v: Point[], cfg: Config): Point[] {
  // Kenar açılarının 90° periyotlu ortalaması (4θ üzerinden dairesel ortalama).
  let sx = 0, sy = 0;
  for (let i = 0; i < 4; i++) {
    const a = v[i], b = v[(i + 1) % 4];
    const th = Math.atan2(b.y - a.y, b.x - a.x);
    sx += Math.cos(4 * th); sy += Math.sin(4 * th);
  }
  let th = Math.atan2(sy, sx) / 4;
  if (Math.abs(th) <= cfg.rectAxisSnapDeg * DEG) th = 0;
  const c = centroid(v);
  const local = v.map((p) => rotate(p, c, -th));
  const xs = local.map((p) => p.x).sort((a, b) => a - b);
  const ys = local.map((p) => p.y).sort((a, b) => a - b);
  const x0 = (xs[0] + xs[1]) / 2, x1 = (xs[2] + xs[3]) / 2;
  const y0 = (ys[0] + ys[1]) / 2, y1 = (ys[2] + ys[3]) / 2;
  const corners = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }].map((p) => rotate(p, c, th));
  // Çizim yönünü koru.
  return Math.sign(signedArea(corners)) === Math.sign(signedArea(v)) ? corners : corners.reverse();
}

export const SHAPE_LABEL: Record<ShapeKind, string> = {
  line: 'Düz çizgiye',
  arrow: 'Oka',
  circle: 'Daireye',
  ellipse: 'Elipse',
  rect: 'Dikdörtgene',
  triangle: 'Üçgene',
  polygon: 'Çokgene',
};
