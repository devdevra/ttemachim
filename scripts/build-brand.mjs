// 때마침 로고(마침이 얼굴, 2026-12-07 제이크 선택 D안)에서 앱 아이콘·스플래시 파일을 만듭니다.
// 한 곳(PARTS)만 고치고 `node scripts/build-brand.mjs`를 돌리면 SVG·안드로이드 벡터·PNG가 모두 다시 나옵니다.
// PNG는 Playwright(크로미움)로 그립니다.
// 좌표는 안드로이드 적응형 아이콘 108 캔버스. 그림은 가운데 지름 66 안전 원 안에 둡니다.
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = p => path.join(ROOT, p);

export const COLOR = { teal: '#09695D', bg: '#F5F7F4', ink: '#152D32', cream: '#F7FBF0', navy: '#22385E', coral: '#E8735A', gold: '#E0B354', cheek: '#F2A5A0', mint: '#BCE7AC' };
// 순서대로 그립니다(뒤가 위).
export const PARTS = [
  { el: [54, 63, 20, 20], fill: 'cream' },              // 얼굴
  { rect: [40, 27, 28, 19, 7], fill: 'navy' },          // 모자 윗부분
  { rect: [40, 39, 28, 4, 0], fill: 'coral' },          // 모자 띠
  { el: [54, 34, 3.85, 3.85], fill: 'gold' },           // 시계 배지 테
  { el: [54, 34, 2.55, 2.55], fill: 'cream' },          // 시계 배지
  { el: [54, 46, 29, 5], fill: 'navy' },                // 챙
  { el: [47.5, 61, 2, 2.7], fill: 'ink' },              // 눈
  { el: [60.5, 61, 2, 2.7], fill: 'ink' },
  { smile: [49.5, 67.5, 58.5, 67.5, 2.67], stroke: 'ink', width: 2.2 }, // 입
  { el: [43.5, 66.5, 3, 1.8], fill: 'cheek', alpha: 0.85 }, // 볼
  { el: [64.5, 66.5, 3, 1.8], fill: 'cheek', alpha: 0.85 },
];
const n = v => +v.toFixed(3);
const ellD = ([cx, cy, rx, ry]) => `M${n(cx - rx)},${n(cy)}a${rx},${ry} 0 1,0 ${n(2 * rx)},0a${rx},${ry} 0 1,0 ${n(-2 * rx)},0z`;
const rectD = ([x, y, w, h, r]) => r ? `M${x + r},${y}h${w - 2 * r}a${r},${r} 0 0,1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0,1 ${-r},${r}h${-(w - 2 * r)}a${r},${r} 0 0,1 ${-r},${-r}v${-(h - 2 * r)}a${r},${r} 0 0,1 ${r},${-r}z` : `M${x},${y}h${w}v${h}h${-w}z`;
const smileD = ([x0, y0, x1, y1, d]) => `M${x0},${y0}C${n(x0 + (x1 - x0) / 3)},${n(y0 + d)} ${n(x0 + 2 * (x1 - x0) / 3)},${n(y1 + d)} ${x1},${y1}`;
const dOf = p => p.el ? ellD(p.el) : p.rect ? rectD(p.rect) : smileD(p.smile);

export function fgSvgInner() {
  return PARTS.map(p => p.stroke
    ? `<path d="${dOf(p)}" fill="none" stroke="${COLOR[p.stroke]}" stroke-width="${p.width}" stroke-linecap="round"/>`
    : `<path d="${dOf(p)}" fill="${COLOR[p.fill]}"${p.alpha ? ` fill-opacity="${p.alpha}"` : ''}/>`).join('');
}
const svg = (inner, vb = '0 0 108 108', extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}"${extra}>${inner}</svg>`;
const vdColor = (c, a = 1) => '#' + Math.round(a * 255).toString(16).padStart(2, '0').toUpperCase() + COLOR[c].slice(1).toUpperCase();
function vectorDrawable(parts, { mono = false } = {}) {
  const body = parts.map(p => p.stroke
    ? `    <path android:pathData="${dOf(p)}" android:strokeColor="${mono ? '#FF000000' : vdColor(p.stroke)}" android:strokeWidth="${p.width}" android:strokeLineCap="round" android:fillColor="#00000000"/>`
    : `    <path android:pathData="${dOf(p)}" android:fillColor="${mono ? '#FF000000' : vdColor(p.fill, p.alpha || 1)}"/>`).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- scripts/build-brand.mjs 에서 만든 파일입니다. 직접 고치지 말고 스크립트를 고쳐 주세요. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
${body}
</vector>
`;
}
// 안드로이드 13 테마 아이콘(한 색): 얼굴에서 눈·입을 뚫고 모자는 그대로.
function monochrome() {
  const face = `${ellD([54, 63, 20, 20])}${ellD([47.5, 61, 2, 2.7])}${ellD([60.5, 61, 2, 2.7])}M49.4,66.6C51.5,69.9 56.5,69.9 58.6,66.6C58.9,67.4 59.1,68.2 58.6,68.9C55.9,71.9 52.1,71.9 49.4,68.9C48.9,68.2 49.1,67.4 49.4,66.6z`;
  const hat = rectD([40, 27, 28, 19, 7]) + ellD([54, 46, 29, 5]);
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- scripts/build-brand.mjs 에서 만든 파일입니다(안드로이드 13 테마 아이콘). -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
    <path android:pathData="${face}" android:fillColor="#FF000000" android:fillType="evenOdd"/>
    <path android:pathData="${hat}" android:fillColor="#FF000000"/>
</vector>
`;
}

const FG = fgSvgInner();
const files = {
  'assets/brand/machimi-mark-fg.svg': svg(FG),
  'assets/brand/machimi-mark.svg': svg(`<rect width="108" height="108" fill="${COLOR.teal}"/>${FG}`),
  'public/assets/brand-mark.svg': svg(`<title>때마침</title><rect x="20" y="20" width="68" height="68" rx="20.4" fill="${COLOR.teal}"/>${FG}`, '20 20 68 68', ' fill="none"'),
  'android/app/src/main/res/drawable/ic_launcher_foreground.xml': vectorDrawable(PARTS),
  'android/app/src/main/res/drawable/ic_launcher_monochrome.xml': monochrome(),
  'android/app/src/main/res/drawable/splash_icon.xml': vectorDrawable(PARTS),
  // 앱 안 스플래시 첫 장면(Lottie 0프레임과 같음, 360×640 = dp). public/splash.js가 Lottie 뜨기 전에 먼저 보여 줍니다.
  'public/assets/brand/splash-frame0.svg': svg(`<g transform="translate(180 320) scale(2.2222) translate(-54 -54)"><circle cx="54" cy="54" r="36" fill="${COLOR.teal}"/>${FG}</g>`, '0 0 360 640'),
};
for (const [p, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(out(p)), { recursive: true }); fs.writeFileSync(out(p), c); }

// PNG: [경로, 크기, 모양] 모양: full(꽉 채움), round(원), legacy(둥근 사각, 투명 모서리), fg(투명 바탕 전경만)
const RES = 'android/app/src/main/res';
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const pngs = [
  ['public/icons/icon-192.png', 192, 'legacy'], ['public/icons/icon-512.png', 512, 'legacy'],
  ['public/icons/icon-maskable-512.png', 512, 'full'], ['public/icons/apple-touch-icon.png', 180, 'full'],
  ['assets/brand/play-store-icon-512.png', 512, 'full'],
];
for (const [d, k] of Object.entries(dens)) {
  pngs.push([`${RES}/mipmap-${d}/ic_launcher.png`, 48 * k, 'legacy'], [`${RES}/mipmap-${d}/ic_launcher_round.png`, 48 * k, 'round']);
}
const { chromium } = require('playwright');
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [p, size, shape] of pngs) {
  // 런처 아이콘은 108 캔버스 중 가운데 72(보이는 부분)를 씁니다.
  const vb = shape === 'fg' ? '0 0 108 108' : '18 18 72 72';
  const bg = shape === 'fg' ? '' : `<rect width="108" height="108" fill="${COLOR.teal}"/>`;
  const radius = shape === 'round' ? '50%' : shape === 'legacy' ? '22%' : '0';
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}div{width:${size}px;height:${size}px;border-radius:${radius};overflow:hidden}svg{display:block;width:100%;height:100%}</style><div>${svg(bg + FG, vb)}</div>`);
  fs.mkdirSync(path.dirname(out(p)), { recursive: true });
  await page.screenshot({ path: out(p), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}
await browser.close();
console.log('brand files:', Object.keys(files).length + pngs.length);
