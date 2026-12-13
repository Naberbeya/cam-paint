import type { Point } from '../shapes/geometry';
import { traceShape } from '../shapes/morph';
import type { Shape } from '../shapes/recognize';
import { state, type ToolId } from '../state';
import { type App, type Tool, boundsOf, docWidth, inkStyle, markUsed, pad } from './types';

/** Sürükleyerek düz çizgi, dikdörtgen, elips. Shift: kare/daire/45°; Option: merkezden. */
export class ShapeTool implements Tool {
  cursor = 'crosshair';
  private a: Point | null = null;
  private b: Point | null = null;
  private mods = { shift: false, alt: false };

  constructor(private app: App, public id: Extract<ToolId, 'line' | 'rect' | 'ellipse'>) {
    app.renderer.overlays.add((ctx) => {
      const s = this.shape();
      if (!s) return;
      inkStyle(ctx, docWidth(app));
      traceShape(ctx, s);
      ctx.stroke();
    });
  }

  private shape(): Shape | null {
    if (!this.a || !this.b) return null;
    let { a, b } = this;
    const { shift, alt } = this.mods;
    if (this.id === 'line') {
      if (shift) {
        const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        b = { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
      }
      return { kind: 'line', a, b };
    }
    let dx = b.x - a.x, dy = b.y - a.y;
    if (shift) {
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * m;
      dy = Math.sign(dy || 1) * m;
    }
    const x0 = alt ? a.x - dx : Math.min(a.x, a.x + dx);
    const y0 = alt ? a.y - dy : Math.min(a.y, a.y + dy);
    const w = alt ? Math.abs(dx) * 2 : Math.abs(dx);
    const h = alt ? Math.abs(dy) * 2 : Math.abs(dy);
    if (this.id === 'rect') {
      return { kind: 'rect', pts: [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }] };
    }
    return { kind: 'ellipse', c: { x: x0 + w / 2, y: y0 + h / 2 }, rx: w / 2, ry: h / 2, rot: 0 };
  }

  down(p: Point, e: PointerEvent) {
    this.a = p; this.b = p;
    this.mods = { shift: e.shiftKey, alt: e.altKey };
  }

  move(p: Point, e: PointerEvent) {
    if (!this.a) return;
    this.b = p;
    this.mods = { shift: e.shiftKey, alt: e.altKey };
    this.app.renderer.request();
  }

  up(p: Point, e: PointerEvent) {
    if (!this.a) return;
    this.b = p;
    this.mods = { shift: e.shiftKey, alt: e.altKey };
    const s = this.shape();
    this.a = this.b = null;
    if (!s) return;
    const pts = s.kind === 'line' ? [s.a, s.b] : s.kind === 'ellipse'
      ? [{ x: s.c.x - s.rx, y: s.c.y - s.ry }, { x: s.c.x + s.rx, y: s.c.y + s.ry }]
      : s.kind === 'rect' ? s.pts : [];
    const box = boundsOf(pts);
    if (box.w < 1 && box.h < 1) { this.app.renderer.request(); return; }
    const width = docWidth(this.app);
    this.app.doc.commit(pad(box, width / 2 + 2), (ctx) => {
      inkStyle(ctx, width, state.color, state.opacity);
      traceShape(ctx, s);
      ctx.stroke();
    });
    markUsed();
    this.app.renderer.request();
  }

  cancel() {
    this.a = this.b = null;
    this.app.renderer.request();
  }
}
