// Vercel 함수 입구. vercel.json의 rewrites가 /api, /mcp, /oauth, /.well-known, /login, /logout을 여기로 보냅니다.
// 화면 파일(public/)은 Vercel CDN이 바로 줍니다.
import { createApp } from '../server/app.js';
import { configFromEnv } from '../server/config.js';

const appP = createApp(configFromEnv(process.env, { vercel: true }));

export default async function handler(req, res) {
  const app = await appP;
  return app.handle(req, res);
}
