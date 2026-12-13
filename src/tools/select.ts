import type { Rect } from '../canvas/engine';
import type { Point } from '../shapes/geometry';
import { type App, type Tool, union } from './types';

/** Seçim/taşı: sürükleyerek alan seç, içinden tutup taşı. Delete siler, Enter/Esc ya da dışarı tıklama bırakır. */
export class SelectTool implements Tool {
  id = 'select' as const;
  cursor = 'crosshair';
  private sel: Rect | null = null;       // seçilen kaynak alan
  private float: HTMLCanvasElement | null = null;
  private pos: Point | null = null;      // yüzen parçanın sol üstü
  private drag: { from: Point; origin: Point } | null = null;
  private marquee: { a: Point; b: Point } | null = null;
  private dash = 0;
  private looping = false;

  constructor(private app: App) {
    app.renderer.overlays.add((ctx) => this.overlay(ctx));
  }

  private inside(p: Point) {
    const { sel, pos } = this;
    return !!sel && !!pos && p.x >= pos.x && p.y >= pos.y && p.x <= pos.x + sel.w && p.y <= pos.y + sel.h;
  }

  down(p: Point) {
    if (this.inside(p)) {
      this.drag = { from: p, origin: { ...this.pos! } };
      return;
    }
    this.finish();
    this.marquee = { a: p, b: p };
  }

  move(p: Point) {
    if (this.drag && this.pos) {
      this.pos = { x: Math.round(this.drag.origin.x + p.x - this.drag.from.x), y: Math.round(this.drag.origin.y + p.y - this.drag.from.y) };
      this.app.renderer.request();
    } else if (this.marquee) {
      this.marquee.b = p;
      this.app.renderer.request();
    }
    const el = this.app.renderer.canvas;
    el.style.cursor = this.inside(p) ? 'move' : 'crosshair';
  }

  up() {
    this.drag = null;
    const m = this.marquee;
    this.marquee = null;
    if (!m) return;
    const r = this.app.doc.clip({ x: Math.min(m.a.x, m.b.x), y: Math.min(m.a.y, m.b.y), w: Math.abs(m.b.x - m.a.x), h: Math.abs(m.b.y - m.a.y) });
    if (!r || r.w < 2 || r.h < 2) { this.app.renderer.request(); return; }
    this.sel = r;
    this.pos = { x: r.x, y: r.y };
    const c = document.createElement('canvas');
    c.width = r.w; c.height = r.h;
    c.getContext('2d')!.putImageData(this.app.doc.snapshot(r), 0, 0);
    this.float = c;
    this.animate();
  }

  private animate() {
    if (this.looping) return;
    this.looping = true;
    const tick = () => {
      if (!this.sel) { this.looping = false; return; }
      this.dash = (this.dash + 0.4) % 16;
      this.app.renderer.request();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  key(e: KeyboardEvent) {
    if (!this.sel) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const r = this.sel;
      this.app.doc.commit(r, (ctx) => { ctx.fillStyle = '#fff'; ctx.fillRect(r.x, r.y, r.w, r.h); });
      this.clear();
      return true;
    }
    if (e.key === 'Enter') { this.finish(); return true; }
    const step = e.shiftKey ? 10 : 1;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = arrows[e.key];
    if (d && this.pos) { this.pos = { x: this.pos.x + d[0], y: this.pos.y + d[1] }; this.app.renderer.request(); return true; }
    return false;
  }

  /** Taşınmışsa tek adımda (eski yer beyaz + yeni yere parça) belgeye yazar. */
  finish() {
    const { sel, pos, float } = this;
    if (sel && pos && float && (pos.x !== sel.x || pos.y !== sel.y)) {
      this.app.doc.commit(union(sel, { ...pos, w: sel.w, h: sel.h }), (ctx) => {
        ctx.fillStyle = '#fff';
        ctx.fillRect(sel.x, sel.y, sel.w, sel.h);
        ctx.drawImage(float, pos.x, pos.y);
      });
    }
    this.clear();
  }

  cancel() { this.clear(); }

  private clear() {
    this.sel = null; this.float = null; this.pos = null; this.drag = null; this.marquee = null;
    this.app.renderer.canvas.style.cursor = this.cursor;
    this.app.renderer.request();
  }

  private overlay(ctx: CanvasRenderingContext2D) {
    const k = 1 / this.app.view.scale;
    const ants = (r: Rect) => {
      ctx.lineWidth = 1.5 * k;
      ctx.setLineDash([5 * k, 4 * k]);
      ctx.strokeStyle = '#fff';
      ctx.lineDashOffset = 0;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = '#2f6bff';
      ctx.lineDashOffset = -this.dash * k;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    };
    if (this.marquee) {
      const { a, b } = this.marquee;
      const r = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
      ctx.fillStyle = 'rgba(47,107,255,0.08)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ants(r);
    }
    const { sel, pos, float } = this;
    if (sel && pos && float) {
      if (pos.x !== sel.x || pos.y !== sel.y) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(sel.x, sel.y, sel.w, sel.h);
      }
      ctx.drawImage(float, pos.x, pos.y);
      ants({ x: pos.x, y: pos.y, w: sel.w, h: sel.h });
    }
  }
}
