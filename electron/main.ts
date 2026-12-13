import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

let win: BrowserWindow | null = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 620,
    title: 'Cam Paint',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 20, y: 18 },
    vibrancy: 'under-window',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.loadFile(path.join(__dirname, '../dist/index.html'));
  win.once('ready-to-show', () => win?.show());
  // Uygulama içinden dış bağlantı açılmaz; açılırsa varsayılan tarayıcıya gider.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

const send = (cmd: string) => () => win?.webContents.send('menu', cmd);

function buildMenu() {
  // Kısayolları sayfa kendisi işler; menü yalnızca gösterir (registerAccelerator: false).
  const item = (label: string, cmd: string, accelerator?: string): Electron.MenuItemConstructorOptions =>
    ({ label, click: send(cmd), accelerator, registerAccelerator: false });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu', label: 'Cam Paint' },
    {
      label: 'Dosya',
      submenu: [
        item('Yeni', 'new', 'CmdOrCtrl+N'),
        item('Aç…', 'open', 'CmdOrCtrl+O'),
        { type: 'separator' },
        item('Kaydet', 'save', 'CmdOrCtrl+S'),
        item('Farklı Kaydet…', 'saveAs', 'Shift+CmdOrCtrl+S'),
        { type: 'separator' },
        { role: 'close', label: 'Pencereyi Kapat' },
      ],
    },
    {
      label: 'Düzen',
      submenu: [
        item('Geri Al', 'undo', 'CmdOrCtrl+Z'),
        item('Yinele', 'redo', 'Shift+CmdOrCtrl+Z'),
      ],
    },
    {
      label: 'Görünüm',
      submenu: [
        item('Yakınlaştır', 'zoomIn', 'CmdOrCtrl+='),
        item('Uzaklaştır', 'zoomOut', 'CmdOrCtrl+-'),
        item('Gerçek Boyut', 'zoom100', 'CmdOrCtrl+0'),
        item('Pencereye Sığdır', 'zoomFit', 'CmdOrCtrl+9'),
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Tam Ekran' },
      ],
    },
    { role: 'windowMenu', label: 'Pencere' },
  ]));
}

const IMAGE_FILTERS = [{ name: 'Görüntü', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }];

ipcMain.handle('open-image', async () => {
  if (!win) return null;
  const res = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: IMAGE_FILTERS });
  if (res.canceled || !res.filePaths[0]) return null;
  const file = res.filePaths[0];
  const buf = await readFile(file);
  return { path: file, name: path.basename(file), bytes: new Uint8Array(buf) };
});

ipcMain.handle('save-image', async (_e, args: { bytes: Uint8Array; path?: string; suggested: string }) => {
  if (!win) return null;
  let target = args.path;
  if (!target) {
    const res = await dialog.showSaveDialog(win, {
      defaultPath: args.suggested,
      filters: [{ name: 'PNG', extensions: ['png'] }, { name: 'JPEG', extensions: ['jpg', 'jpeg'] }],
    });
    if (res.canceled || !res.filePath) return null;
    target = res.filePath;
  }
  await writeFile(target, Buffer.from(args.bytes));
  return { path: target, name: path.basename(target) };
});

ipcMain.handle('set-title', (_e, title: string) => win?.setTitle(title));
ipcMain.handle('set-edited', (_e, edited: boolean) => win?.setDocumentEdited(edited));

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => app.quit());
