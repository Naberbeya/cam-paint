// Uçtan uca: Electron'u başlatır, fareyle gerçek vuruşlar çizer, akıllı şekil + geri al + kaydet/aç'ı doğrular.
import { _electron as electron } from 'playwright';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'e2e', 'out');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// APP=/yol/Cam Paint.app verilirse paketlenmiş uygulama test edilir.
const bundle = process.env.APP;
const app = bundle
  ? await electron.launch({ executablePath: path.join(bundle, 'Contents/MacOS/Cam Paint'), args: [] })
  : await electron.launch({ args: [root], cwd: root });
console.log(`Test edilen: ${bundle ?? 'geliştirme sürümü'}`);
const page = await app.firstWindow();
// Gerçek fare imleci pencerenin üstündeyse macOS ek pointermove gönderir ve vuruşu bozar; testte yok say.
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setIgnoreMouseEvents(true));
const network = [];
page.on('request', (r) => { if (!/^(file|data|blob|devtools):/.test(r.url())) network.push(r.url()); });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.waitForFunction(() => window.__cam);
await page.waitForTimeout(700);

const cam = (fn, arg) => page.evaluate(fn, arg);
async function waitFile(f, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const b = await readFile(f).catch(() => null);
    if (b && b.length) return b;
    await page.waitForTimeout(100);
  }
  return null;
}
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;

async function stroke(points, stepDelay = 4) {
  await page.mouse.move(points[0].x, points[0].y);
  await page.mouse.down();
  for (const p of points.slice(1)) {
    await page.mouse.move(p.x, p.y);
    if (stepDelay) await page.waitForTimeout(stepDelay);
  }
  await page.mouse.up();
}

const roughCircle = (cx, cy, r) => Array.from({ length: 70 }, (_, i) => {
  const a = (i / 69) * Math.PI * 2 * 1.05 - 1.2;
  const w = 1 + Math.sin(a * 3) * 0.05;
  return { x: cx + Math.cos(a) * r * w + rnd() * 4, y: cy + Math.sin(a) * r * w + rnd() * 4 };
});

await page.screenshot({ path: path.join(out, '01-bos.png') });

// Cam efekti gerçekten kırılma filtresi kullanıyor mu?
const glassInfo = await cam(() => {
  const dock = document.querySelector('.dock');
  const bd = getComputedStyle(dock, '::before').backdropFilter;
  return { bd, filters: document.querySelectorAll('filter[id^="glass-"] feDisplacementMap').length };
});
check('Cam paneller SVG kırılma filtresi kullanıyor', /url\(.*glass-/.test(glassInfo.bd) && glassInfo.filters >= 3 * 4, `${glassInfo.filters} displacement katmanı`);

// Olay kaydı: ilk vuruş kaybolursa nedenini görmek için.
await page.evaluate(() => {
  window.__log = [];
  for (const t of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture']) {
    addEventListener(t, (e) => window.__log.push(`${t} id=${e.pointerId} btn=${e.button} target=${e.target.id || e.target.className}`), true);
  }
});
// 1) Kaba daire → tam daire
const before = await cam(() => window.__cam.steps);
const circlePts = roughCircle(560, 430, 110);
await stroke(circlePts);
await page.waitForTimeout(80);
const toastShot = page.screenshot({ path: path.join(out, '02-daire-donusum.png') });
await page.waitForTimeout(350);
await toastShot;
const shape = await cam(() => window.__cam.lastShape());
check('Kaba daire tam daireye dönüştü', shape?.shape.kind === 'circle', JSON.stringify(shape?.shape.kind));
if (shape?.shape.kind !== 'circle') {
  console.log('olay kaydı:', await cam(() => window.__log.slice(0, 12)));
  const { writeFile } = await import('node:fs/promises');
  await writeFile(path.join(out, 'daire-ham.json'), JSON.stringify(await cam(() => window.__cam.lastRaw())));
}
const steps1 = await cam(() => window.__cam.steps);
check('Dönüşüm iki geri alma adımı ekledi', steps1 - before === 2, `${steps1 - before}`);
const toastText = await cam(() => document.querySelector('.toast')?.textContent ?? '');
check('Dönüşüm bildirimi göründü', toastText.includes('Daireye dönüştürüldü'), toastText);

if (shape?.shape.kind === 'circle') {
  const { c, r } = shape.shape;
  const onCircle = await cam(([c, r]) => window.__cam.pixel(c.x + r, c.y), [c, r]);
  check('Kusursuz daire tuvalde çizili', onCircle[0] < 200 || onCircle[1] < 200, onCircle.join(','));
  const center = await cam(([c]) => window.__cam.pixel(c.x, c.y), [c]);
  check('Daire içi boş kaldı', center.slice(0, 3).every((v) => v === 255), center.join(','));
}

// Ham çizginin başladığı nokta (belge koordinatı) — ham hâlde mürekkep olmalı.
const rawStart = await cam(([p]) => {
  const v = window.__cam;
  const z = v.toScreen({ x: 0, y: 0 });
  const one = v.toScreen({ x: 1, y: 0 });
  const s = one.x - z.x;
  return { x: (p.x - z.x) / s, y: (p.y - z.y) / s };
}, [circlePts[5]]);

await page.keyboard.press('Meta+z');
await page.waitForTimeout(60);
const afterUndo1 = await cam(() => window.__cam.steps);
const rawPixel = await cam(([p]) => window.__cam.pixel(p.x, p.y), [rawStart]);
check('İlk ⌘Z ham çizgiye döndü', afterUndo1 === steps1 - 1 && rawPixel[2] > rawPixel[0] && rawPixel[0] < 200, rawPixel.join(','));
await page.screenshot({ path: path.join(out, '03-ham-cizgi.png') });
await page.keyboard.press('Meta+z');
await page.waitForTimeout(60);
const rawGone = await cam(([p]) => window.__cam.pixel(p.x, p.y), [rawStart]);
check('İkinci ⌘Z vuruşu sildi', rawGone.slice(0, 3).every((v) => v === 255), rawGone.join(','));
await page.keyboard.press('Meta+Shift+z');
await page.keyboard.press('Meta+Shift+z');
await page.waitForTimeout(60);
check('⇧⌘Z iki adımı yineledi', (await cam(() => window.__cam.steps)) === steps1);

// 2) Titrek çizgi → düz çizgi
await stroke(Array.from({ length: 50 }, (_, i) => ({ x: 260 + i * 10, y: 300 - i * 1.7 + Math.sin(i / 3) * 3 + rnd() * 2 })));
await page.waitForTimeout(350);
check('Titrek çizgi düz çizgiye dönüştü', (await cam(() => window.__cam.lastShape()))?.shape.kind === 'line');

// 3) Karalama dokunulmaz
await page.locator('.swatch[data-color="#FF3B30"]').first().click();
check('Paletten renk seçildi', (await cam(() => window.__cam.state.color)) === '#FF3B30');
const s0 = await cam(() => window.__cam.steps);
const scribble = [];
let p = { x: 1000, y: 520 }, ang = 0;
for (let i = 0; i < 90; i++) { ang += rnd() * 1.8; p = { x: p.x + Math.cos(ang) * 7, y: p.y + Math.sin(ang) * 7 }; scribble.push(p); }
await stroke(scribble);
await page.waitForTimeout(300);
check('Karalama ham kaldı', (await cam(() => window.__cam.lastShape())) === null && (await cam(() => window.__cam.steps)) === s0 + 1);

// Pencerenin üst kenarından başlayan vuruş da çizilmeli (sürükleme alanı yalnız trafik ışıkları + başlık).
const sTop = await cam(() => window.__cam.steps);
await stroke(Array.from({ length: 20 }, (_, i) => ({ x: 300 + i * 6, y: 14 + i * 2 })));
await page.waitForTimeout(250);
const topHit = await cam(() => document.elementFromPoint(300, 14)?.id);
check('Üst kenardan başlayan vuruş çizildi (üstte sürükleme alanı yok)', (await cam(() => window.__cam.steps)) > sTop && topHit === 'view', topHit);

// Bırakma olayı kaybolsa bile sonraki vuruş çalışmalı.
await page.mouse.move(700, 600);
await page.mouse.down();
await page.mouse.move(720, 610);
await page.evaluate(() => document.getElementById('view').releasePointerCapture(1));
const sLost = await cam(() => window.__cam.steps);
check('Yakalama düşünce vuruş takılmadan kaydedildi', sLost > sTop);
await page.mouse.up();
const sNext = await cam(() => window.__cam.steps);
await stroke(Array.from({ length: 15 }, (_, i) => ({ x: 760 + i * 5, y: 640 + i * 3 })));
await page.waitForTimeout(250);
check('Sonraki vuruş normal çalıştı', (await cam(() => window.__cam.steps)) > sNext);

// 4) Kaba kare → dikdörtgen (sarı)
await page.locator('.swatch[data-color="#FFC83D"]').first().click();
const sq = [];
const corners = [[900, 160], [1120, 166], [1116, 330], [903, 326], [904, 168]];
for (let k = 0; k < 4; k++) for (let i = 0; i < 14; i++) {
  const t = i / 14, a = corners[k], b = corners[k + 1];
  sq.push({ x: a[0] + (b[0] - a[0]) * t + rnd() * 3, y: a[1] + (b[1] - a[1]) * t + rnd() * 3 });
}
await stroke(sq);
await page.waitForTimeout(350);
check('Kaba kare dikdörtgene dönüştü', (await cam(() => window.__cam.lastShape()))?.shape.kind === 'rect');

// 5) Akıllı şekil kapalıyken dönüşüm yok
await page.locator('.smart').click();
check('Akıllı şekil anahtarı kapandı', (await cam(() => window.__cam.state.smart)) === false);
await stroke(roughCircle(1200, 600, 60));
await page.waitForTimeout(250);
check('Kapalıyken daire ham kaldı', (await cam(() => window.__cam.lastShape())) === null);
await page.locator('.smart').click();

// 6) Diğer araçlar: kısayol + çizim
await page.keyboard.press('r');
check('R kısayolu dikdörtgen aracını seçti', (await cam(() => window.__cam.state.tool)) === 'rect');
await stroke([{ x: 300, y: 600 }, { x: 360, y: 650 }, { x: 420, y: 700 }]);
await page.keyboard.press('g');
await page.locator('.swatch[data-color="#34C759"]').first().click();
await page.mouse.click(360, 650);
await page.waitForTimeout(100);
const filled = await cam(() => {
  const v = window.__cam; const z = v.toScreen({ x: 0, y: 0 }); const s = v.toScreen({ x: 1, y: 0 }).x - z.x;
  return v.pixel((360 - z.x) / s, (650 - z.y) / s);
});
check('Kova dikdörtgenin içini doldurdu', filled[1] > 150 && filled[0] < 120, filled.join(','));
await page.keyboard.press('i');
await page.mouse.click(360, 650);
const picked = await cam(() => `${window.__cam.state.color} ${window.__cam.state.tool}`);
check('Damlalık dolgu rengini aldı ve önceki araca döndü', picked === `#${filled.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()} fill`, picked);
await page.keyboard.press('b');
check('Son kullanılanlar doldu', (await page.locator('.recent .swatch').count()) >= 3);

// 7) Yakınlaştırma
const z0 = await cam(() => window.__cam.zoom);
await page.keyboard.press('Meta+=');
check('⌘+ yakınlaştırdı', (await cam(() => window.__cam.zoom)) > z0);
await page.keyboard.press('Meta+0');
check('⌘0 %100', Math.abs((await cam(() => window.__cam.zoom)) - 1) < 0.001);
await page.keyboard.press('Meta+9');
await page.waitForTimeout(150);

// Damla seçili aracın altına oturdu mu?
await page.waitForTimeout(700);
const drop = await cam(() => {
  const d = document.querySelector('.drop').getBoundingClientRect();
  const b = document.querySelector('.dock .btn[aria-pressed="true"]').getBoundingClientRect();
  return { d: Math.round(d.top), b: Math.round(b.top), tool: document.querySelector('.dock .btn[aria-pressed="true"]').dataset.tool };
});
check('Seçili araç damlası fırçanın altında', drop.tool === 'brush' && Math.abs(drop.d - drop.b) <= 1, JSON.stringify(drop));

// Cam kırılmasını görmek için panellerin altından renkli kalın çizgiler geç.
await page.evaluate(() => { window.__cam.state.smart = false; });
await page.locator('.swatch[data-color="#8E5CF7"]').first().click();
await page.keyboard.press('b');
for (let i = 0; i < 6; i++) await page.keyboard.press(']');
const sizeShown = await cam(() => document.querySelector('.bar output')?.textContent);
check('] kısayolu kalınlığı artırdı ve çubuk güncellendi', sizeShown === `${await cam(() => window.__cam.state.size)} px` && sizeShown !== '12 px', sizeShown);
await stroke(Array.from({ length: 40 }, (_, i) => ({ x: 160 - i * 3, y: 260 + i * 16 })));
await page.locator('.swatch[data-color="#FF6B4A"]').first().click();
await stroke(Array.from({ length: 60 }, (_, i) => ({ x: 1080 - i * 12, y: 20 + i * 1.2 + Math.sin(i / 5) * 10 })));
await page.locator('.swatch[data-color="#2F6BFF"]').first().click();
await stroke(Array.from({ length: 40 }, (_, i) => ({ x: 1150 + i * 8, y: 820 - i * 3 })));
await page.mouse.move(1300, 700);
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(out, '04-son-durum.png') });
await page.evaluate(() => { window.__cam.state.smart = true; });

// 8) Kaydet / aç (diyaloglar ana süreçte taklit edilir)
const pngPath = path.join(out, 'kayit.png');
const jpgPath = path.join(out, 'kayit.jpg');
await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, pngPath);
await page.keyboard.press('Meta+s');
const png = await waitFile(pngPath);
await page.waitForFunction(() => window.__cam.state.fileName === 'kayit.png', null, { timeout: 5000 }).catch(() => {});
check('⌘S PNG kaydetti', !!png && png[0] === 0x89 && png[1] === 0x50, png ? `${png.length} bayt` : 'dosya yok');
check('Başlık dosya adını aldı', (await cam(() => window.__cam.state.fileName)) === 'kayit.png');
await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, jpgPath);
await page.keyboard.press('Meta+Shift+s');
await page.waitForFunction(() => window.__cam.state.fileName === 'kayit.jpg', null, { timeout: 5000 }).catch(() => {});
const jpg = await waitFile(jpgPath);
check('⇧⌘S JPEG kaydetti', !!jpg && jpg[0] === 0xff && jpg[1] === 0xd8, jpg ? `${jpg.length} bayt` : 'dosya yok');
await page.keyboard.press('Meta+n');
await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, pngPath);
const sizeBefore = await cam(() => window.__cam.docSize());
await page.keyboard.press('Meta+o');
await page.waitForTimeout(600);
const opened = await cam(() => ({ size: window.__cam.docSize(), name: window.__cam.state.fileName, steps: window.__cam.steps }));
check('⌘O PNG açtı', opened.name === 'kayit.png' && opened.size.w === sizeBefore.w && opened.steps === 0, JSON.stringify(opened));

check('Konsol hatası yok', errors.length === 0, errors.join(' | '));
check('İnternete hiç istek yok', network.length === 0, network.join(' | '));
await app.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} kontrol geçti`);
process.exit(failed.length ? 1 : 0);
