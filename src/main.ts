import './styles.css';
import { Doc, Renderer, Viewport } from './canvas/engine';
import { freezeElastic, startElastic } from './glass/glass';
import type { Point } from './shapes/geometry';
import { set, state, subscribe, type ToolId } from './state';
import { FillTool, PickerTool } from './tools/fill';
import { Freehand } from './tools/freehand';
import { SelectTool } from './tools/select';
import { ShapeTool } from './tools/shapes';
import { TextTool } from './tools/text';
import type { App, Tool } from './tools/types';
import { buildBar, buildDock, buildPalette, buildTitle, buildZoom, showShapeToast, TOOLS } from './ui/panels';

type CamApi = import('../electron/preload').CamApi;
const cam = (window as unknown as { cam?: CamApi }).cam;

// ——— Belge, görünüm, çizici ———
const canvas = document.getElementById('view') as HTMLCanvasElement;
const view = new Viewport();
const doc = new Doc(Math.round(innerWidth * view.dpr), Math.round(innerHeight * view.dpr));
const renderer = new Renderer(canvas, doc, view);
view.fit(doc.width, doc.height);

let previousTool: ToolId = 'brush';
const app: App = {
  doc, view, renderer,
  shapeToast: (shape, b) => {
    const a = view.toScreen({ x: b.x, y: b.y });
    showShapeToast(shape, { x: a.x, y: a.y, w: b.w * view.scale, h: b.h * view.scale });
  },
  setTool: (id) => selectTool(id),
  lastTool: () => previousTool,
};

const tools: Record<ToolId, Tool> = {
  brush: new Freehand(app, 'brush'),
  pencil: new Freehand(app, 'pencil'),
  eraser: new Freehand(app, 'eraser'),
  line: new ShapeTool(app, 'line'),
  rect: new ShapeTool(app, 'rect'),
  ellipse: new ShapeTool(app, 'ellipse'),
  fill: new FillTool(app),
  picker: new PickerTool(app),
  text: new TextTool(app),
  select: new SelectTool(app),
};
const tool = () => tools[state.tool];

function selectTool(id: ToolId) {
  if (id === state.tool) return;
  tool().finish?.();
  if (id === 'picker' && state.tool !== 'picker') previousTool = state.tool;
  set({ tool: id });
  canvas.style.cursor = tools[id].cursor;
  renderer.request();
}

// ——— Arayüz ———
document.body.appendChild(Object.assign(document.createElement('div'), { className: 'drag-strip' }));
buildDock(selectTool);
buildBar();
buildPalette();
const title = buildTitle(() => `${doc.width} × ${doc.height}`);
const zoomChip = buildZoom(command);
document.addEventListener('animationend', (e) => (e.target as HTMLElement).classList.remove('materialize'));
startElastic();

const syncChrome = () => {
  zoomChip.sync(view.zoom, doc.canUndo, doc.canRedo);
  title.sync();
};
doc.onChange = () => {
  set({ edited: doc.canUndo });
  syncChrome();
  renderer.request();
};
const viewChanged = view.onChange;
view.onChange = () => { viewChanged(); syncChrome(); renderer.request(); };
syncChrome();
subscribe((s, changed) => {
  if (changed.includes('edited')) cam?.setEdited(s.edited);
  if (changed.includes('fileName')) cam?.setTitle(`${s.fileName} — Cam Paint`);
  if (changed.includes('size') || changed.includes('tool')) renderer.request();
});
canvas.style.cursor = tool().cursor;

// ——— İmleç halkası (fırça boyutu) ———
let hover: { x: number; y: number } | null = null;
renderer.screenOverlays.add((ctx) => {
  const t = tool();
  if (!t.ring || !hover || spaceDown) return;
  const size = state.tool === 'pencil' ? Math.max(1, Math.round(state.size / 4)) : state.size;
  const r = Math.max(1.5, (size * view.dpr * view.scale) / 2);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.arc(hover.x, hover.y, r + 1, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(28,29,34,0.8)';
  ctx.beginPath(); ctx.arc(hover.x, hover.y, r, 0, Math.PI * 2); ctx.stroke();
});

// ——— İşaretçi olayları ———
let spaceDown = false;
let panning: { x: number; y: number } | null = null;
let activePointer: number | null = null;

canvas.addEventListener('pointerdown', (e) => {
  if (activePointer !== null) {
    // Başka bir parmak/kalem: yok say. Aynı işaretçi: önceki bırakma olayı kaybolmuş, o vuruşu bitir.
    if (e.pointerId !== activePointer) return;
    release(e);
  }
  try { canvas.setPointerCapture(e.pointerId); } catch { /* yakalama olmadan da çizilebilir */ }
  activePointer = e.pointerId;
  if (spaceDown || e.button === 1) {
    panning = { x: e.clientX, y: e.clientY };
    canvas.style.cursor = 'grabbing';
    return;
  }
  if (e.button !== 0) return;
  freezeElastic(true);
  tool().down(view.toDoc(e.clientX, e.clientY), e);
});

canvas.addEventListener('pointermove', (e) => {
  hover = { x: e.clientX, y: e.clientY };
  if (panning) {
    view.pan(e.clientX - panning.x, e.clientY - panning.y);
    panning = { x: e.clientX, y: e.clientY };
    return;
  }
  const p = view.toDoc(e.clientX, e.clientY);
  if (e.pointerId === activePointer || state.tool === 'select') tool().move(p, e);
  if (tool().ring) renderer.request();
});

function release(e: PointerEvent) {
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  freezeElastic(false);
  if (panning) {
    panning = null;
    canvas.style.cursor = spaceDown ? 'grab' : tool().cursor;
    return;
  }
  tool().up(view.toDoc(e.clientX, e.clientY), e);
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
// Yakalama bırakma olayı gelmeden düşerse (odak değişimi vb.) vuruş takılı kalmasın.
canvas.addEventListener('lostpointercapture', release);
canvas.addEventListener('pointerleave', () => { hover = null; renderer.request(); });

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) view.zoomBy(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
  else view.pan(-e.deltaX, -e.deltaY);
}, { passive: false });

addEventListener('resize', () => {
  const before = { w: view.width, h: view.height };
  renderer.resize();
  view.pan((view.width - before.w) / 2, (view.height - before.h) / 2);
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => renderer.resize());

// ——— Klavye ———
const keyTool = new Map(TOOLS.map((t) => [t.key.toLowerCase(), t.id]));

addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if (target.tagName === 'TEXTAREA' || (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range')) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod) {
    const k = e.key.toLowerCase();
    const map: Record<string, string> = { z: e.shiftKey ? 'redo' : 'undo', y: 'redo', s: e.shiftKey ? 'saveAs' : 'save', o: 'open', n: 'new', '=': 'zoomIn', '+': 'zoomIn', '-': 'zoomOut', '0': 'zoom100', '9': 'zoomFit' };
    if (map[k]) { e.preventDefault(); command(map[k]); }
    return;
  }
  if (tool().key?.(e)) { e.preventDefault(); return; }
  if (e.code === 'Space' && !e.repeat) {
    spaceDown = true;
    canvas.style.cursor = 'grab';
    renderer.request();
    e.preventDefault();
    return;
  }
  if (e.key === 'Escape') { tool().cancel?.(); return; }
  if (e.key === '[') { set({ size: Math.max(1, state.size - (state.size > 20 ? 4 : 1)) }); return; }
  if (e.key === ']') { set({ size: Math.min(100, state.size + (state.size >= 20 ? 4 : 1)) }); return; }
  const id = keyTool.get(e.key.toLowerCase());
  if (id) selectTool(id);
});
addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    spaceDown = false;
    canvas.style.cursor = panning ? 'grabbing' : tool().cursor;
    renderer.request();
  }
});

// ——— Komutlar (klavye, menü, çip) ———
async function command(c: string) {
  switch (c) {
    case 'undo': tool().finish?.(); doc.undo(); break;
    case 'redo': doc.redo(); break;
    case 'zoomIn': view.zoomBy(1.25); break;
    case 'zoomOut': view.zoomBy(0.8); break;
    case 'zoom100': view.setZoom(1); break;
    case 'zoomFit': view.fit(doc.width, doc.height, 24); break;
    case 'new':
      tool().finish?.();
      doc.commit({ x: 0, y: 0, w: doc.width, h: doc.height }, (ctx) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, doc.width, doc.height); });
      set({ fileName: 'Adsız', filePath: undefined });
      break;
    case 'open': await openImage(); break;
    case 'save': await save(false); break;
    case 'saveAs': await save(true); break;
  }
}
cam?.onMenu((c) => command(c));

async function openImage() {
  if (!cam) return;
  const file = await cam.openImage();
  if (!file) return;
  tool().finish?.();
  const ext = file.name.split('.').pop()?.toLowerCase();
  const type = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`;
  const bmp = await createImageBitmap(new Blob([file.bytes as BlobPart], { type }));
  doc.reset(bmp.width, bmp.height, bmp);
  view.fit(doc.width, doc.height, 24);
  set({ fileName: file.name, filePath: file.path, edited: false });
  syncChrome();
}

async function save(as: boolean) {
  if (!cam) return;
  tool().finish?.();
  const base = state.fileName.replace(/\.[^.]+$/, '');
  const path = as ? undefined : state.filePath;
  const isJpeg = /\.jpe?g$/i.test(path ?? '');
  const blob = await new Promise<Blob | null>((r) => doc.canvas.toBlob(r, isJpeg ? 'image/jpeg' : 'image/png', 0.92));
  if (!blob) return;
  let bytes = new Uint8Array(await blob.arrayBuffer());
  const res = await cam.saveImage(bytes, `${base}.png`, path);
  if (!res) return;
  // Diyalogda JPEG seçildiyse JPEG olarak yeniden yaz.
  if (!path && /\.jpe?g$/i.test(res.path)) {
    const jpg = await new Promise<Blob | null>((r) => doc.canvas.toBlob(r, 'image/jpeg', 0.92));
    if (jpg) { bytes = new Uint8Array(await jpg.arrayBuffer()); await cam.saveImage(bytes, res.name, res.path); }
  }
  set({ fileName: res.name, filePath: res.path, edited: false });
}

// ——— Uçtan uca testler için salt okunur durum ———
Object.assign(window, {
  __cam: {
    state,
    get steps() { return doc.steps; },
    get canRedo() { return doc.canRedo; },
    get zoom() { return view.zoom; },
    docSize: () => ({ w: doc.width, h: doc.height }),
    toScreen: (p: Point) => view.toScreen(p),
    pixel: (x: number, y: number) => Array.from(doc.ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data),
    lastShape: () => (tools[state.tool] as Freehand).last ?? null,
    lastRaw: () => (tools[state.tool] as Freehand).lastRaw ?? [],
  },
});
