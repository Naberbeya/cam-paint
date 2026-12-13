// Electron ile SVG'yi 1024 PNG'ye çevirir: electron build/render-icon.cjs <svg> <png>
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const [svg, png] = process.argv.slice(-2);
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  const data = fs.readFileSync(svg, 'utf8');
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<html><body style="margin:0;background:transparent">${data}</body></html>`));
  await new Promise((r) => setTimeout(r, 400));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 });
  fs.writeFileSync(png, img.resize({ width: 1024, height: 1024 }).toPNG());
  app.quit();
});
