// `npx cap sync|copy android` 뒤에 Capacitor가 부르는 훅(package.json "capacitor:copy:after").
// 앱 안에 넣지 않아도 되는 큰 파일을 복사본에서 지워 APK·AAB를 줄입니다. 원본 public/은 그대로.
// - assets/tarot/lg: 타로 큰 그림 79장(약 27MB). 앱은 서버(https://ttemachim.vercel.app)에서 받아 씀(app.js tarotSrc).
// - assets/landing: 소개 랜딩(machimi.vercel.app) 전용 영상·그림(약 6MB). 앱 화면은 쓰지 않음.
import fs from 'fs';
import path from 'path';
if ((process.env.CAPACITOR_PLATFORM_NAME || 'android') !== 'android') process.exit(0);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const WEB = path.join(ROOT, 'android/app/src/main/assets/public');
const TRIM = ['assets/tarot/lg', 'assets/landing'];
const size = p => { const st = fs.statSync(p); return st.isDirectory() ? fs.readdirSync(p).reduce((a, f) => a + size(path.join(p, f)), 0) : st.size; };
let saved = 0;
for (const rel of TRIM) {
  const p = path.join(WEB, rel);
  if (!fs.existsSync(p)) continue;
  saved += size(p);
  fs.rmSync(p, { recursive: true, force: true });
}
console.log(`[android-trim] 앱 복사본에서 ${(saved / 1048576).toFixed(1)}MB 뺌`);
