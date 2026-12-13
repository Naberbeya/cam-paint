import { describe, expect, it } from 'vitest';
import type { Point } from './geometry';
import { recognize } from './recognize';
import { shapeOutline } from './morph';

// Tekrarlanabilir gürültü.
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5;
}

/** Elle çizilmiş gibi: sık örnek, küçük titreme ve yavaş dalgalanma. */
function handDrawn(path: (t: number) => Point, seed: number, jitter = 2, wobble = 0.04, samples = 140): Point[] {
  const r = rng(seed);
  const phase = r() * 6;
  const out: Point[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = path(t);
    const w = 1 + Math.sin(t * Math.PI * 3 + phase) * wobble;
    out.push({ x: p.x * w + r() * jitter * 2, y: p.y * w + r() * jitter * 2 });
  }
  return out;
}

const poly = (corners: Point[], closeOvershoot = 0.03) => (t: number): Point => {
  const ring = [...corners, corners[0]];
  const total = t * (1 + closeOvershoot) * corners.length;
  const i = Math.min(Math.floor(total), ring.length - 2 + (total >= corners.length ? 1 : 0));
  const seg = i % corners.length;
  const f = total - i;
  const a = ring[seg], b = ring[seg + 1];
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
};

const shift = (f: (t: number) => Point, dx: number, dy: number) => (t: number) => {
  const p = f(t);
  return { x: p.x + dx, y: p.y + dy };
};

describe('düz çizgi', () => {
  it('titrek yatay çizgi tam yatay çizgiye döner', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const pts = handDrawn((t) => ({ x: 100 + t * 300, y: 200 + Math.sin(t * 7) * 3 }), seed, 1.5, 0);
      const r = recognize(pts);
      expect(r?.shape.kind, `seed ${seed}`).toBe('line');
      if (r?.shape.kind === 'line') expect(Math.abs(r.shape.a.y - r.shape.b.y)).toBeLessThan(0.001);
    }
  });

  it('eğik çizgi açısını korur, 45°\'ye yakınsa yapışır', () => {
    const steep = recognize(handDrawn((t) => ({ x: 100 + t * 200, y: 100 + t * 120 }), 3, 1.5, 0));
    expect(steep?.shape.kind).toBe('line');
    const near45 = recognize(handDrawn((t) => ({ x: 100 + t * 200, y: 100 + t * 210 }), 4, 1.5, 0));
    if (near45?.shape.kind !== 'line') throw new Error('çizgi beklenirdi');
    const { a, b } = near45.shape;
    expect(Math.abs(Math.abs(b.x - a.x) - Math.abs(b.y - a.y))).toBeLessThan(0.001);
  });
});

describe('daire ve elips', () => {
  it('titrek daire tam daireye döner', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const circle = (t: number) => {
        const a = t * Math.PI * 2 * 1.05 + 0.7;
        return { x: Math.cos(a) * 90, y: Math.sin(a) * 90 };
      };
      const r = recognize(handDrawn(shift(circle, 0, 0), seed, 2, 0.05).map((p) => ({ x: p.x + 300, y: p.y + 300 })));
      expect(r?.shape.kind, `seed ${seed}`).toBe('circle');
      if (r?.shape.kind === 'circle') {
        expect(Math.abs(r.shape.r - 90)).toBeLessThan(12);
        expect(Math.hypot(r.shape.c.x - 300, r.shape.c.y - 300)).toBeLessThan(10);
      }
    }
  });

  it('başlangıçta kapanmayan (küçük boşluklu) daire de tanınır', () => {
    const r = recognize(handDrawn((t) => {
      const a = t * Math.PI * 2 * 0.93;
      return { x: 250 + Math.cos(a) * 70, y: 250 + Math.sin(a) * 70 };
    }, 9, 1.5, 0.03));
    expect(r?.shape.kind).toBe('circle');
  });

  it('yassı titrek oval elipse döner ve eksene hizalanır', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = recognize(handDrawn((t) => {
        const a = t * Math.PI * 2 * 1.03;
        return { x: 400 + Math.cos(a) * 160, y: 300 + Math.sin(a) * 70 };
      }, seed, 2, 0.02));
      expect(r?.shape.kind, `seed ${seed}`).toBe('ellipse');
      if (r?.shape.kind === 'ellipse') {
        expect(r.shape.rot).toBe(0);
        expect(r.shape.rx).toBeGreaterThan(r.shape.ry);
      }
    }
  });

  it('eğik elips açısını korur', () => {
    const rot = 0.6;
    const r = recognize(handDrawn((t) => {
      const a = t * Math.PI * 2 * 1.03;
      const x = Math.cos(a) * 150, y = Math.sin(a) * 60;
      return { x: 400 + x * Math.cos(rot) - y * Math.sin(rot), y: 300 + x * Math.sin(rot) + y * Math.cos(rot) };
    }, 5, 1.5, 0.01));
    expect(r?.shape.kind).toBe('ellipse');
  });
});

describe('çokgenler', () => {
  const square = [{ x: 100, y: 100 }, { x: 300, y: 104 }, { x: 297, y: 296 }, { x: 102, y: 300 }];

  it('titrek kare eksene hizalı dikdörtgene döner', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const r = recognize(handDrawn(poly(square), seed, 2.5, 0.01));
      expect(r?.shape.kind, `seed ${seed}`).toBe('rect');
      if (r?.shape.kind === 'rect') {
        const [a, b, c, d] = r.shape.pts;
        expect(Math.abs(a.y - b.y)).toBeLessThan(0.001);
        expect(Math.abs(b.x - c.x)).toBeLessThan(0.001);
        expect(Math.abs(c.y - d.y)).toBeLessThan(0.001);
      }
    }
  });

  it('geniş dikdörtgen ve döndürülmüş kare tanınır', () => {
    const wide = recognize(handDrawn(poly([{ x: 50, y: 80 }, { x: 450, y: 80 }, { x: 450, y: 220 }, { x: 50, y: 220 }]), 3, 2, 0.01));
    expect(wide?.shape.kind).toBe('rect');
    const diamond = recognize(handDrawn(poly([{ x: 200, y: 60 }, { x: 340, y: 200 }, { x: 200, y: 340 }, { x: 60, y: 200 }]), 4, 2, 0.01));
    expect(diamond?.shape.kind).toBe('rect');
  });

  it('titrek üçgen üçgene döner', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const r = recognize(handDrawn(poly([{ x: 200, y: 60 }, { x: 330, y: 280 }, { x: 70, y: 276 }]), seed, 2.5, 0.01));
      expect(r?.shape.kind, `seed ${seed}`).toBe('triangle');
    }
  });

  it('beşgen çokgene döner', () => {
    const pent = Array.from({ length: 5 }, (_, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
      return { x: 300 + Math.cos(a) * 150, y: 300 + Math.sin(a) * 150 };
    });
    const r = recognize(handDrawn(poly(pent), 2, 1.5, 0.005));
    expect(r?.shape.kind).toBe('polygon');
    if (r?.shape.kind === 'polygon') expect(r.shape.pts.length).toBe(5);
  });
});

describe('ok', () => {
  it('gövde + iki kol ok olarak tanınır', () => {
    const A = { x: 100, y: 300 }, B = { x: 400, y: 150 };
    const len = Math.hypot(B.x - A.x, B.y - A.y);
    const ux = (A.x - B.x) / len, uy = (A.y - B.y) / len;
    const barb = (s: number) => ({ x: B.x + (ux * Math.cos(s) - uy * Math.sin(s)) * 60, y: B.y + (ux * Math.sin(s) + uy * Math.cos(s)) * 60 });
    const path = [A, B, barb(0.5), B, barb(-0.5)];
    for (let seed = 1; seed <= 6; seed++) {
      const pts = handDrawn((t) => {
        const seg = Math.min(Math.floor(t * 8), 7);
        // gövde 4/8, her kol hareketi 1/8 süre
        const map = [0, 0, 0, 0, 1, 2, 3, 3];
        const i = map[seg];
        const segStart = [0, 4, 5, 6][i] / 8, segEnd = [4, 5, 6, 8][i] / 8;
        const f = (t - segStart) / (segEnd - segStart);
        const a = path[i], b = path[i + 1];
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      }, seed, 1.2, 0);
      expect(recognize(pts)?.shape.kind, `seed ${seed}`).toBe('arrow');
    }
  });
});

describe('dokunulmaması gerekenler', () => {
  it('rastgele karalama ham kalır', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed * 31);
      const pts: Point[] = [{ x: 300, y: 300 }];
      let ang = r() * 6;
      for (let i = 0; i < 160; i++) {
        ang += r() * 1.6;
        const p = pts[pts.length - 1];
        pts.push({ x: p.x + Math.cos(ang) * 6, y: p.y + Math.sin(ang) * 6 });
      }
      expect(recognize(pts), `seed ${seed}`).toBeNull();
    }
  });

  it('imza / el yazısı ham kalır', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = rng(seed);
      const amp = 25 + r() * 10;
      const pts = handDrawn((t) => ({
        x: 100 + t * 380 + Math.sin(t * 40 + seed) * 18,
        y: 250 + Math.sin(t * 23 + seed) * amp + Math.cos(t * 57) * 10,
      }), seed, 1, 0, 300);
      expect(recognize(pts), `seed ${seed}`).toBeNull();
    }
  });

  it('kısa tıklama ve U harfi gibi açık eğri ham kalır', () => {
    expect(recognize([{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 3 }])).toBeNull();
    const u = handDrawn((t) => {
      const a = Math.PI * t;
      return { x: 300 - Math.cos(a) * 100, y: 200 + Math.sin(a) * 120 };
    }, 2, 1.5, 0);
    expect(recognize(u)).toBeNull();
  });
});

describe('morph çevresi', () => {
  it('daire çevresi ham vuruşun başladığı noktadan başlar', () => {
    const pts = handDrawn((t) => {
      const a = t * Math.PI * 2 * 1.04 + 1;
      return { x: 300 + Math.cos(a) * 80, y: 300 + Math.sin(a) * 80 };
    }, 1, 1, 0.02);
    const r = recognize(pts)!;
    const out = shapeOutline(r.shape, 64, pts);
    expect(out).toHaveLength(64);
    expect(Math.hypot(out[0].x - pts[0].x, out[0].y - pts[0].y)).toBeLessThan(15);
  });
});

describe('geniş örneklem oranları', () => {
  const kinds = (gen: (seed: number) => Point[], n: number) => {
    const count: Record<string, number> = {};
    for (let s = 1; s <= n; s++) {
      const k = recognize(gen(s))?.shape.kind ?? 'ham';
      count[k] = (count[k] ?? 0) + 1;
    }
    return count;
  };

  it('daire %95+, kare %95+, üçgen %95+ doğru; karalama %2 altı yanlış', () => {
    const circle = kinds((s) => {
      const r = rng(s * 7);
      const rad = 40 + Math.abs(r()) * 200, start = r() * 6, over = 1 + Math.abs(r()) * 0.08;
      return handDrawn((t) => ({ x: 400 + Math.cos(start + t * Math.PI * 2 * over) * rad, y: 400 + Math.sin(start + t * Math.PI * 2 * over) * rad }), s, 2, 0.04);
    }, 300);
    const square = kinds((s) => {
      const r = rng(s * 13);
      const w = 60 + Math.abs(r()) * 300, h = w * (0.4 + Math.abs(r()) * 1.2);
      return handDrawn(poly([{ x: 100, y: 100 }, { x: 100 + w, y: 100 + r() * 8 }, { x: 100 + w + r() * 8, y: 100 + h }, { x: 100 + r() * 8, y: 100 + h }]), s, 2, 0.01);
    }, 300);
    const tri = kinds((s) => {
      const r = rng(s * 17);
      const k = 80 + Math.abs(r()) * 200;
      return handDrawn(poly([{ x: 300 + r() * 40, y: 100 }, { x: 300 + k, y: 100 + k * (0.8 + r() * 0.4) }, { x: 300 - k, y: 100 + k * (0.8 + r() * 0.4) }]), s, 2, 0.01);
    }, 300);
    const scribble = kinds((s) => {
      const r = rng(s * 31 + 5);
      const pts: Point[] = [{ x: 300, y: 300 }];
      let ang = r() * 6;
      for (let i = 0; i < 80 + Math.abs(r()) * 200; i++) {
        ang += r() * 1.6;
        const p = pts[pts.length - 1];
        pts.push({ x: p.x + Math.cos(ang) * 6, y: p.y + Math.sin(ang) * 6 });
      }
      return pts;
    }, 500);
    const report = { circle, square, tri, scribble };
    expect((circle.circle ?? 0) / 300, JSON.stringify(report)).toBeGreaterThanOrEqual(0.95);
    expect((square.rect ?? 0) / 300, JSON.stringify(report)).toBeGreaterThanOrEqual(0.95);
    expect((tri.triangle ?? 0) / 300, JSON.stringify(report)).toBeGreaterThanOrEqual(0.95);
    expect((scribble.ham ?? 0) / 500, JSON.stringify(report)).toBeGreaterThanOrEqual(0.98);
  });
});
