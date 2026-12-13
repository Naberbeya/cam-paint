/**
 * Liquid Glass: liquid-glass-react'in kırılma yaklaşımının çerçevesiz uyarlaması.
 * Her cam yüzey için boyutuna göre bir yer değiştirme haritası (displacement map) üretilir;
 * SVG filtresi arka planı kenarlarda içeri büker, R/G/B kanallarını farklı ölçekle
 * kaydırarak kenarda renk sapması (chromatic aberration) verir. Sonra CSS blur + saturate.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export type GlassWeight = 'heavy' | 'light';

const PRESET: Record<GlassWeight, { bezel: number; scale: number; aberration: number; frost: number; sat: number }> = {
  heavy: { bezel: 26, scale: 34, aberration: 0.12, frost: 7, sat: 175 },
  light: { bezel: 16, scale: 22, aberration: 0.1, frost: 4, sat: 165 },
};

let defs: SVGDefsElement | null = null;
let counter = 0;
const mapCache = new Map<string, string>();

function ensureDefs() {
  if (defs) return defs;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  defs = document.createElementNS(SVG_NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

/** Yuvarlatılmış dikdörtgen için işaretli uzaklık (içeride negatif). */
function sdRoundRect(px: number, py: number, hw: number, hh: number, r: number) {
  const qx = Math.abs(px) - hw + r;
  const qy = Math.abs(py) - hh + r;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Kenara yakın pikselleri merkeze doğru örnekleyen yer değiştirme haritası (R = x, G = y). */
function displacementMap(w: number, h: number, radius: number, bezel: number): string {
  const key = `${w}x${h}r${radius}b${bezel}`;
  const hit = mapCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const hw = w / 2, hh = h / 2, r = Math.min(radius, hw, hh);
  const eps = 0.75;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw, py = y + 0.5 - hh;
      const d = -sdRoundRect(px, py, hw, hh, r); // içeride pozitif
      let dx = 0, dy = 0;
      if (d > 0 && d < bezel) {
        // Dış normal (SDF gradyanı).
        const gx = sdRoundRect(px + eps, py, hw, hh, r) - sdRoundRect(px - eps, py, hw, hh, r);
        const gy = sdRoundRect(px, py + eps, hw, hh, r) - sdRoundRect(px, py - eps, hw, hh, r);
        const gl = Math.hypot(gx, gy) || 1;
        // Kenarda en güçlü, içeri doğru yumuşakça sönen dışbükey mercek profili.
        const t = 1 - d / bezel;
        const m = t * t * (3 - 2 * t);
        dx = (gx / gl) * m;
        dy = (gy / gl) * m;
      }
      const i = (y * w + x) * 4;
      img.data[i] = Math.round(128 + dx * 127);
      img.data[i + 1] = Math.round(128 + dy * 127);
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL('image/png');
  mapCache.set(key, url);
  return url;
}

function buildFilter(id: string, w: number, h: number, radius: number, weight: GlassWeight) {
  const p = PRESET[weight];
  const href = displacementMap(w, h, radius, Math.min(p.bezel, Math.min(w, h) / 2));
  const f = document.createElementNS(SVG_NS, 'filter');
  f.setAttribute('id', id);
  f.setAttribute('x', '0'); f.setAttribute('y', '0');
  f.setAttribute('width', String(w)); f.setAttribute('height', String(h));
  f.setAttribute('filterUnits', 'userSpaceOnUse');
  f.setAttribute('primitiveUnits', 'userSpaceOnUse');
  f.setAttribute('color-interpolation-filters', 'sRGB');
  const channel = (scale: number, keep: 'R' | 'G' | 'B', result: string) => {
    const m = { R: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', G: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', B: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' }[keep];
    return `<feDisplacementMap in="SourceGraphic" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="d${keep}"/>
      <feColorMatrix in="d${keep}" type="matrix" values="${m}" result="${result}"/>`;
  };
  f.innerHTML = `
    <feImage href="${href}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>
    ${channel(-p.scale, 'R', 'r')}
    ${channel(-p.scale * (1 + p.aberration), 'G', 'g')}
    ${channel(-p.scale * (1 + p.aberration * 2), 'B', 'b')}
    <feBlend in="r" in2="g" mode="screen" result="rg"/>
    <feBlend in="rg" in2="b" mode="screen"/>`;
  return f;
}

type Entry = { el: HTMLElement; weight: GlassWeight; filter?: SVGFilterElement; size: string };
const entries = new Map<HTMLElement, Entry>();

export const glassSupported = (() => {
  try {
    return CSS.supports('backdrop-filter', 'url(#x) blur(2px)') || CSS.supports('backdrop-filter', 'blur(2px)');
  } catch {
    return false;
  }
})();

function refresh(entry: Entry) {
  const { el, weight } = entry;
  const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
  if (!w || !h) return;
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  const size = `${w}x${h}x${Math.round(radius)}`;
  if (size === entry.size) return;
  entry.size = size;
  const id = entry.filter?.id ?? `glass-${++counter}`;
  const next = buildFilter(id, w, h, radius, weight);
  if (entry.filter) entry.filter.replaceWith(next);
  else ensureDefs().appendChild(next);
  entry.filter = next;
  const p = PRESET[weight];
  el.style.setProperty('--glass-backdrop', `url(#${id}) blur(calc(${p.frost}px * var(--mat, 1))) saturate(calc(1 + ${(p.sat - 100) / 100} * var(--mat, 1)))`);
}

const ro = new ResizeObserver((items) => {
  for (const it of items) {
    const e = entries.get(it.target as HTMLElement);
    if (e) refresh(e);
  }
});

/** Bir öğeyi cam yüzey yapar. CSS tarafı `.glass` sınıfı ve --glass-backdrop değişkenini kullanır. */
export function glass(el: HTMLElement, weight: GlassWeight = 'light') {
  el.classList.add('glass', `glass--${weight}`);
  const entry: Entry = { el, weight, size: '' };
  entries.set(el, entry);
  ro.observe(el);
  requestAnimationFrame(() => refresh(entry));
  return el;
}

export function unglass(el: HTMLElement) {
  const e = entries.get(el);
  if (!e) return;
  ro.unobserve(el);
  e.filter?.remove();
  entries.delete(el);
}

// ——— İmlece esneyen cam + imleci izleyen parlama ———

type Motion = { x: number; y: number; vx: number; vy: number; s: number; vs: number };
const motion = new WeakMap<HTMLElement, Motion>();
let pointer = { x: -9999, y: -9999 };
let frozen = false;
let running = false;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Çizim sırasında paneller oynamasın. */
export function freezeElastic(v: boolean) { frozen = v; }

export function startElastic() {
  addEventListener('pointermove', (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    if (!running) { running = true; requestAnimationFrame(tick); }
  }, { passive: true });
  addEventListener('pointerleave', () => { pointer = { x: -9999, y: -9999 }; });
}

let last = performance.now();
function tick(now: number) {
  const dt = Math.min(0.032, (now - last) / 1000);
  last = now;
  let moving = false;
  for (const { el } of entries.values()) {
    if (!el.isConnected || el.dataset.elastic === 'off') continue;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    // Kenara uzaklık; içerideyse 0.
    const ox = Math.max(r.left - pointer.x, 0, pointer.x - r.right);
    const oy = Math.max(r.top - pointer.y, 0, pointer.y - r.bottom);
    const gap = Math.hypot(ox, oy);
    const reach = 120;
    const pull = frozen || reduceMotion.matches || gap > reach ? 0 : (1 - gap / reach) ** 2;
    const dx = pointer.x - cx, dy = pointer.y - cy;
    const dl = Math.hypot(dx, dy) || 1;
    const tx = (dx / dl) * 4 * pull, ty = (dy / dl) * 4 * pull;
    const ts = 1 + 0.012 * pull;
    const m = motion.get(el) ?? { x: 0, y: 0, vx: 0, vy: 0, s: 1, vs: 0 };
    // Yay: sertlik 260, sönüm 22.
    const k = 260, c = 22;
    m.vx += (k * (tx - m.x) - c * m.vx) * dt; m.x += m.vx * dt;
    m.vy += (k * (ty - m.y) - c * m.vy) * dt; m.y += m.vy * dt;
    m.vs += (k * (ts - m.s) - c * m.vs) * dt; m.s += m.vs * dt;
    motion.set(el, m);
    el.style.setProperty('--ex', `${m.x.toFixed(2)}px`);
    el.style.setProperty('--ey', `${m.y.toFixed(2)}px`);
    el.style.setProperty('--es', m.s.toFixed(4));
    el.style.setProperty('--mx', `${(((pointer.x - r.left) / r.width) * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(((pointer.y - r.top) / r.height) * 100).toFixed(1)}%`);
    el.style.setProperty('--glow', (gap === 0 ? 1 : pull).toFixed(3));
    if (Math.abs(m.x - tx) + Math.abs(m.y - ty) + Math.abs(m.vx) + Math.abs(m.vy) > 0.02) moving = true;
  }
  if (moving) requestAnimationFrame(tick);
  else running = false;
}
