# Cam Paint

Apple Liquid Glass arayüzlü, elle çizilen kaba şekli kusursuz şekle çeviren masaüstü Paint (Electron + Vite + TypeScript, Canvas 2D).

- Çalıştır: `npm start` · Paket: `npm run dist` → `release/mac-arm64/Cam Paint.app` (ardından `codesign --force --deep --sign -`)
- Testler: `npm test` (şekil tanıma), `npm run e2e` (uygulamayı açıp fareyle çizer; `APP="/yol/Cam Paint.app"` ile paketlenmiş sürüm)

| Yer | Ne |
|---|---|
| `src/shapes/recognize.ts` | Akıllı şekil (çizgi, ok, daire, elips, dikdörtgen, üçgen, çokgen); eşikler `CONFIG` |
| `src/shapes/morph.ts` | Ham → kusursuz şekil animasyonu ve çizimi |
| `src/glass/glass.ts` | Cam: yer değiştirme haritası + SVG kırılma, renk sapması, esneme |
| `src/canvas/engine.ts` | Belge, görünüm, bölge yamalı geri al (50 adım) |
| `src/tools/*` | Araçlar · `src/ui/panels.ts` dock, çubuk, palet, çipler |
| `electron/` | Pencere, menü, aç/kaydet diyalogları |
