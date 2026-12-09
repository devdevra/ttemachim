// 플레이 스토어 대표 그림(1024×500): Codex 그림(assets/brand/codex/2-store-a.png) 왼쪽 빈 곳에 제목을 얹습니다.
// `node scripts/build-play-feature.mjs` (public/을 http로 띄운 상태에서 PORT=8770 기본). 결과: assets/brand/play-feature-1024x500.png
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = process.env.PORT || 8770;
const art = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'assets/brand/codex/2-store-a.png')).toString('base64');
const html = `<!doctype html><meta charset=utf-8><base href="http://localhost:${PORT}/"><link rel=stylesheet href="/wanted-sans.css"><link rel=stylesheet href="/pretendard.css"><style>
html,body{margin:0}.f{position:relative;width:1024px;height:500px;background:url(${art}) center/cover;color:#F7FBF0;overflow:hidden}
.t{position:absolute;left:72px;top:50%;transform:translateY(-50%)}
h1{margin:0;font:800 60px/1.18 'Wanted Sans Variable',sans-serif;letter-spacing:-.035em}h1 i{font-style:normal;color:#BCE7AC}
p{margin:18px 0 0;font:500 23px/1.45 'Pretendard Variable',Pretendard,sans-serif;color:#D6EBE3;letter-spacing:-.01em}
</style><div class=f><div class=t><h1>중요한 자리는,<br>때마침<i>.</i></h1><p>사주로 미팅과 하루를 챙기는 비서</p></div></div>`;
const { chromium } = require('playwright');
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1024, height: 500 } });
await p.goto(`http://localhost:${PORT}/manifest.webmanifest`); // 같은 출처라야 글꼴이 붙음
await p.setContent(html, { waitUntil: 'networkidle' });
await p.evaluate(async () => { await document.fonts.load("800 60px 'Wanted Sans Variable'", '중요한 자리는, 때마침.'); await document.fonts.load("500 23px 'Pretendard Variable'", '사주로 미팅과 하루를 챙기는 비서'); await document.fonts.ready; });
const OUT = path.join(ROOT, 'assets/brand/play-feature-1024x500.png');
await p.screenshot({ path: OUT, clip: { x: 0, y: 0, width: 1024, height: 500 } });
await b.close();
console.log(OUT);
