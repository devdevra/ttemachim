// 실행: npm start  (기본 http://127.0.0.1:8787)
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { configFromEnv } from './config.js';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';
const cfg = configFromEnv(process.env, { defaultUrl: `http://${host}:${port}` });
const app = await createApp(cfg);
createServer(app.handle).listen(port, host, () => console.log(`때마침: ${cfg.publicUrl}  (MCP: ${cfg.publicUrl}/mcp${cfg.ownerPassword ? ', OAuth 로그인 켜짐' : ''})`));
