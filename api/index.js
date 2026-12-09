// Vercel 함수 입구. vercel.json의 rewrites가 /api, /mcp, /oauth, /auth, /.well-known, /login, /logout을 여기로 보냅니다.
// 화면 파일(public/)은 Vercel CDN이 바로 줍니다.
import { createApp } from '../server/app.js';
import { configFromEnv } from '../server/config.js';

// 앱 준비(저장소 읽기 포함)가 한 번 실패해도 그 인스턴스가 계속 고장 나지 않도록, 실패하면 다음 요청에서 다시 만듭니다.
let appP = null, preP = null;
const getApp = () => (appP ??= createApp(configFromEnv(process.env, { vercel: true })).catch(err => { appP = null; throw err; }));
// 프리런칭 전용 주소: 같은 저장소를 쓰는 앱을 그 주소 기준(publicUrl)으로 하나 더 만들어, 로그인·링크·MCP 주소가 모두 그 주소로 나가게 해요.
const PRE_URL = (process.env.TTEMACHIM_PRELAUNCH_URL ?? '').trim().replace(/\/+$/, '');
const PRE_HOST = PRE_URL ? new URL(PRE_URL).host : null;
const getPreApp = () => (preP ??= createApp({ ...configFromEnv(process.env, { vercel: true }), publicUrl: PRE_URL }).catch(err => { preP = null; throw err; }));

export default async function handler(req, res) {
  let app;
  const pre = PRE_HOST && String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').split(',')[0].trim().toLowerCase() === PRE_HOST;
  try { app = await (pre ? getPreApp() : getApp()); } catch (err) {
    console.error(err);
    res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '2' });
    return res.end(JSON.stringify({ error: '잠시 연결이 불안정해요. 다시 시도해 주세요.' }));
  }
  return app.handle(req, res);
}
