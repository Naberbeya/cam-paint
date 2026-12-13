export type ToolId = 'brush' | 'pencil' | 'eraser' | 'line' | 'rect' | 'ellipse' | 'fill' | 'picker' | 'text' | 'select';

export type State = {
  tool: ToolId;
  color: string;
  size: number;      // CSS px, %100 yakınlaştırmada
  opacity: number;   // 0–1
  tolerance: number; // 0–100, kova
  textSize: number;  // CSS px
  smart: boolean;
  recent: string[];
  fileName: string;
  filePath?: string;
  edited: boolean;
};

const listeners = new Set<(s: State, changed: (keyof State)[]) => void>();

export const state: State = {
  tool: 'brush',
  color: '#2F6BFF',
  size: 12,
  opacity: 0.9,
  tolerance: 32,
  textSize: 32,
  smart: true,
  recent: [],
  fileName: 'Adsız',
  edited: false,
};

export function set(patch: Partial<State>) {
  const changed = (Object.keys(patch) as (keyof State)[]).filter((k) => state[k] !== patch[k]);
  if (!changed.length) return;
  Object.assign(state, patch);
  for (const fn of listeners) fn(state, changed);
}

export function subscribe(fn: (s: State, changed: (keyof State)[]) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Kullanılan rengi "Son kullanılanlar"ın başına ekler. */
export function useColor(color: string) {
  const c = color.toUpperCase();
  const recent = [c, ...state.recent.filter((r) => r !== c)].slice(0, 8);
  if (recent.join() !== state.recent.join()) set({ recent });
}
