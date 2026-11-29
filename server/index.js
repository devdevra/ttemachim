// 실행: npm start  (기본 http://127.0.0.1:8787)
import { createServer } from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';
const dataFile = process.env.TTEMACHIM_DATA ?? join(dirname(fileURLToPath(import.meta.url)), '..', '.data', 'state.json');
const fixedToday = process.env.TTEMACHIM_TODAY; // 시연·테스트용 날짜 고정(YYYY-MM-DD)

const publicUrl = process.env.TTEMACHIM_PUBLIC_URL?.replace(/\/+$/, ''); // OAuth 되돌아올 주소(배포 시)
const mcpToken = process.env.TTEMACHIM_MCP_TOKEN; // 설정하면 /mcp에 Bearer 토큰이 필요합니다
const app = await createApp({ dataFile, publicUrl: publicUrl ?? `http://${host}:${port}`, mcpToken, ...(fixedToday ? { today: () => fixedToday } : {}) });
createServer(app.handle).listen(port, host, () => console.log(`때마침: http://${host}:${port}  (MCP: /mcp)`));
