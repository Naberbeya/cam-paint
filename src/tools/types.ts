import type { Doc, Rect, Renderer, Viewport } from '../canvas/engine';
import type { Point } from '../shapes/geometry';
import type { Shape } from '../shapes/recognize';
import { state, type ToolId, useColor } from '../state';

export type App = {
  doc: Doc;
  view: Viewport;
  renderer: Renderer;
  /** Şekil dönüşümü bildirimi (belge koordinatında sınır kutusu). */
  shapeToast: (shape: Shape, bounds: Rect) => void;
  setTool: (id: ToolId) => void;
  lastTool: () => ToolId;
};

export interface Tool {
  id: ToolId;
  cursor: string;
  /** İmlecin etrafında fırça boyutu halkası çizilsin mi? */
  ring?: boolean;
  down(p: Point, e: PointerEvent): void;
  move(p: Point, e: PointerEvent): void;
  up(p: Point, e: PointerEvent): void;
  /** Araç değişirken ya da Esc'de yarım işi bitir/iptal et. */
  finish?(): void;
  cancel?(): void;
  key?(e: KeyboardEvent): boolean;
}

/** Ayardaki kalınlık (CSS px) → belge pikseli. */
export const docWidth = (app: App, size = state.size) => Math.max(1, size * app.view.dpr);

export function pad(r: Rect, n: number): Rect {
  return { x: r.x - n, y: r.y - n, w: r.w + n * 2, h: r.h + n * 2 };
}

export function boundsOf(pts: Point[]): Rect {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Kalem çizgisini ayarlar ve rengi "son kullanılanlar"a işler. */
export function inkStyle(ctx: CanvasRenderingContext2D, width: number, color = state.color, opacity = state.opacity) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.globalAlpha = opacity;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

export const markUsed = () => useColor(state.color);

/** Noktalardan yumuşatılmış (orta nokta + ikinci derece eğri) yol. */
export function traceFreehand(ctx: CanvasRenderingContext2D, pts: Point[], smooth = true) {
  ctx.beginPath();
  if (!pts.length) return;
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) { ctx.lineTo(pts[0].x + 0.01, pts[0].y); return; }
  if (!smooth || pts.length < 3) {
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    return;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}
