import { contextBridge, ipcRenderer } from 'electron';

export type OpenedImage = { path: string; name: string; bytes: Uint8Array };
export type SavedImage = { path: string; name: string };

const api = {
  openImage: (): Promise<OpenedImage | null> => ipcRenderer.invoke('open-image'),
  saveImage: (bytes: Uint8Array, suggested: string, path?: string): Promise<SavedImage | null> =>
    ipcRenderer.invoke('save-image', { bytes, suggested, path }),
  setTitle: (title: string) => ipcRenderer.invoke('set-title', title),
  setEdited: (edited: boolean) => ipcRenderer.invoke('set-edited', edited),
  onMenu: (fn: (cmd: string) => void) => { ipcRenderer.on('menu', (_e, cmd: string) => fn(cmd)); },
};

contextBridge.exposeInMainWorld('cam', api);

export type CamApi = typeof api;
