import type { Rect } from '../canvas/engine';
import { glass } from '../glass/glass';
import { SHAPE_LABEL, type Shape } from '../shapes/recognize';
import { set, state, subscribe, type ToolId } from '../state';
import { icon } from './icons';
import { Spring } from './spring';

export const TOOLS: { id: ToolId; name: string; key: string; icon: string }[] = [
  { id: 'brush', name: 'Fırça', key: 'B', icon: 'brush' },
  { id: 'pencil', name: 'Kalem', key: 'P', icon: 'pencil' },
  { id: 'eraser', name: 'Silgi', key: 'E', icon: 'eraser' },
  { id: 'line', name: 'Düz çizgi', key: 'L', icon: 'line' },
  { id: 'rect', name: 'Dikdörtgen', key: 'R', icon: 'rect' },
  { id: 'ellipse', name: 'Elips', key: 'O', icon: 'ellipse' },
  { id: 'fill', name: 'Kova', key: 'G', icon: 'fill' },
  { id: 'picker', name: 'Damlalık', key: 'I', icon: 'picker' },
  { id: 'text', name: 'Metin', key: 'T', icon: 'text' },
  { id: 'select', name: 'Seçim / taşı', key: 'V', icon: 'select' },
];

const COLORS = ['#1C1D22', '#FFFFFF', '#FF3B30', '#FF6B4A', '#FF9500', '#FFC83D', '#34C759', '#3FB37F', '#00B8D9', '#2F6BFF', '#8E5CF7', '#FF4FA3'];

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style') el.setAttribute('style', String(v));
    else el.setAttribute(k, String(v));
  }
  el.append(...children);
  return el;
}

// ——— İpucu balonu ———
const tip = h('div', { class: 'tip', role: 'tooltip' });
document.body.appendChild(tip);
let tipTimer = 0;
function showTip(target: HTMLElement, name: string, key: string) {
  clearTimeout(tipTimer);
  tipTimer = window.setTimeout(() => {
    tip.replaceChildren(name, h('kbd', {}, key));
    const r = target.getBoundingClientRect();
    tip.style.left = `${r.right + 10}px`;
    tip.style.top = `${r.top + r.height / 2 - 14}px`;
    tip.classList.add('show');
  }, 350);
}
function hideTip() {
  clearTimeout(tipTimer);
  tip.classList.remove('show');
}

// ——— Araç dock'u ———
export function buildDock(onPick: (id: ToolId) => void) {
  const dock = glass(h('nav', { class: 'dock materialize', 'aria-label': 'Araçlar' }), 'heavy');
  const drop = h('div', { class: 'drop' });
  dock.appendChild(drop);
  const buttons = new Map<ToolId, HTMLButtonElement>();
  TOOLS.forEach((t, i) => {
    if (i === 3 || i === 6) dock.appendChild(h('div', { class: 'sep' }));
    const b = h('button', {
      class: 'btn', 'aria-label': `${t.name} (${t.key})`, 'aria-pressed': 'false', 'data-tool': t.id, html: icon(t.icon),
      onclick: () => onPick(t.id),
      onpointerenter: (e: PointerEvent) => showTip(e.currentTarget as HTMLElement, t.name, t.key),
      onpointerleave: hideTip,
    }) as HTMLButtonElement;
    buttons.set(t.id, b);
    dock.appendChild(b);
  });
  document.body.appendChild(dock);
  // Damla yayla seçili aracın altına kayar; kayarken hafif uzar.
  let spring: Spring | null = null;
  spring = new Spring(0, (y) => {
    const stretch = 1 + Math.min(0.18, Math.abs(spring?.velocity ?? 0) / 4000);
    drop.style.transform = `translateY(${y}px) scaleY(${stretch.toFixed(3)})`;
  });
  const sync = (immediate = false) => {
    for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === state.tool));
    const b = buttons.get(state.tool)!;
    spring!.set(b.offsetTop, immediate);
  };
  requestAnimationFrame(() => sync(true));
  subscribe((_, changed) => { if (changed.includes('tool')) sync(); });
  return dock;
}

// ——— Bağlam çubuğu ———
type SliderKey = 'size' | 'opacity' | 'tolerance' | 'textSize';
const SLIDERS: Record<SliderKey, { label: string; min: number; max: number; accent: string; fmt: (v: number) => string; get: () => number; put: (v: number) => void }> = {
  size: { label: 'Kalınlık', min: 1, max: 100, accent: '#F2522E', fmt: (v) => `${v} px`, get: () => state.size, put: (v) => set({ size: v }) },
  opacity: { label: 'Opaklık', min: 5, max: 100, accent: '#2F6BFF', fmt: (v) => `%${v}`, get: () => Math.round(state.opacity * 100), put: (v) => set({ opacity: v / 100 }) },
  tolerance: { label: 'Tolerans', min: 0, max: 100, accent: '#3FB37F', fmt: (v) => `%${v}`, get: () => state.tolerance, put: (v) => set({ tolerance: v }) },
  textSize: { label: 'Boyut', min: 8, max: 160, accent: '#8E5CF7', fmt: (v) => `${v} px`, get: () => state.textSize, put: (v) => set({ textSize: v }) },
};

function slider(key: SliderKey) {
  const c = SLIDERS[key];
  const id = `s-${key}`;
  const out = h('output', { for: id });
  const input = h('input', { id, type: 'range', min: c.min, max: c.max, step: 1, style: `--accent:${c.accent}`, 'data-key': key }) as HTMLInputElement;
  const show = (v: number) => {
    input.value = String(v);
    input.style.setProperty('--p', `${((v - c.min) / (c.max - c.min)) * 100}%`);
    out.textContent = c.fmt(v);
  };
  show(c.get());
  input.addEventListener('input', () => { show(Number(input.value)); c.put(Number(input.value)); });
  input.addEventListener('keydown', (e) => e.stopPropagation());
  const el = h('div', { class: 'slider' }, h('label', { for: id }, c.label), input, out);
  return Object.assign(el, { sync: () => show(c.get()) });
}

export function buildBar() {
  const bar = glass(h('div', { class: 'bar materialize', role: 'toolbar', 'aria-label': 'Araç ayarları' }), 'light');
  document.body.appendChild(bar);
  let sliders: ReturnType<typeof slider>[] = [];
  const render = () => {
    const t = TOOLS.find((x) => x.id === state.tool)!;
    sliders = [];
    const sl = (k: SliderKey) => { const s = slider(k); sliders.push(s); return s; };
    const parts: (Node | string)[] = [h('span', { class: 'name' }, t.name)];
    switch (state.tool) {
      case 'brush': case 'pencil': {
        parts.push(sl('size'), sl('opacity'), h('div', { class: 'vsep' }));
        const sw = h('button', {
          class: 'smart', role: 'switch', 'aria-checked': String(state.smart), 'aria-label': 'Akıllı şekil',
          html: `${icon('wand')}<span>Akıllı şekil</span><i class="switch"></i>`,
          onclick: () => set({ smart: !state.smart }),
        });
        parts.push(sw);
        break;
      }
      case 'eraser': parts.push(sl('size')); break;
      case 'line': case 'rect': case 'ellipse':
        parts.push(sl('size'), sl('opacity'), h('span', { class: 'hint' }, 'Shift: orantılı · Option: merkezden'));
        break;
      case 'fill': parts.push(sl('tolerance'), sl('opacity')); break;
      case 'picker': parts.push(h('span', { class: 'hint' }, 'Renk almak için tuvale tıklayın')); break;
      case 'text':
        parts.push(sl('textSize'), sl('opacity'), h('span', { class: 'hint' }, 'Enter: yaz · Shift+Enter: yeni satır'));
        break;
      case 'select': parts.push(h('span', { class: 'hint' }, 'Seçmek için sürükleyin · Delete: sil · Enter: bırak')); break;
    }
    bar.replaceChildren(...parts);
  };
  render();
  subscribe((s, changed) => {
    if (changed.includes('tool')) render();
    else if (changed.some((k) => k in SLIDERS)) sliders.forEach((x) => x.sync());
    if (changed.includes('smart')) bar.querySelector('.smart')?.setAttribute('aria-checked', String(s.smart));
  });
  return bar;
}

// ——— Renk paleti ———
export function buildPalette() {
  const picker = h('input', { type: 'color', 'aria-label': 'Özel renk', value: state.color.toLowerCase() }) as HTMLInputElement;
  picker.addEventListener('input', () => set({ color: picker.value.toUpperCase() }));
  const current = h('label', { class: 'current', title: 'Özel renk seçin' }, picker);
  const hex = h('div', { class: 'hex' });
  const grid = h('div', { class: 'grid', role: 'group', 'aria-label': 'Renkler' });
  const swatch = (c: string) => h('button', { class: 'swatch', style: `--c:${c}`, 'aria-label': c, 'aria-pressed': 'false', 'data-color': c, onclick: () => set({ color: c }) });
  COLORS.forEach((c) => grid.appendChild(swatch(c)));
  const recent = h('div', { class: 'recent', role: 'group', 'aria-label': 'Son kullanılanlar' });
  const pal = glass(h('section', { class: 'palette materialize', 'aria-label': 'Renk paleti' },
    h('div', { class: 'head' }, current, h('div', {}, h('h2', {}, 'Renk seçin'), hex)),
    grid,
    h('div', { class: 'label' }, 'Son kullanılanlar'),
    recent,
  ), 'heavy');
  document.body.appendChild(pal);
  const sync = () => {
    current.style.setProperty('--c', state.color);
    hex.textContent = state.color;
    picker.value = state.color.toLowerCase();
    pal.querySelectorAll<HTMLElement>('.swatch').forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.color === state.color)));
  };
  const syncRecent = () => {
    recent.replaceChildren(...(state.recent.length ? state.recent.map(swatch) : [h('span', { class: 'empty' }, 'Çizdikçe burada görünür')]));
    sync();
  };
  syncRecent();
  subscribe((_, changed) => {
    if (changed.includes('recent')) syncRecent();
    else if (changed.includes('color')) sync();
  });
  return pal;
}

// ——— Başlık çipi ———
export function buildTitle(size: () => string) {
  const name = h('b');
  const dims = h('span');
  const chip = glass(h('div', { class: 'title-chip materialize' }, h('i', { class: 'dot' }), name, dims), 'light');
  chip.dataset.elastic = 'off';
  document.body.appendChild(chip);
  const sync = () => {
    name.textContent = state.fileName;
    dims.textContent = size();
    chip.classList.toggle('edited', state.edited);
  };
  sync();
  subscribe(sync);
  return { chip, sync };
}

// ——— Geri al / yakınlaştırma çipi ———
export function buildZoom(cmd: (c: string) => void) {
  const btn = (name: string, label: string, c: string) =>
    h('button', { class: 'btn', 'aria-label': label, title: label, html: icon(name), onclick: () => cmd(c) }) as HTMLButtonElement;
  const undo = btn('undo', 'Geri al (⌘Z)', 'undo');
  const redo = btn('redo', 'Yinele (⇧⌘Z)', 'redo');
  const pct = h('button', { class: 'btn pct', title: 'Pencereye sığdır (⌘9)', onclick: () => cmd('zoomFit') }, '%100');
  const chip = glass(h('div', { class: 'zoom materialize' },
    undo, redo, h('div', { class: 'vsep' }), btn('minus', 'Uzaklaştır (⌘−)', 'zoomOut'), pct, btn('plus', 'Yakınlaştır (⌘+)', 'zoomIn')), 'light');
  document.body.appendChild(chip);
  return {
    sync(zoom: number, canUndo: boolean, canRedo: boolean) {
      pct.textContent = `%${Math.round(zoom * 100)}`;
      undo.disabled = !canUndo;
      redo.disabled = !canRedo;
    },
  };
}

// ——— Akıllı şekil bildirimi ———
let activeToast: HTMLElement | null = null;
export function showShapeToast(shape: Shape, screen: Rect) {
  activeToast?.remove();
  const el = glass(h('div', { class: 'toast materialize', role: 'status' },
    h('i', { class: 'ico', html: icon(shape.kind === 'line' || shape.kind === 'arrow' ? 'line' : shape.kind === 'rect' ? 'rect' : 'circle', 2.4) }),
    `${SHAPE_LABEL[shape.kind]} dönüştürüldü`,
    h('span', {}, '⌘Z ham çizgi'),
  ), 'light');
  el.dataset.elastic = 'off';
  document.body.appendChild(el);
  const w = el.offsetWidth, hgt = el.offsetHeight;
  let x = screen.x + screen.w / 2 - w / 2;
  let y = screen.y + screen.h + 22;
  if (y + hgt > innerHeight - 90) y = screen.y - hgt - 22;
  x = Math.max(100, Math.min(innerWidth - w - 260, x));
  y = Math.max(110, y);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  activeToast = el;
  setTimeout(() => {
    el.classList.add('leaving');
    setTimeout(() => { el.remove(); if (activeToast === el) activeToast = null; }, 260);
  }, 2400);
}
