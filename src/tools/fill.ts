import type { Point } from '../shapes/geometry';
import { set, state } from '../state';
import { type App, type Tool, markUsed } from './types';

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const rgbToHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

/** Kova: tolerans içindeki bitişik pikselleri satır taramasıyla doldurur. */
export class FillTool implements Tool {
  id = 'fill' as const;
  cursor = 'crosshair';
  constructor(private app: App) {}

  down(p: Point) {
    const { doc } = this.app;
    const x0 = Math.floor(p.x), y0 = Math.floor(p.y);
    const W = doc.width, H = doc.height;
    if (x0 < 0 || y0 < 0 || x0 >= W || y0 >= H) return;
    const img = doc.ctx.getImageData(0, 0, W, H);
    const d = img.data;
    const start = (y0 * W + x0) * 4;
    const [sr, sg, sb, sa] = [d[start], d[start + 1], d[start + 2], d[start + 3]];
    const [fr, fg, fb] = hexToRgb(state.color);
    const alpha = state.opacity;
    const tol = (state.tolerance / 100) * 255;
    const match = (i: number) =>
      Math.abs(d[i] - sr) <= tol && Math.abs(d[i + 1] - sg) <= tol && Math.abs(d[i + 2] - sb) <= tol && Math.abs(d[i + 3] - sa) <= tol;
    const seen = new Uint8Array(W * H);
    let minX = x0, maxX = x0, minY = y0, maxY = y0;
    const stack: number[] = [x0, y0];
    while (stack.length) {
      const y = stack.pop()!, x = stack.pop()!;
      let l = x;
      while (l >= 0 && !seen[y * W + l] && match((y * W + l) * 4)) l--;
      l++;
      let r = x;
      while (r < W && !seen[y * W + r] && match((y * W + r) * 4)) r++;
      r--;
      if (r < l) continue;
      for (let i = l; i <= r; i++) {
        seen[y * W + i] = 1;
        for (const ny of [y - 1, y + 1]) {
          if (ny < 0 || ny >= H) continue;
          const k = ny * W + i;
          if (!seen[k] && match(k * 4)) stack.push(i, ny);
        }
      }
      minX = Math.min(minX, l); maxX = Math.max(maxX, r);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const region = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
    doc.commit(region, (ctx) => {
      const part = ctx.getImageData(region.x, region.y, region.w, region.h);
      const pd = part.data;
      for (let y = 0; y < region.h; y++) {
        for (let x = 0; x < region.w; x++) {
          if (!seen[(y + region.y) * W + x + region.x]) continue;
          const i = (y * region.w + x) * 4;
          pd[i] = Math.round(pd[i] * (1 - alpha) + fr * alpha);
          pd[i + 1] = Math.round(pd[i + 1] * (1 - alpha) + fg * alpha);
          pd[i + 2] = Math.round(pd[i + 2] * (1 - alpha) + fb * alpha);
          pd[i + 3] = 255;
        }
      }
      ctx.putImageData(part, region.x, region.y);
    });
    markUsed();
    this.app.renderer.request();
  }
  move() {}
  up() {}
}

/** Damlalık: tıklanan pikselin rengini alır, önceki araca döner. */
export class PickerTool implements Tool {
  id = 'picker' as const;
  cursor = 'crosshair';
  constructor(private app: App) {}
  down(p: Point) {
    const { doc } = this.app;
    const x = Math.floor(p.x), y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return;
    const [r, g, b] = doc.ctx.getImageData(x, y, 1, 1).data;
    set({ color: rgbToHex(r, g, b) });
  }
  move(p: Point, e: PointerEvent) { if (e.buttons) this.down(p); }
  up() { this.app.setTool(this.app.lastTool()); }
}
