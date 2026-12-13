import type { Rect } from '../canvas/engine';
import { type Point, dist, resample } from '../shapes/geometry';
import { easeOutCubic, lerpPoints, shapeBounds, shapeOutline, traceShape } from '../shapes/morph';
import { recognize, type Recognition, type Shape } from '../shapes/recognize';
import { state, type ToolId } from '../state';
import { type App, type Tool, boundsOf, docWidth, inkStyle, markUsed, pad, traceFreehand, union } from './types';

const MORPH_MS = 180;
const MORPH_POINTS = 128;

type Ink = { width: number; color: string; opacity: number; smooth: boolean };

type Morph = { raw: Point[]; from: Point[]; to: Point[]; shape: Shape; ink: Ink; start: number; current: Point[] };

/** Fırça, kalem ve silgi. Fırça/kalemde akıllı şekil açıksa vuruş bırakılınca tanınır. */
export class Freehand implements Tool {
  cursor = 'none';
  ring = true;
  private pts: Point[] = [];
  private drawing = false;
  private ink: Ink | null = null;
  private morph: Morph | null = null;
  /** Son tanıma sonucu (uçtan uca test için). */
  last: Recognition | null = null;
  lastRaw: Point[] = [];

  constructor(private app: App, public id: Extract<ToolId, 'brush' | 'pencil' | 'eraser'>) {
    app.renderer.overlays.add((ctx) => this.overlay(ctx));
  }

  private currentInk(): Ink {
    if (this.id === 'eraser') return { width: docWidth(this.app), color: '#ffffff', opacity: 1, smooth: true };
    if (this.id === 'pencil') {
      return { width: Math.max(1, Math.round(state.size / 4)) * this.app.view.dpr, color: state.color, opacity: state.opacity, smooth: false };
    }
    return { width: docWidth(this.app), color: state.color, opacity: state.opacity, smooth: true };
  }

  down(p: Point) {
    this.finish();
    this.ink = this.currentInk();
    this.pts = [p];
    this.drawing = true;
    this.app.renderer.request();
  }

  move(p: Point, e: PointerEvent) {
    if (!this.drawing) return;
    const events = e.getCoalescedEvents?.() ?? [];
    // Birleştirilmiş olaylar bazen (özellikle sentetik girdide) alakasız koordinat taşır:
    // önceki nokta ile asıl olay arasındaki yoldan fazla sapanları at.
    const prev = this.pts[this.pts.length - 1];
    const reach = dist(prev, p) + 24 / this.app.view.scale;
    const list = events
      .map((ev) => this.app.view.toDoc(ev.clientX, ev.clientY))
      .filter((q) => dist(q, p) <= reach && dist(q, prev) <= reach);
    if (!list.length || dist(list[list.length - 1], p) > 0.01) list.push(p);
    for (const q of list) {
      if (dist(q, this.pts[this.pts.length - 1]) >= 0.75) this.pts.push(q);
    }
    this.app.renderer.request();
  }

  up() {
    if (!this.drawing || !this.ink) return;
    this.drawing = false;
    const raw = this.pts;
    const ink = this.ink;
    this.lastRaw = raw;
    const rec = this.id !== 'eraser' && state.smart ? recognize(raw) : null;
    this.last = rec;
    if (!rec) {
      this.commitRaw(raw, ink);
      return;
    }
    const from = resample(raw, MORPH_POINTS);
    const to = shapeOutline(rec.shape, MORPH_POINTS, from);
    this.morph = { raw, from, to, shape: rec.shape, ink, start: performance.now(), current: from };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { this.finish(); return; }
    const step = (now: number) => {
      const m = this.morph;
      if (!m) return;
      const t = Math.min(1, (now - m.start) / MORPH_MS);
      m.current = lerpPoints(m.from, m.to, easeOutCubic(t));
      this.app.renderer.request();
      if (t < 1) requestAnimationFrame(step);
      else this.finish();
    };
    requestAnimationFrame(step);
  }

  /** Süren dönüşümü hemen tamamlar. */
  finish() {
    const m = this.morph;
    if (!m) return;
    this.morph = null;
    this.commitShape(m.raw, m.shape, m.ink);
  }

  cancel() {
    this.drawing = false;
    this.pts = [];
    this.app.renderer.request();
  }

  private region(pts: Point[], ink: Ink, extra?: Rect): Rect {
    const r = extra ? union(boundsOf(pts), extra) : boundsOf(pts);
    return pad(r, ink.width / 2 + 2);
  }

  private strokeRaw(ctx: CanvasRenderingContext2D, pts: Point[], ink: Ink) {
    inkStyle(ctx, ink.width, ink.color, ink.opacity);
    if (this.id === 'pencil') ctx.lineCap = 'square';
    traceFreehand(ctx, pts, ink.smooth);
    ctx.stroke();
  }

  private commitRaw(pts: Point[], ink: Ink) {
    this.app.doc.commit(this.region(pts, ink), (ctx) => this.strokeRaw(ctx, pts, ink));
    if (this.id !== 'eraser') markUsed();
    this.pts = [];
    this.app.renderer.request();
  }

  /** İki adım: önce ham vuruş, sonra kusursuz şekil. İlk ⌘Z ham hâle, ikincisi boşa döner. */
  private commitShape(raw: Point[], shape: Shape, ink: Ink) {
    const { doc } = this.app;
    const bounds = shapeBounds(shape);
    const r = doc.clip(this.region(raw, ink, bounds));
    this.pts = [];
    if (!r) return;
    const before = doc.snapshot(r);
    doc.ctx.save();
    this.strokeRaw(doc.ctx, raw, ink);
    doc.ctx.restore();
    const mid = doc.snapshot(r);
    doc.pushPatch({ x: r.x, y: r.y, before, after: mid });
    doc.ctx.putImageData(before, r.x, r.y);
    doc.ctx.save();
    inkStyle(doc.ctx, ink.width, ink.color, ink.opacity);
    traceShape(doc.ctx, shape);
    doc.ctx.stroke();
    doc.ctx.restore();
    doc.pushPatch({ x: r.x, y: r.y, before: mid, after: doc.snapshot(r) });
    markUsed();
    this.app.renderer.request();
    this.app.shapeToast(shape, bounds);
  }

  private overlay(ctx: CanvasRenderingContext2D) {
    const m = this.morph;
    if (m) {
      inkStyle(ctx, m.ink.width, m.ink.color, m.ink.opacity);
      traceFreehand(ctx, m.current, false);
      ctx.stroke();
      return;
    }
    if (!this.drawing || !this.ink || !this.pts.length) return;
    this.strokeRaw(ctx, this.pts, this.ink);
  }
}
