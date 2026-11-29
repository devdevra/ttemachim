// 때마침 웹 서버. 의존성 없이 node:http만 씁니다.
// 원칙: AI 키는 서버 메모리에만 두고 응답에 싣지 않습니다. 캘린더 변경은 승인 API로만 일어납니다.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSchedule } from '../src/assistant/proposals.js';
import { chatTurn } from '../src/assistant/agent.js';
import { createProvider, maskKey } from '../src/ai/index.js';
import { CLAUDE_DEFAULT_MODEL } from '../src/ai/claude.js';
import { PRESETS } from '../src/ai/openai-compatible.js';
import { fourPillars } from '../src/engine/pillars.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const ELEMENT = ['wood', 'wood', 'fire', 'fire', 'earth', 'earth', 'metal', 'metal', 'water', 'water'];
const ELEMENT_KO = { wood: '목', fire: '화', earth: '토', metal: '금', water: '수' };
const TIE = { wood: '#398477', fire: '#D75D47', earth: '#CC943E', metal: '#D2D6DD', water: '#315B9B' };
const PROVIDER_LABEL = { demo: '체험 모드', claude: 'Claude', ...Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, v.label])) };

export const kstToday = (now = new Date()) => new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 10);

export function todayInfo(date) {
  const p = fourPillars({ date });
  const el = ELEMENT[p.day.stem];
  return { date, year: p.year.ko, month: p.month.ko, day: p.day.ko, hanja: `${p.year.hanja} ${p.month.hanja} ${p.day.hanja}`, element: el, elementKo: ELEMENT_KO[el], tie: TIE[el] };
}

/**
 * @param {object} [opts]
 * @param {string} [opts.dataFile] 일정·제안 저장 위치(JSON). 키는 저장하지 않습니다.
 * @param {() => string} [opts.today] 'YYYY-MM-DD' (한국 날짜)
 * @param {(cfg:object) => object} [opts.providerFactory]
 */
export async function createApp({ dataFile, today = () => kstToday(), providerFactory = createProvider } = {}) {
  let saved = { events: [], proposals: [] };
  if (dataFile) { try { saved = JSON.parse(await readFile(dataFile, 'utf8')); } catch { /* 처음 실행 */ } }
  const schedule = createSchedule(saved);
  let providerCfg = { kind: 'demo' };
  let provider = providerFactory(providerCfg);
  let history = [];
  let busy = false;

  const persist = async () => {
    if (!dataFile) return;
    const { events, proposals } = schedule.snapshot();
    await mkdir(dirname(dataFile), { recursive: true });
    await writeFile(dataFile, JSON.stringify({ events, proposals }, null, 2));
  };
  const publicProvider = () => ({ kind: providerCfg.kind, label: PROVIDER_LABEL[providerCfg.kind], model: provider.model ?? null, baseUrl: providerCfg.kind === 'custom' ? providerCfg.baseUrl : null, key: providerCfg.apiKey ? maskKey(providerCfg.apiKey) : null });
  const state = () => {
    const t = today();
    const from = `${t}T00:00:00+09:00`, to = new Date(Date.parse(from) + 14 * 864e5).toISOString();
    return { today: todayInfo(t), events: schedule.listEvents(from, to), pending: schedule.pending(), provider: publicProvider(), kinds: Object.keys(PROVIDER_LABEL).map(k => ({ kind: k, label: PROVIDER_LABEL[k], defaultModel: k === 'claude' ? CLAUDE_DEFAULT_MODEL : null })) };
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
        const msg = { auth: '연결한 AI 키가 맞지 않아요. 설정에서 다시 넣어 주세요.', rate_limit: 'AI 사용량이 잠시 몰렸어요. 조금 뒤에 다시 시도해 주세요.', network: 'AI 서버에 닿지 않아요. 연결을 확인해 주세요.' }[err.code] ?? '답을 만들지 못했어요. 다시 시도해 주세요.';
        return [502, { error: msg, code: err.code ?? 'unknown' }];
      } finally { busy = false; }
    },
    'POST /api/settings/provider': async body => {
      const kind = body.kind;
      if (!(kind in PROVIDER_LABEL)) return [400, { error: '알 수 없는 연결 방식입니다.' }];
      const keepKey = kind === providerCfg.kind && !body.apiKey ? providerCfg.apiKey : undefined;
      const cfg = { kind, apiKey: (typeof body.apiKey === 'string' && body.apiKey.trim()) || keepKey, model: (typeof body.model === 'string' && body.model.trim()) || (kind === 'claude' ? CLAUDE_DEFAULT_MODEL : undefined), baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl.trim() : undefined };
      if (kind !== 'demo' && !cfg.apiKey && !(kind === 'custom' && /^http:\/\/(localhost|127\.0\.0\.1)/.test(cfg.baseUrl ?? ''))) return [400, { error: 'API 키를 넣어 주세요.' }];
      try { provider = providerFactory(cfg); } catch (err) { return [400, { error: err.message }]; }
      providerCfg = cfg; history = [];
      return [200, { provider: publicProvider() }];
    }
  };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const send = (code, obj, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(obj)); };
    try {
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
  return { handle, schedule, state };
}
