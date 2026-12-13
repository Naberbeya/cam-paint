import type { Point } from '../shapes/geometry';
import { state } from '../state';
import { type App, type Tool, markUsed } from './types';

const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", sans-serif';
const LINE = 1.2;

/** Metin: tıklanan yere yazı kutusu açar; Enter (Shift+Enter yeni satır) ya da dışarı tıklama yazar, Esc vazgeçer. */
export class TextTool implements Tool {
  id = 'text' as const;
  cursor = 'text';
  private box: HTMLTextAreaElement | null = null;
  private at: Point | null = null;

  constructor(private app: App) {
    app.view.onChange = chain(app.view.onChange, () => this.place());
  }

  private fontPx() { return state.textSize * this.app.view.dpr; }

  down(p: Point, e: PointerEvent) {
    if (this.box) { this.finish(); return; }
    e.preventDefault();
    this.at = p;
    const box = document.createElement('textarea');
    box.className = 'text-input';
    box.spellcheck = false;
    box.rows = 1;
    box.addEventListener('input', () => this.place());
    box.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { this.cancel(); }
      else if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); this.finish(); }
    });
    box.addEventListener('blur', () => setTimeout(() => this.finish(), 0));
    document.body.appendChild(box);
    this.box = box;
    this.place();
    setTimeout(() => box.focus(), 0);
  }
  move() {}
  up() {}

  /** Kutunun ekrandaki konumu ve boyutu yakınlaştırmaya göre güncellenir. */
  private place() {
    const { box, at } = this;
    if (!box || !at) return;
    const v = this.app.view;
    const s = v.toScreen(at);
    const px = this.fontPx() * v.scale;
    box.style.left = `${s.x - 2}px`;
    box.style.top = `${s.y - 2}px`;
    box.style.font = `600 ${px}px ${FONT}`;
    box.style.color = state.color;
    box.style.opacity = String(Math.max(0.35, state.opacity));
    const lines = box.value.split('\n');
    const m = document.createElement('canvas').getContext('2d')!;
    m.font = `600 ${px}px ${FONT}`;
    const w = Math.max(40, ...lines.map((l) => m.measureText(l || ' ').width)) + 12;
    box.style.width = `${w}px`;
    box.style.height = `${lines.length * px * LINE + 6}px`;
  }

  finish() {
    const { box, at } = this;
    if (!box || !at) return;
    this.box = null;
    this.at = null;
    const text = box.value.replace(/\s+$/, '');
    box.remove();
    if (!text) return;
    const size = this.fontPx();
    const font = `600 ${size}px ${FONT}`;
    const lines = text.split('\n');
    const m = this.app.doc.ctx;
    m.font = font;
    const w = Math.max(...lines.map((l) => m.measureText(l).width));
    const region = { x: at.x - 4, y: at.y - 4, w: w + 8, h: lines.length * size * LINE + 8 };
    this.app.doc.commit(region, (ctx) => {
      ctx.font = font;
      ctx.fillStyle = state.color;
      ctx.globalAlpha = state.opacity;
      ctx.textBaseline = 'top';
      lines.forEach((l, i) => ctx.fillText(l, at.x, at.y + i * size * LINE + size * 0.1));
    });
    markUsed();
    this.app.renderer.request();
  }

  cancel() {
    this.box?.remove();
    this.box = null;
    this.at = null;
  }
}

function chain(a: () => void, b: () => void) {
  return () => { a(); b(); };
}
