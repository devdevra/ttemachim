// 때마침 웹 서버. 의존성 없이 node:http만 씁니다.
// 원칙: AI 키는 서버 메모리에만 두고 응답에 싣지 않습니다. 캘린더 변경은 승인 API로만 일어납니다.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSchedule } from '../src/assistant/proposals.js';
import { chatTurn } from '../src/assistant/agent.js';
import { createProvider } from '../src/ai/index.js';
import { fourPillars } from '../src/engine/pillars.js';
import { createMcpHandler } from './mcp.js';
import { memoryStore } from './store.js';
import { createOwnerAuth, allowAttempt, escapeHtml, page, PAGE_HEADERS } from './auth.js';
import { createOAuthServer, SCOPE } from './oauth.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const ELEMENT = ['wood', 'wood', 'fire', 'fire', 'earth', 'earth', 'metal', 'metal', 'water', 'water'];
const ELEMENT_KO = { wood: '목', fire: '화', earth: '토', metal: '금', water: '수' };
const TIE = { wood: '#398477', fire: '#D75D47', earth: '#CC943E', metal: '#D2D6DD', water: '#315B9B' };
const PROVIDER_LABEL = { demo: '체험 모드', claude: 'Claude' };

export const kstToday = (now = new Date()) => new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 10);

export function todayInfo(date) {
  const p = fourPillars({ date });
  const el = ELEMENT[p.day.stem];
  return { date, year: p.year.ko, month: p.month.ko, day: p.day.ko, hanja: `${p.year.hanja} ${p.month.hanja} ${p.day.hanja}`, element: el, elementKo: ELEMENT_KO[el], tie: TIE[el] };
}

/**
 * @param {object} [opts]
 * @param {string} [opts.dataFile] 내 컴퓨터 모드의 일정·제안 저장 위치(JSON). 키는 저장하지 않습니다.
 * @param {() => string} [opts.today] 'YYYY-MM-DD' (한국 날짜)
 * @param {object} [opts.ai] 서비스 AI 설정(운영자 키). { kind:'claude', model, effort } 또는 { kind:'demo' }. 키는 SDK가 ANTHROPIC_API_KEY에서 읽습니다.
 * @param {(cfg:object) => object} [opts.providerFactory]
 * @param {object} [opts.store] 키-값 저장소(store.js). persistent면 일정·설정도 그곳에 둡니다(배포용).
 * @param {string} [opts.publicUrl] 바깥에서 보이는 주소. OAuth issuer와 MCP 리소스 주소가 됩니다.
 * @param {string} [opts.ownerPassword] 설정하면 앱 로그인과 MCP OAuth 로그인이 켜집니다.
 * @param {string} [opts.secret] 세션 서명용 비밀값(32자 이상).
 * @param {boolean} [opts.trustProxy] 앞단 프록시(Vercel)가 넣은 x-real-ip/x-forwarded-for를 믿을지.
 */
export async function createApp({ dataFile, today = () => kstToday(), ai = { kind: 'demo' }, providerFactory = createProvider, publicUrl, mcpToken, store = memoryStore(), ownerPassword, secret, trustProxy = false } = {}) {
  const remote = !!store.persistent;
  if (remote && !ownerPassword) throw new Error('배포 저장소를 쓸 때는 TTEMACHIM_OWNER_PASSWORD가 꼭 필요합니다(아무나 일정에 접근하지 못하게).');
  if (ownerPassword && !publicUrl) throw new Error('로그인을 켜려면 TTEMACHIM_PUBLIC_URL이 필요합니다.');
  const auth = ownerPassword ? createOwnerAuth({ password: ownerPassword, secret, secure: publicUrl.startsWith('https://') }) : null;
  const clientIp = req => (trustProxy ? (req.headers['x-real-ip'] ?? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()) : '') || req.socket?.remoteAddress || 'unknown';
  const oauth = auth ? createOAuthServer({ base: publicUrl, auth, store, clientIp }) : null;

  let saved = { events: [], proposals: [] };
  if (dataFile && !remote) { try { saved = JSON.parse(await readFile(dataFile, 'utf8')); } catch { /* 처음 실행 */ } }
  let schedule = createSchedule(saved);
  // 서비스 AI는 운영자가 정한 하나(기본 Claude Haiku 5.5)만 씁니다. 사용자가 AI를 연결하지 않습니다.
  const providerCfg = ai;
  const provider = providerFactory(providerCfg);
  let history = [];
  let busy = false;

  // 배포 모드: 요청마다 저장소에서 읽고, 바뀌면 다시 씁니다(함수 인스턴스끼리 메모리를 나누지 않으므로).
  const DOC = 'state';
  const load = async () => {
    if (!remote) return;
    const d = (await store.get(DOC)) ?? {};
    schedule = createSchedule(d.schedule ?? { events: [], proposals: [] });
    history = d.history ?? [];
  };
  const persist = async () => {
    const { events, proposals } = schedule.snapshot();
    if (remote) return store.set(DOC, { schedule: { events, proposals }, history });
    if (!dataFile) return;
    await mkdir(dirname(dataFile), { recursive: true });
    await writeFile(dataFile, JSON.stringify({ events, proposals }, null, 2));
  };
  const publicProvider = () => ({ kind: providerCfg.kind, label: PROVIDER_LABEL[providerCfg.kind] ?? providerCfg.kind, model: provider.model ?? null, effort: provider.effort ?? null });
  const mcpInfo = () => ({ url: `${publicUrl ?? 'http://127.0.0.1:8787'}/mcp`, oauth: !!oauth });
  const state = () => {
    const t = today();
    const from = `${t}T00:00:00+09:00`, to = new Date(Date.parse(from) + 14 * 864e5).toISOString();
    return { today: todayInfo(t), events: schedule.listEvents(from, to), pending: schedule.pending(), provider: publicProvider(), login: !!auth, mcp: mcpInfo() };
  };

  const routes = {
    'GET /api/state': async () => [200, state()],
    'POST /api/chat': async body => {
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 2000) return [400, { error: '보낼 말을 2,000자 안으로 적어 주세요.' }];
      if (busy) return [409, { error: '앞의 말에 답하는 중이에요. 잠시 뒤에 다시 보내 주세요.' }];
      busy = true;
      try {
        const r = await chatTurn({ provider, schedule, history, userText: text, today: today() });
        // 다음 턴에 쓸 기록. 사용자 말 경계에서 잘라 도구 호출과 결과가 짝을 잃지 않게 합니다.
        const starts = r.messages.map((m, i) => (m.role === 'user' ? i : -1)).filter(i => i >= 0);
        history = r.messages.slice(starts.length > 6 ? starts[starts.length - 6] : 0);
        await persist();
        return [200, { reply: r.reply, proposals: r.proposals, stop: r.stop }];
      } catch (err) {
        const msg = { auth: '마침이의 AI 연결에 문제가 생겼어요. 잠시 뒤에 다시 시도해 주세요.', rate_limit: 'AI 사용량이 잠시 몰렸어요. 조금 뒤에 다시 시도해 주세요.', network: 'AI 서버에 닿지 않아요. 연결을 확인해 주세요.' }[err.code] ?? '답을 만들지 못했어요. 다시 시도해 주세요.';
        return [502, { error: msg, code: err.code ?? 'unknown' }];
      } finally { busy = false; }
    }
  };

  const mcp = createMcpHandler({
    getSchedule: () => schedule, today, persist, appUrl: publicUrl ?? 'http://127.0.0.1:8787', token: mcpToken,
    ...(oauth ? { verifyToken: t => oauth.verifyAccessToken(t), resourceMetadataUrl: oauth.prmUrl, scope: SCOPE } : {})
  });
  const sameOrigin = req => { const o = req.headers.origin; return !o || o === 'null' || (publicUrl && o === new URL(publicUrl).origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o); };
  const loginPage = (res, code, next, error) => {
    res.writeHead(code, PAGE_HEADERS);
    res.end(page('로그인', `<h1>때마침 로그인</h1><p class="muted">마침이가 기다리고 있어요.</p>${error ? `<p class="auth-error" role="alert">${escapeHtml(error)}</p>` : ''}<form method="post" action="/login" class="auth-form"><input type="hidden" name="next" value="${escapeHtml(next)}"><label for="pw">비밀번호</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus><button type="submit" class="btn primary">들어가기</button></form>`));
  };
  const safeNext = n => (typeof n === 'string' && /^\/(?![\/\\])/.test(n) ? n : '/');

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const send = (code, obj, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(obj)); };
    const redirect = to => { res.writeHead(302, { location: to, 'cache-control': 'no-store' }); res.end(); };
    try {
      if (oauth && await oauth.handle(req, res, url)) return;
      if (url.pathname === '/login') {
        if (!auth) return redirect('/');
        if (req.method === 'GET') return auth.ownerFromRequest(req) ? redirect(safeNext(url.searchParams.get('next'))) : loginPage(res, 200, safeNext(url.searchParams.get('next')));
        if (req.method !== 'POST') return send(405, { error: 'GET과 POST만 됩니다.' });
        if (!sameOrigin(req)) return send(403, { error: '허용되지 않은 요청입니다.' });
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 4096) return send(413, { error: '요청이 너무 큽니다.' }); }
        const form = Object.fromEntries(new URLSearchParams(raw));
        const next = safeNext(form.next);
        if (!(await allowAttempt(store, clientIp(req), 'login', 10, 900))) return loginPage(res, 429, next, '시도가 너무 많아요. 15분 뒤에 다시 해 주세요.');
        if (!auth.checkPassword(form.password)) return loginPage(res, 401, next, '비밀번호가 맞지 않아요.');
        res.writeHead(302, { location: next, 'set-cookie': auth.sessionCookie(), 'cache-control': 'no-store' });
        return res.end();
      }
      if (url.pathname === '/logout' && req.method === 'POST') {
        if (!auth) return redirect('/');
        res.writeHead(302, { location: '/login', 'set-cookie': auth.clearCookie(), 'cache-control': 'no-store' });
        return res.end();
      }
      if (url.pathname === '/mcp') { await load(); return mcp(req, res); }
      // 로그인 문: 앱 API는 주인만. 첫 화면은 로그인으로 보냅니다(배포에서는 CDN이 주므로 화면 쪽에서도 401을 보고 이동).
      if (auth && !auth.ownerFromRequest(req)) {
        if (url.pathname.startsWith('/api/')) return send(401, { error: '로그인이 필요해요.', login: '/login' });
        if (url.pathname === '/' || url.pathname === '/index.html') return redirect('/login');
      }
      if (url.pathname.startsWith('/api/')) await load();
      if (url.pathname.startsWith('/api/')) {
        if (req.method === 'POST') {
          // 다른 사이트의 폼 전송을 막기 위해 JSON과 전용 헤더를 요구합니다.
          if (!/^application\/json/.test(req.headers['content-type'] ?? '') || req.headers['x-ttemachim'] !== '1') return send(403, { error: '허용되지 않은 요청입니다.' });
        }
        let body = {};
        if (req.method === 'POST') {
          let raw = '';
          for await (const chunk of req) { raw += chunk; if (raw.length > 16384) return send(413, { error: '요청이 너무 큽니다.' }); }
          try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { error: 'JSON 형식이 아닙니다.' }); }
        }
        const m = /^\/api\/proposals\/([\w-]+)\/(approve|decline)$/.exec(url.pathname);
        if (m && req.method === 'POST') {
          try {
            if (m[2] === 'approve') { const event = schedule.approve(m[1], Number(body.option)); await persist(); return send(200, { event }); }
            schedule.decline(m[1]); await persist(); return send(200, { ok: true });
          } catch (err) { return send(err instanceof RangeError ? 404 : 409, { error: err.message }); }
        }
        const route = routes[`${req.method} ${url.pathname}`];
        if (!route) return send(404, { error: '없는 주소입니다.' });
        const [code, obj] = await route(body);
        return send(code, obj);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'GET만 됩니다.' });
      const rel = normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)).replace(/^([/\\])+/, '');
      if (rel.startsWith('..')) return send(404, { error: '없는 파일입니다.' });
      const file = join(PUBLIC, rel);
      const data = await readFile(file).catch(() => null);
      if (!data) return send(404, { error: '없는 파일입니다.' });
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:" });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch (err) {
      console.error(err);
      send(500, { error: '서버 오류입니다.' });
    }
  }
  return { handle, get schedule() { return schedule; }, state, load };
}
