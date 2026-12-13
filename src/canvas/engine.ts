import type { Point } from '../shapes/geometry';

export type Rect = { x: number; y: number; w: number; h: number };

type Patch = { x: number; y: number; before: ImageData; after: ImageData };

const MAX_STEPS = 50;

/** Belge: gerçek piksellerin tutulduğu ekran dışı tuval + bölge yamalı geçmiş. */
export class Doc {
  canvas = document.createElement('canvas');
  ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private undoStack: Patch[] = [];
  private redoStack: Patch[] = [];
  onChange: () => void = () => {};

  constructor(w: number, h: number) {
    this.reset(w, h);
  }

  get width() { return this.canvas.width; }
  get height() { return this.canvas.height; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get steps() { return this.undoStack.length; }

  reset(w: number, h: number, image?: CanvasImageSource) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, w, h);
    if (image) this.ctx.drawImage(image, 0, 0);
    this.undoStack = [];
    this.redoStack = [];
    this.onChange();
  }

  clip(r: Rect): Rect | null {
    const x = Math.max(0, Math.floor(r.x));
    const y = Math.max(0, Math.floor(r.y));
    const x2 = Math.min(this.width, Math.ceil(r.x + r.w));
    const y2 = Math.min(this.height, Math.ceil(r.y + r.h));
    if (x2 <= x || y2 <= y) return null;
    return { x, y, w: x2 - x, h: y2 - y };
  }

  snapshot(r: Rect): ImageData {
    return this.ctx.getImageData(r.x, r.y, r.w, r.h);
  }

  /** Bölgeyi değiştiren bir işlemi tek geri alma adımı olarak kaydeder. */
  commit(region: Rect, draw: (ctx: CanvasRenderingContext2D) => void): boolean {
    const r = this.clip(region);
    if (!r) return false;
    const before = this.snapshot(r);
    this.ctx.save();
    draw(this.ctx);
    this.ctx.restore();
    this.pushPatch({ x: r.x, y: r.y, before, after: this.snapshot(r) });
    return true;
  }

  /** Önceden alınmış görüntülerden adım ekler (piksel zaten yazılmış olmalı). */
  pushPatch(p: Patch) {
    this.undoStack.push(p);
    if (this.undoStack.length > MAX_STEPS) this.undoStack.shift();
    this.redoStack = [];
    this.onChange();
  }

  undo() {
    const p = this.undoStack.pop();
    if (!p) return false;
    this.ctx.putImageData(p.before, p.x, p.y);
    this.redoStack.push(p);
    this.onChange();
    return true;
  }

  redo() {
    const p = this.redoStack.pop();
    if (!p) return false;
    this.ctx.putImageData(p.after, p.x, p.y);
    this.undoStack.push(p);
    this.onChange();
    return true;
  }
}

/** Görünüm: belge pikseli → CSS pikseli. scale = CSS px / belge px. */
export class Viewport {
  scale = 1;
  ox = 0;
  oy = 0;
  dpr = devicePixelRatio || 1;
  width = innerWidth;
  height = innerHeight;
  onChange: () => void = () => {};

  toDoc(clientX: number, clientY: number): Point {
    return { x: (clientX - this.ox) / this.scale, y: (clientY - this.oy) / this.scale };
  }

  toScreen(p: Point): Point {
    return { x: p.x * this.scale + this.ox, y: p.y * this.scale + this.oy };
  }

  /** 1 belge pikseli = 1 cihaz pikseli olduğunda %100. */
  get zoom() { return this.scale * this.dpr; }

  fit(docW: number, docH: number, margin = 0) {
    const s = Math.min((this.width - margin * 2) / docW, (this.height - margin * 2) / docH);
    this.scale = s;
    this.ox = (this.width - docW * s) / 2;
    this.oy = (this.height - docH * s) / 2;
    this.onChange();
  }

  setZoom(zoom: number, cx = this.width / 2, cy = this.height / 2) {
    const z = Math.min(32, Math.max(0.05, zoom));
    const anchor = this.toDoc(cx, cy);
    this.scale = z / this.dpr;
    this.ox = cx - anchor.x * this.scale;
    this.oy = cy - anchor.y * this.scale;
    this.onChange();
  }

  zoomBy(factor: number, cx?: number, cy?: number) {
    this.setZoom(this.zoom * factor, cx, cy);
  }

  pan(dx: number, dy: number) {
    this.ox += dx;
    this.oy += dy;
    this.onChange();
  }
}

/** Ekran tuvali: masa + belge + araç önizlemesi. İstek üzerine çizer. */
export class Renderer {
  ctx: CanvasRenderingContext2D;
  overlays = new Set<(ctx: CanvasRenderingContext2D) => void>();
  screenOverlays = new Set<(ctx: CanvasRenderingContext2D) => void>();
  private queued = false;
  private desk = '#e8e5df';

  constructor(public canvas: HTMLCanvasElement, public doc: Doc, public view: Viewport) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize() {
    const v = this.view;
    v.dpr = devicePixelRatio || 1;
    v.width = innerWidth;
    v.height = innerHeight;
    this.canvas.width = Math.round(v.width * v.dpr);
    this.canvas.height = Math.round(v.height * v.dpr);
    this.desk = getComputedStyle(document.documentElement).getPropertyValue('--desk').trim() || this.desk;
    this.request();
  }

  request() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.draw();
    });
  }

  draw() {
    const { ctx, view: v, doc } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    // Masa (pencere arkası buzlu görünsün diye yarı saydam)
    ctx.fillStyle = this.desk;
    ctx.fillRect(0, 0, v.width, v.height);
    // Kâğıt gölgesi
    const dw = doc.width * v.scale, dh = doc.height * v.scale;
    ctx.save();
    ctx.shadowColor = 'rgba(15, 20, 51, 0.18)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#fff';
    ctx.fillRect(v.ox, v.oy, dw, dh);
    ctx.restore();
    ctx.imageSmoothingEnabled = v.zoom < 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(doc.canvas, v.ox, v.oy, dw, dh);
    // Belge koordinatında önizlemeler
    ctx.save();
    ctx.beginPath();
    ctx.rect(v.ox, v.oy, dw, dh);
    ctx.clip();
    ctx.setTransform(v.dpr * v.scale, 0, 0, v.dpr * v.scale, v.dpr * v.ox, v.dpr * v.oy);
    for (const o of this.overlays) { ctx.save(); o(ctx); ctx.restore(); }
    ctx.restore();
    // Ekran koordinatında (imleç halkası vb.)
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    for (const o of this.screenOverlays) { ctx.save(); o(ctx); ctx.restore(); }
  }
}
