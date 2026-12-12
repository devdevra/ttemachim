// 때마침 웹 서버. 의존성 없이 node:http만 씁니다.
// 원칙: AI 키는 서버 메모리에만 두고 응답에 싣지 않습니다. 캘린더 변경은 승인 API로만 일어납니다.
// 여러 사용자: 요청마다 로그인한 사람의 아이디로 그 사람 저장 공간(users.js)만 열어서 씁니다. 로그인이 없는 내 컴퓨터 모드는 'local' 한 사람입니다.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSchedule } from '../src/assistant/proposals.js';
import { chatTurn } from '../src/assistant/agent.js';
import { ruleTurn } from '../src/assistant/rulebot.js';
import { ruleGate, fixedReplyOf } from '../src/assistant/scope.js';
import { eventsBlock } from '../src/assistant/blocks.js';
import { randomUUID } from 'node:crypto';
import { createProvider } from '../src/ai/index.js';
import { SERVICE_MODEL } from '../src/ai/claude.js';
import { fourPillars } from '../src/engine/pillars.js';
import { lunarToSolar, lunarMonths, solarToLunar } from '../src/engine/lunar.js';
import { holidayName } from '../src/content/holidays.js';
import { natalChart } from '../src/engine/chart.js';
import { personalToday, compatTaste } from '../src/content/today.js';
import { flowLayers } from '../src/content/flow.js';
import { meetingAdvice, dailyBriefing, birthFromProfile, kstParts, KINDS, DRESSES, KIND_KO as KIND_KO_SERVER } from '../src/content/meeting.js';
import { buildStorySnapshot, pickPrimary, SAJU_VOICES, ACT_SCENES, weekStory } from '../src/content/story.js';
import { compatCard, findTimes, dayPillarIndex, natalPillars, pillarOf, cleanPersonInfo, infoTags, bizTips, RELS, ROLES, STYLES } from '../src/content/people.js';
import { createShare, sharePage, shareText, shareIcs, gcalUrl, ShareError } from './share.js';
import { meetingTaste } from '../src/content/guest.js';
import { randomBytes } from 'node:crypto';
import { dailyTarot, meetingTarot } from '../src/content/tarot.js';
import { yearlyFortune, fortuneYearFor } from '../src/content/fortune.js';
import { monthFlow } from '../src/content/month.js';
import { createWeather, WeatherError } from './weather.js';
import { createMcpHandler } from './mcp.js';
import { createMcpKeys, McpKeyError } from './mcpkeys.js';
import { memoryStore } from './store.js';
import { createAuth, allowAttempt, escapeHtml, page, PAGE_HEADERS } from './auth.js';
import { createUsers } from './users.js';
import { createReferrals, RefError, CODE_RE, GIFT_RE } from './referrals.js';
import { createPrelaunch } from './prelaunch.js';
import { createPlans, AI_LIMITS, MCP_PER_MINUTE, limitsOf } from './plans.js';
import { createBilling, billingMode } from './billing.js';
import { createCalendars } from './calendars.js';
import { createPush, PushError } from './push.js';
import { createFcm } from './fcm.js';
import { createExport, ExportError } from './export.js';
import { createMetrics, CLIENT_METRICS, metricsPage } from './metrics.js';
import { createKakaoCal, KakaoCalError } from './kakaocal.js';
import { createSocialLogin, ssoButton } from './social.js';
import { createAppAuth, APP_ORIGINS, APP_SCHEME, isChallenge, backToApp } from './appauth.js';
import { createOAuthServer, SCOPE } from './oauth.js';
import { reportOverview, reportTopic, freeView, TOPICS as REPORT_TOPICS, PILLAR_TOPICS } from '../src/content/report.js';
import { cleanNow, nowOptions } from '../src/content/me-now.js';
import { polishTopic, polishKey } from '../src/content/report-polish.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary' };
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
 * @param {object} [opts.store] 키-값 저장소(store.js). persistent면 배포용입니다.
 * @param {() => number} [opts.clock] 지금 시각(밀리초). 테스트용이며 요청으로는 바꿀 수 없습니다.
 * @param {string} [opts.publicUrl] 바깥에서 보이는 주소. OAuth issuer, MCP 리소스, 소셜 로그인 돌아올 주소의 기준입니다.
 * @param {string} [opts.ownerPassword] 운영자 비밀번호 로그인(사용자 아이디 'owner').
 * @param {string} [opts.reviewPassword] 구글 플레이 심사 전용 비밀번호(사용자 아이디 'review', 유료 기능 켜짐).
 * @param {object} [opts.social] { google:{clientId,clientSecret}, kakao:{clientId,clientSecret,adminKey} }
 * @param {string} [opts.secret] 세션 서명용 비밀값(32자 이상).
 * @param {number} [opts.aiDailyLimit] 무료·유료 구분 없이 하루 AI 대화 횟수를 하나로 고정(체험 모드는 제한 없음).
 * @param {{free:number, paid:number}} [opts.aiLimits] 플랜별 하루 AI 대화 횟수.
 * @param {{play?:{packageName,serviceAccount,products,rtdnToken}, fake?:boolean, production?:boolean}} [opts.billing] 결제(billing.js, 구글 플레이 하나).
 * @param {string} [opts.cronSecret] 매일 크론(/api/cron/billing: 기간 지난 플레이 구독 다시 확인)이 보내는 Bearer 값.
 * @param {boolean} [opts.trustProxy] 앞단 프록시(Vercel)가 넣은 x-real-ip/x-forwarded-for를 믿을지.
 * @param {typeof fetch} [opts.fetch] 소셜 로그인 서버 호출(테스트용).
 * @param {Function} [opts.pushSend] 알림 보내기(테스트용 web-push sendNotification 대체).
 */
export async function createApp({ dataFile, today = () => kstToday(), ai = { kind: 'demo' }, providerFactory = createProvider, publicUrl, mcpToken, store = memoryStore(), ownerPassword, reviewPassword, social: socialConfig = {}, secret, aiDailyLimit, aiLimits = AI_LIMITS, billing: billingConfig = {}, cronSecret, trustProxy = false, fetch: fetchImpl, pushSend, kmaKey, kmaEndpoint, clock = () => Date.now(), adminUids = [], twa = {}, fcm: fcmOpt, fcmKey, prelaunch: prelaunchOpt = {} } = {}) {
  const remote = !!store.persistent;
  const socialOn = Object.values(socialConfig).some(c => c?.clientId);
  const loginOn = !!ownerPassword || socialOn;
  // 사용 숫자(개수만). 운영자(비밀번호 로그인 'owner')와 adminUids만 볼 수 있어요.
  const metrics = createMetrics({ store, today: () => kstParts(new Date(clock()).toISOString()).date });
  const admins = new Set(['owner', 'local', ...adminUids]);
  const count = async fn => { try { await fn(); } catch { /* 숫자 세기가 실패해도 화면은 그대로 */ } };
  if (remote && !loginOn) throw new Error('배포 저장소를 쓸 때는 로그인 방식이 꼭 필요합니다: TTEMACHIM_OWNER_PASSWORD 또는 GOOGLE_CLIENT_ID·KAKAO_REST_API_KEY.');
  if (loginOn && !publicUrl) throw new Error('로그인을 켜려면 TTEMACHIM_PUBLIC_URL이 필요합니다.');
  const secure = !!publicUrl?.startsWith('https://');
  const auth = loginOn ? createAuth({ password: ownerPassword, reviewPassword, secret, secure }) : null;
  const appAuth = auth ? createAppAuth({ store }) : null;
  const social = auth ? createSocialLogin({ base: publicUrl, store, config: socialConfig, secure, ...(fetchImpl ? { fetch: fetchImpl } : {}) }) : null;
  const users = createUsers(store, { now: clock });
  // 프리런칭 전용 주소(TTEMACHIM_PRELAUNCH_URL)가 있으면 참여 링크는 그 주소에서만 열려요(앱 주소를 드러내지 않게).
  const preHere = !prelaunchOpt.url || prelaunchOpt.url === publicUrl;
  const prelaunch = createPrelaunch({ store, users, today: () => kstParts(new Date(clock()).toISOString()).date, now: clock, envCode: prelaunchOpt.code ?? null, forceOff: !!prelaunchOpt.off });
  const plans = createPlans(store, users, { prelaunch });
  const calendars = createCalendars({ users, secret, fetch: fetchImpl, today });
  const billing = createBilling({ store, plans, mode: billingMode(billingConfig), play: billingConfig.play ?? {}, secret, fetch: fetchImpl });
  const limits = typeof aiDailyLimit === 'number' ? { free: aiDailyLimit, paid: aiDailyLimit } : aiLimits;
  const clientIp = req => (trustProxy ? (req.headers['x-real-ip'] ?? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()) : '') || req.socket?.remoteAddress || 'unknown';
  const oauth = auth ? createOAuthServer({ base: publicUrl, auth, store, clientIp, users, social }) : null;

  // 서비스 AI는 운영자가 정한 하나(기본 Claude Haiku 5.5)만 씁니다. 사용자가 AI를 연결하지 않습니다.
  const providerCfg = ai;
  const provider = providerFactory(providerCfg);
  // 사주 리포트 다듬기: 같은 모델, 추론은 낮게(글만 다듬으니까). 체험 모드에선 다듬지 않아요.
  // 처음 다듬을 때 만들어요(서비스 AI 설정은 하나, 추론 강도만 낮춤).
  const canPolish = providerCfg.kind !== 'demo';
  let polisherInst = null;
  // 리포트 다듬기는 Haiku만 써요(제이크 결정 2026-12-09). 대화 모델 설정이 바뀌어도 그대로.
  const polisher = () => (polisherInst ??= providerFactory({ ...providerCfg, ...(providerCfg.kind === 'claude' ? { model: SERVICE_MODEL } : {}), effort: 'low' }));
  const REPORT_KEYS = new Set([...REPORT_TOPICS.map(t => t.key), ...PILLAR_TOPICS]);
  const POLISH_PER_DAY = 60;
  const REPORT_WAIT_MS = 25000;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /**
   * 주제 하나의 완성본(AI가 이어 쓴 이야기). 저장돼 있으면 그대로, 없으면 한 번만 만들어 저장해요.
   * 같은 주제를 다른 요청이 만드는 중이면 waitMs 동안 기다렸다가 저장본을 돌려줘요. 실패하면 null(뼈대를 씀).
   */
  /** 리포트용 생일 정보 + '지금 나는' */
  async function reportBirth(ctx) {
    const birth = birthOf(ctx.profile);
    return birth ? { ...birth, now: (await users.read(ctx.uid, 'now')) ?? null } : null;
  }
  async function storyOf(uid, topic, { waitMs = 0 } = {}) {
    if (!canPolish || !topic?.sections?.length) return null;
    const ck = `report:${uid}:${topic.key}:${polishKey(topic)}`;
    const saved = await store.get(ck);
    if (saved) return saved.fail ? null : saved;
    if ((await store.incr(`${ck}:lock`, 90)) > 1) {
      for (let t = 0; t < waitMs; t += 1000) { await sleep(1000); const s = await store.get(ck); if (s) return s.fail ? null : s; }
      return null;
    }
    if ((await store.incr(`reportpolish:${uid}:${today()}`, 86400)) > POLISH_PER_DAY) return null;
    const make = (async () => {
      const issues = [];
      const out = await polishTopic(polisher(), topic, { onCheck: x => issues.push(...x) });
      if (issues.length) console.log('[report] 이야기 검사', JSON.stringify({ key: topic.key, issues: [...new Set(issues)], ok: !!out }));
      // 실패도 6시간 저장해서 같은 뼈대로 계속 다시 부르지 않아요.
      await store.set(ck, out ?? { fail: true }, out ? 400 * 86400 : 6 * 3600);
      return out;
    })();
    return waitMs ? Promise.race([make, sleep(waitMs).then(() => null)]) : make;
  }

  // 내 컴퓨터 모드: 'local' 사용자의 일정을 파일에서 읽어 오고, 바뀌면 파일에도 씁니다.
  if (!auth) {
    await users.ensure('local', 'local');
    if (dataFile && !remote) { try { await users.write('local', 'schedule', JSON.parse(await readFile(dataFile, 'utf8'))); } catch { /* 처음 실행 */ } }
  }
  // 예전 배포본(비밀번호 하나로 쓰던 때)의 'state' 문서는 운영자 계정으로 한 번 복사합니다.
  // 원본은 지우지 않습니다: 배포를 되돌려도 예전 버전이 그대로 읽을 수 있게 하려고요.
  if (remote) {
    const legacy = await store.get('state');
    if (legacy && !(await store.get('migrated:state'))) {
      await store.set('migrated:state', new Date().toISOString());
      await users.ensure('owner', 'password');
      await users.write('owner', 'schedule', legacy.schedule ?? { events: [], proposals: [] });
      await users.write('owner', 'history', legacy.history ?? []);
    }
  }

  /** 한 사람의 저장 공간을 엽니다. 요청 하나 동안만 씁니다. */
  async function openUser(uid) {
    const schedule = createSchedule((await users.read(uid, 'schedule')) ?? { events: [], proposals: [] });
    const ctx = {
      uid,
      schedule,
      history: (await users.read(uid, 'history')) ?? [],
      profile: await users.read(uid, 'profile'),
      // 상대가 미팅 안내 링크로 알려 준 사주는 암호화한 기둥 번호(sealed)로만 저장해요. 요청 동안만 풀어서 계산에 쓰고, 화면에는 내보내지 않아요.
      people: ((await users.read(uid, 'people')) ?? []).map(p => (p.sealed ? { ...p, pillar: share.pillars.open(p.sealed), natal: share.pillars.natal(p.sealed) } : p)),
      async savePeople() { await users.write(uid, 'people', ctx.people.map(({ pillar, natal, ...p }) => (p.sealed || pillar == null ? p : { ...p, pillar }))); },
      async persist() {
        const { events, proposals } = schedule.snapshot();
        await users.write(uid, 'schedule', { events, proposals });
        await users.write(uid, 'history', ctx.history);
        // 카카오 톡캘린더에 연결했으면 바로 맞춤(3초 안, 못 끝낸 건 다음 번에)
        try { await kakaocal.sync(uid, events, 3000); } catch (e) { console.warn('[kakaocal] after save', e?.message); }
        if (uid === 'local' && dataFile && !remote) {
          await mkdir(dirname(dataFile), { recursive: true });
          await writeFile(dataFile, JSON.stringify({ events, proposals }, null, 2));
        }
      }
    };
    return ctx;
  }
  /** 이 요청의 사용자 아이디. 로그인이 꺼져 있으면 'local', 로그인 안 했거나 탈퇴한 계정이면 null */
  async function currentUser(req) {
    if (!auth) return 'local';
    const uid = auth.userFromRequest(req) ?? await appAuth.userFromRequest(req);
    return uid && await users.get(uid) ? uid : null;
  }

  const publicProvider = () => ({ kind: providerCfg.kind, label: PROVIDER_LABEL[providerCfg.kind] ?? providerCfg.kind, model: provider.model ?? null, effort: provider.effort ?? null });
  const mcpInfo = () => ({ url: `${publicUrl ?? 'http://127.0.0.1:8787'}/mcp`, oauth: !!oauth });
  /** 저장된 생년월일 입력값(계산 결과는 저장하지 않고 매번 계산) */
  const birthOf = birthFromProfile;
  /** 프로필 입력 확인. 틀리면 오류 문장, 맞으면 저장할 값 */
  /** 화면이 보낸 날짜. calendar가 'lunar'면 lunar {year, month, day, leap}를 서버에서 양력으로 바꿉니다. */
  function birthDateFrom(body) {
    if (body.calendar !== 'lunar') return { date: typeof body.date === 'string' ? body.date : '', calendar: 'solar', lunar: null };
    const l = body.lunar ?? {};
    const lunar = { year: Number(l.year), month: Number(l.month), day: Number(l.day), leap: l.leap === true };
    try { return { date: lunarToSolar(lunar), calendar: 'lunar', lunar }; }
    catch (e) { return { error: e instanceof RangeError ? e.message : '음력 날짜를 확인해 주세요.' }; }
  }
  function cleanProfile(body) {
    const from = birthDateFrom(body);
    if (from.error) return { error: from.error };
    const date = from.date;
    const time = body.time == null || body.time === '' ? null : String(body.time);
    const gender = body.gender === 'male' || body.gender === 'female' ? body.gender : null;
    const dayRollover = body.dayRollover === 'zi23' ? 'zi23' : 'midnight';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: '생년월일을 YYYY-MM-DD로 넣어 주세요.' };
    if (time && !/^\d{2}:\d{2}$/.test(time)) return { error: '태어난 시각을 HH:MM으로 넣어 주세요.' };
    if (date > today()) return { error: '오늘 이후 날짜는 넣을 수 없어요.' };
    if (body.consent !== true) return { error: '생년월일 사용에 동의해 주세요.' };
    try { fourPillars({ date, time: time ?? undefined, dayRollover }); } catch (e) { return { error: e instanceof RangeError && /지원 범위/.test(e.message) ? '1900년 2월 5일부터 2100년까지만 계산할 수 있어요.' : '존재하지 않는 날짜나 시각이에요.' }; }
    return { value: { date, time, gender, dayRollover, consentAt: new Date().toISOString(), calendar: from.calendar, ...(from.lunar ? { lunar: from.lunar } : {}), clock: 'civil' } };
  }

  const personOf = (ctx, id) => (id ? ctx.people.find(p => p.id === id) ?? null : null);
  // 날씨(기상청 단기예보). 인증키가 없으면 꺼져 있고, 받아 오지 못하면 날씨 줄만 빠집니다.
  const weather = createWeather({ store, users, key: kmaKey, ...(kmaEndpoint ? { endpoint: kmaEndpoint } : {}), ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  const weatherCall = async fn => {
    try { return [200, await fn()]; }
    catch (e) { if (e instanceof WeatherError) return [e.status, { error: e.message }]; console.error('[weather]', e?.message ?? ''); return [500, { error: '날씨 설정을 처리하지 못했어요.' }]; }
  };
  const safeWeather = async fn => { try { return await fn(); } catch { return null; } };
  // 휴대폰 알림. 예약 실행이 사람마다 일정·사주를 읽어 아침 브리핑과 미팅 전 알림을 만듭니다(AI 호출 없음).
  const push = createPush({
    store, users, secret, publicUrl, send: pushSend, fcm: fcmOpt ?? createFcm({ raw: fcmKey, fetch: fetchImpl }),
    async load(uid) {
      const ctx = await openUser(uid);
      const birth = birthOf(ctx.profile);
      const personFor = e => personOf(ctx, e.personId);
      return {
        events: (from, to) => ctx.schedule.listEvents(from, to),
        briefing: async date => { const from = `${date}T00:00:00+09:00`; return { ...dailyBriefing(birth, ctx.schedule.listEvents(from, new Date(Date.parse(from) + 864e5).toISOString()), date, personFor), weather: await safeWeather(() => weather.day(uid, date)) }; },
        advice: e => meetingAdvice(birth, e, personFor(e)),
        story: async (date, at = clock()) => {
          const from = `${date}T00:00:00+09:00`;
          const p = pickPrimary(ctx.schedule.listEvents(from, new Date(Date.parse(from) + 864e5).toISOString()), at);
          return { primaryId: p?.event.id ?? null, sajuVoice: (await users.read(uid, 'prefs'))?.sajuVoice ?? 'some' };
        },
        // 저녁 정리: 오늘 일정 상태와 내일 첫 일정(메모 내용은 쓰지 않고 있음/없음만)
        evening: async (date, at = clock()) => {
          const from = `${date}T00:00:00+09:00`;
          return buildStorySnapshot({ birth, events: ctx.schedule.listEvents(from, new Date(Date.parse(from) + 2 * 864e5).toISOString()), personFor, now: at }).day;
        }
      };
    }
  });
  // 내 캘린더로 내보내기(비밀 구독 주소). 캘린더 앱은 로그인 없이 주소의 토큰으로 옵니다.
  const share = createShare({ store, secret, now: clock });
  const exporter = createExport({
    store, users, secret, today,
    async load(uid) {
      const ctx = await openUser(uid);
      return { events: ctx.schedule.listEvents(new Date(Date.now() - 3 * 864e5).toISOString(), new Date(Date.now() + 62 * 864e5).toISOString()) };
    }
  });
  // 카카오 톡캘린더에 바로 넣기. 카카오 로그인과 같은 REST API 키·돌아올 주소를 씁니다.
  const kakaocal = createKakaoCal({ store, users, secret, config: socialConfig.kakao, base: auth ? publicUrl : null, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  const allEvents = ctx => ctx.schedule.snapshot().events;
  const kakaoCall = async fn => {
    try { return [200, await fn()]; }
    catch (e) { if (e instanceof KakaoCalError) return [e.status, { error: e.message }]; console.error('[kakaocal]', e?.name ?? '', e?.message ?? ''); return [500, { error: '톡캘린더 연결을 처리하지 못했어요.' }]; }
  };
  // 개인 MCP 주소(유료)
  const mcpKeys = createMcpKeys({ store, users, plans, secret });
  const keyCall = async fn => {
    try { return [200, await fn()]; }
    catch (e) { if (e instanceof McpKeyError) return [e.status, { error: e.message }]; console.error('[mcpkey]', e?.name ?? '', e?.message ?? ''); return [500, { error: '개인 MCP 주소를 처리하지 못했어요.' }]; }
  };
  // 추천인·1달 무료이용권
  const referrals = createReferrals({ store, users, plans, billing, now: clock });
  const refCall = async fn => {
    try { return [200, await fn()]; }
    catch (e) { if (e instanceof RefError || e.status) { if (!(e instanceof RefError)) console.error('[referral]', e.code ?? '', e.message); return [e.status ?? 500, { error: e.message }]; } console.error('[referral]', e?.name ?? '', e?.message ?? ''); return [500, { error: '추천·이용권을 처리하지 못했어요.' }]; }
  };
  // 링크로 들어온 사람: 가입(로그인) 때 추천인으로 붙일 코드를 30일 쿠키에 담아요. 값은 '코드:경로'.
  const REF_COOKIE = 'tm_ref';
  const refCookie = (code, via) => `${REF_COOKIE}=${code}:${via}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${publicUrl?.startsWith('https://') ? '; Secure' : ''}`;
  const refFromCookie = req => { const m = /(?:^|;\s*)tm_ref=([2-9A-HJ-NP-Z]{6}):(link|share|gift)/.exec(req.headers.cookie ?? ''); return m ? { code: m[1], via: m[2] } : null; };
  const clearRef = () => `${REF_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  const baseOf = res => publicUrl ?? `http://${res?.req?.headers?.host ?? 'localhost'}`;
  const exportCall = async fn => {
    try { return [200, await fn()]; }
    catch (e) { if (e instanceof ExportError) return [e.status, { error: e.message }]; console.error('[export]', e?.name ?? '', e?.message ?? ''); return [500, { error: '내보내기를 처리하지 못했어요.' }]; }
  };
  const pushCall = async fn => {
    try { return [200, await fn()]; }
    catch (e) { if (e instanceof PushError) return [e.status, { error: e.message }]; console.error('[push]', e?.name ?? '', e?.message ?? ''); return [500, { error: '알림을 처리하지 못했어요.' }]; }
  };
  /** 처음 쓰는 사람 안내의 네 단계가 끝났는지(새 저장 키 없음) */
  const setupOf = async ctx => ({
    // 첫 실행은 캘린더 연결보다 '중요한 미팅 하나'를 먼저: 직접 넣은 일정이 하나라도 있으면 끝
    meeting: ctx.schedule.snapshot().events.some(e => !e.source),
    birth: !!birthOf(ctx.profile),
    calendar: ((await users.read(ctx.uid, 'calendars'))?.feeds?.length ?? 0) > 0,
    push: ((await users.read(ctx.uid, 'push'))?.subs?.length ?? 0) > 0
  });
  const lunarOf = date => { try { const l = solarToLunar(date); return { month: l.month, day: l.day, leap: l.leap }; } catch { return null; } };
  const dropNull = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));
  /** 사람에게 생일(선택)을 넣을 때: 없으면 { pillar: null }, 있으면 동의 확인 후 일주 번호 */
  function personBirth(body) {
    const hasDate = body.calendar === 'lunar' ? !!body.lunar : typeof body.date === 'string' && body.date !== '';
    if (!hasDate) return { pillar: null };
    const from = birthDateFrom(body);
    if (from.error) return { error: from.error };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from.date)) return { error: '생년월일을 YYYY-MM-DD로 넣어 주세요.' };
    if (body.consent !== true) return { error: '안내를 확인하고 체크해 주세요.' };
    try { if (from.date > today()) throw new RangeError(); return { pillar: dayPillarIndex(from.date) }; } catch { return { error: '계산할 수 없는 날짜예요(1900년 2월 5일 ~ 오늘).' }; }
  }
  /** 화면에 보내는 사람 한 명. 상대가 알려 준 생일이면 일주도 숨겨요. */
  const personView = (birth, p, paid = true) => ({
    id: p.id, name: p.name,
    pillar: p.sealed || p.pillar == null ? null : pillarOf(p.pillar).ko,
    hasBirth: p.pillar != null, fromThem: !!p.sealed,
    summary: paid && birth && p.pillar != null ? compatCard(birth, p).summary : null,
    info: { rel: p.rel ?? null, role: p.role ?? null, style: p.style ?? null, job: p.job ?? null, memo: p.memo ?? null },
    tags: infoTags(p)
  });
  /** 궁합 카드. 상대가 알려 준 생일이면 일주·간지 근거를 빼요. */
  const compatView = (birth, p) => {
    const c = compatCard(birth, p);
    if (!p.sealed) return c;
    return { person: { id: p.id, name: p.name }, lines: c.lines, summary: c.summary, why: null, fromThem: true, note: `상대가 직접 알려 준 사주${p.natal?.hour != null ? '(태어난 시각 포함)' : ''}로 본 사업 궁합이에요. 생년월일은 나에게 보이지 않고, 계산값만 암호화해 써요.` };
  };
  /** 요청 하나 동안 유료인지 한 번만 물어요. */
  /** 사람 수 한도. 유료가 끝나 한도보다 많으면 보기만 되고 새로 추가는 막아요. */
  const peopleFull = (ctx, paid) => {
    const max = limitsOf(paid).people;
    if (ctx.people.length < max) return null;
    return paid ? { status: 400, error: `최대 ${max}명까지 등록할 수 있어요.` } : { status: 403, error: `무료 플랜은 만나는 사람을 ${max}명까지 등록해요. 유료 플랜에서는 ${limitsOf(true).people}명까지 등록할 수 있어요.` };
  };
  const paidOf = async ctx => (ctx._paid ??= await plans.isPaid(ctx.uid));
  /** 무료: 나와 상대의 궁합 줄을 잠가요(계산값은 그대로 두어 유료가 되면 바로 보여요). */
  const lockAdvice = (a, paid) => (paid || !a.person?.line ? a : { ...a, person: { ...a.person, line: null, locked: true } });
  /** 이번 주(한국 시각, 월요일 시작) 열쇠 */
  const weekKey = () => { const d = new Date(Date.parse(`${today()}T00:00:00Z`)); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  const timesUsed = async uid => Number((await store.get(`times:${uid}:${weekKey()}`)) ?? 0);
  const withAdvice = (ctx, birth, e) => { const a = meetingAdvice(birth, e, personOf(ctx, e.personId)); return { ...e, advice: { kindKo: a.kindKo, dressKo: a.dressKo, attitude: a.attitude, mood: a.mood, hex: a.outfit.accent?.hex ?? null } }; };
  const stateOf = (ctx, account) => {
    const t = today();
    const birth = birthOf(ctx.profile);
    const from = `${t}T00:00:00+09:00`, to = new Date(Date.parse(from) + 14 * 864e5).toISOString();
    return {
      today: todayInfo(t), events: ctx.schedule.listEvents(from, to).map(e => withAdvice(ctx, birth, e)), pending: ctx.schedule.pending(), provider: publicProvider(), login: !!auth, mcp: mcpInfo(),
      account: { name: account?.name ?? null, provider: account?.provider ?? 'local', canDelete: !!auth },
      profile: birth ? { date: birth.date, time: birth.time ?? null, gender: birth.gender ?? null, dayRollover: birth.dayRollover, calendar: ctx.profile?.calendar ?? 'solar', lunar: ctx.profile?.lunar ?? null } : null,
      personal: birth ? personalToday(birth, t) : null,
      people: ctx.people.map(p => ({ id: p.id, name: p.name, hasBirth: p.pillar != null }))
    };
  };

  const limitsView = async ctx => {
    const paid = await paidOf(ctx), l = limitsOf(paid);
    return { paid, people: l.people, feeds: paid ? null : l.feeds, timesLeft: paid ? null : Math.max(0, l.timesPerWeek - await timesUsed(ctx.uid)) };
  };
  const billingCall = async fn => {
    try { return [200, await fn()]; }
    catch (e) { if (!e.status) console.error('[billing]', e.code ?? '', e.message); return [e.status ?? 502, { error: e.status ? e.message : '결제 처리 중 문제가 생겼어요. 잠시 뒤에 다시 시도해 주세요.' }]; }
  };
  const calCall = async fn => {
    try { return [200, await fn()]; }
    catch (e) { if (e instanceof calendars.CalendarError) return [e.status, { error: e.message }]; console.error('[calendar]', e?.name ?? '', e?.message ?? ''); return [500, { error: '캘린더를 처리하지 못했어요.' }]; }
  };
  // ── 기본 마침이(무료, 규칙만) ──
  // 앞에서 물어본 것(시각·제목)과 확인 카드의 내용은 서버가 10분 동안 들고 있어요. 버튼을 누르면 서버가 그대로 실행해요.
  const RULE_TTL = 600;
  const ruleKey = (uid, k) => `rule:${k}:${uid}`;
  async function basicChat(ctx, text, note = '') {
    if ((await store.incr(`rate:rule:${ctx.uid}:${Math.floor(Date.now() / 60000)}`, 120)) > 20) return [429, { error: '1분에 20번까지 보낼 수 있어요. 잠시 뒤에 다시 보내 주세요.' }];
    const ask = await store.get(ruleKey(ctx.uid, 'ask'));
    const r = ruleTurn({ text, schedule: ctx.schedule, today: today(), now: clock(), ask, eventsBlock });
    if (r.ask) await store.set(ruleKey(ctx.uid, 'ask'), r.ask, RULE_TTL); else if (ask) await store.del(ruleKey(ctx.uid, 'ask'));
    const blocks = [...r.blocks];
    if (r.draft) {
      const id = randomUUID();
      await store.set(ruleKey(ctx.uid, 'draft'), { ...r.draft, id }, RULE_TTL);
      blocks.unshift({ type: 'confirm', id, action: r.draft.action, items: r.draft.options });
    }
    await count(() => metrics.bump('chat_basic'));
    return [200, { reply: note ? `${note}\n\n${r.reply}` : r.reply, proposals: [], blocks, chips: r.chips, mode: 'basic', ...(r.upsell ? { upsell: true } : {}), ...(r.call ? { call: r.call } : {}) }];
  }
  async function basicConfirm(ctx, body) {
    const draft = await store.get(ruleKey(ctx.uid, 'draft'));
    if (!draft || draft.id !== body.id) return [410, { error: '시간이 지난 카드예요. 다시 말해 주세요.' }];
    if (body.cancel === true) { await store.del(ruleKey(ctx.uid, 'draft')); return [200, { reply: '그대로 두었어요.', done: 'cancel' }]; }
    const i = Number.isInteger(body.option) ? body.option : 0;
    const o = draft.options[i];
    if (!o) return [400, { error: '고를 수 없는 일정이에요.' }];
    try {
      let out;
      if (draft.action === 'create') {
        const r = ctx.schedule.create({ title: o.title, start: o.start, durationMinutes: draft.durationMinutes });
        out = { reply: `${o.title}, 넣었어요.`, event: r.event };
      } else if (draft.action === 'move') {
        const e = ctx.schedule.update(o.id, { start: o.to.start, durationMinutes: o.durationMinutes });
        out = { reply: `${e.title}, 옮겼어요.`, event: e };
      } else if (draft.action === 'update') {
        const e = ctx.schedule.update(o.id, { title: o.newTitle });
        out = { reply: `제목을 '${e.title}'로 바꿨어요.`, event: e };
      } else if (draft.action === 'delete') {
        const e = ctx.schedule.remove(o.id, 'one');
        await store.set(`undo:${ctx.uid}:${e.id}`, e, 600);
        out = { reply: `${e.title}, 지웠어요.`, event: e, undo: true };
      } else return [400, { error: '알 수 없는 카드예요.' }];
      await store.del(ruleKey(ctx.uid, 'draft'));
      await ctx.persist();
      return [200, { ...out, done: draft.action }];
    } catch (err) { return [err.code === 'imported' ? 409 : 400, { error: err.message }]; }
  }
  const routes = {
    'POST /api/chat/confirm': (ctx, body) => basicConfirm(ctx, body),
    'GET /api/push': async ctx => pushCall(() => push.status(ctx.uid)),
    'POST /api/push/subscribe': (ctx, body) => pushCall(() => push.subscribe(ctx.uid, body.subscription, body.label)),
    'POST /api/push/unsubscribe': (ctx, body) => pushCall(() => push.unsubscribe(ctx.uid, body.endpoint ?? body.token)),
    'POST /api/push/native': (ctx, body) => pushCall(() => push.registerNative(ctx.uid, body.token, body.label)),
    'GET /api/weather': ctx => weatherCall(() => weather.status(ctx.uid)),
    'POST /api/weather': (ctx, body) => weatherCall(() => weather.setRegion(ctx.uid, body)),
    'POST /api/weather/clear': ctx => weatherCall(() => weather.clear(ctx.uid)),
    'POST /api/push/settings': (ctx, body) => pushCall(() => push.settings(ctx.uid, body)),
    'POST /api/push/test': ctx => pushCall(() => push.test(ctx.uid)),
    'GET /api/export': (ctx, body, res) => exportCall(() => exporter.status(ctx.uid, baseOf(res))),
    'POST /api/export': (ctx, body, res) => exportCall(() => exporter.create(ctx.uid, baseOf(res), body.consent)),
    'POST /api/export/reset': (ctx, body, res) => exportCall(() => exporter.reset(ctx.uid, baseOf(res))),
    'POST /api/export/delete': ctx => exportCall(() => exporter.remove(ctx.uid)),
    'GET /api/mcp-key': (ctx, body, res) => keyCall(() => mcpKeys.status(ctx.uid, baseOf(res))),
    'POST /api/mcp-key': (ctx, body, res) => keyCall(() => mcpKeys.create(ctx.uid, baseOf(res), body.consent)),
    'POST /api/mcp-key/reset': (ctx, body, res) => keyCall(() => mcpKeys.reset(ctx.uid, baseOf(res))),
    'POST /api/mcp-key/delete': ctx => keyCall(() => mcpKeys.remove(ctx.uid)),
    'GET /api/referral': (ctx, body, res) => refCall(() => referrals.view(ctx.uid, baseOf(res))),
    'POST /api/referral/set': (ctx, body) => refCall(() => referrals.setReferrer(ctx.uid, body.code, 'code').then(() => ({ ok: true }))),
    'POST /api/vouchers/use': (ctx, body) => refCall(() => referrals.use(ctx.uid, String(body.id ?? ''))),
    'POST /api/vouchers/gift': (ctx, body, res) => refCall(() => referrals.gift(ctx.uid, String(body.id ?? ''), baseOf(res))),
    'POST /api/vouchers/cancel-gift': (ctx, body) => refCall(() => referrals.cancelGift(ctx.uid, String(body.id ?? ''))),
    // 선물 링크를 붙여 넣어도 받아요(앱 안에서).
    'POST /api/vouchers/claim': (ctx, body) => refCall(() => referrals.claimGift(ctx.uid, String(body.code ?? '').trim().replace(/^.*\/g\//, ''))),
    'GET /api/kakaocal': ctx => kakaoCall(async () => {
      const st = await kakaocal.status(ctx.uid);
      if (st.connected && (!st.lastSyncAt || Date.now() - Date.parse(st.lastSyncAt) > 3600e3)) { await kakaocal.sync(ctx.uid, allEvents(ctx), 4000); return kakaocal.status(ctx.uid); }
      return st;
    }),
    'POST /api/kakaocal/connect': (ctx, body) => kakaoCall(() => kakaocal.start(ctx.uid, body.consent, { app: body.app === true })),
    'POST /api/kakaocal/sync': ctx => kakaoCall(async () => { await kakaocal.sync(ctx.uid, allEvents(ctx), 6000); return kakaocal.status(ctx.uid); }),
    'POST /api/kakaocal/disconnect': (ctx, body) => kakaoCall(() => kakaocal.disconnect(ctx.uid, body.removeEvents === true)),
    'GET /api/calendars': async ctx => [200, { feeds: await calendars.list(ctx.uid) }],
    'POST /api/calendars': async (ctx, body) => { const max = limitsOf(await paidOf(ctx)).feeds; return calCall(() => calendars.addUrl(ctx, { url: body.url, consent: body.consent, max })); },
    'POST /api/calendars/file': async (ctx, body) => { const max = limitsOf(await paidOf(ctx)).feeds; return calCall(() => calendars.addFile(ctx, { text: body.text, name: body.name, consent: body.consent, max })); },
    'POST /api/calendars/sync-stale': ctx => calCall(() => calendars.syncStale(ctx)),
    'GET /api/state': async ctx => [200, { ...stateOf(ctx, await users.get(ctx.uid)), setup: await setupOf(ctx), chatMode: (await paidOf(ctx)) ? 'smart' : 'basic', limits: await limitsView(ctx), prelaunch: preHere && (!!prelaunchOpt.url || !!(await prelaunch.memberRec(ctx.uid))) }],
    // 일정 탭: 날짜 범위의 일정과 날마다의 일진. 좋은 날·주의 날 표시는 '오늘의 결'과 같은 규칙(내 일지와 합이면 good, 충이면 caution)입니다.
    'GET /api/calendar': async (ctx, body, res, url) => {
      const from = url.searchParams.get('from') ?? today();
      const t0 = /^\d{4}-\d{2}-\d{2}$/.test(from) ? Date.parse(`${from}T00:00:00+09:00`) : NaN;
      if (Number.isNaN(t0)) return [400, { error: '날짜를 YYYY-MM-DD로 주세요.' }];
      const n = Math.min(62, Math.max(1, Math.trunc(Number(url.searchParams.get('days'))) || 7));
      const birth = birthOf(ctx.profile);
      const days = [];
      for (let i = 0; i < n; i++) {
        const date = new Date(t0 + i * 864e5 + 9 * 3600e3).toISOString().slice(0, 10);
        try {
          const me = birth ? personalToday(birth, date) : null;
          days.push({ date, pillar: todayInfo(date).day, theme: me?.theme ?? null, headline: me?.headline ?? null, mark: me?.relation === 'hap' ? 'good' : me?.relation === 'chung' ? 'caution' : null, reason: me ? (me.reasons.sub ?? me.reasons.headline).replace(/^오늘(과|은)/, '이날$1') : null, holiday: holidayName(date), lunar: lunarOf(date) });
        } catch { days.push({ date, pillar: null, theme: null, headline: null, mark: null, holiday: holidayName(date), lunar: lunarOf(date) }); }
      }
      const events = ctx.schedule.listEvents(new Date(t0).toISOString(), new Date(t0 + n * 864e5).toISOString()).map(e => withAdvice(ctx, birth, e));
      return [200, { from, days, events, pending: ctx.schedule.pending() }];
    },
    // 일정 찾기: 제목·사람·장소. 지난 1년부터 앞으로 1년까지.
    'GET /api/events/search': async (ctx, body, res, url) => {
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 50);
      if (!q) return [200, { events: [] }];
      const now = Date.now();
      return [200, { events: ctx.schedule.search(q, { from: new Date(now - 365 * 864e5).toISOString(), to: new Date(now + 365 * 864e5).toISOString() }) }];
    },
    // 새 일정 시트: 사용자가 화면에서 직접 넣습니다(모델·MCP는 여전히 제안만).
    'POST /api/events': async (ctx, body) => {
      const person = typeof body.personId === 'string' && body.personId ? personOf(ctx, body.personId) : null;
      if (body.personId && !person) return [400, { error: '등록된 사람을 찾을 수 없어요.' }];
      try {
        const repeat = body.repeat && typeof body.repeat === 'object' && body.repeat.freq ? { freq: body.repeat.freq, until: body.repeat.until } : null;
        const r = ctx.schedule.create({ title: body.title, start: body.start, durationMinutes: body.durationMinutes ?? 60, counterpart: person?.name ?? null, personId: person?.id ?? null, location: body.location, memo: body.memo, repeat });
        if (KINDS.includes(body.kind)) {
          const ids = r.event.seriesId ? ctx.schedule.snapshot().events.filter(e => e.seriesId === r.event.seriesId).map(e => e.id) : [r.event.id];
          for (const id of ids) ctx.schedule.setMeta(id, { kind: body.kind }, { kinds: KINDS, dresses: DRESSES, people: [] });
        }
        await ctx.persist();
        return [200, { event: ctx.schedule.get(r.event.id), conflicts: r.conflicts, count: r.count, conflictCount: r.conflictCount }];
      } catch (err) { return [400, { error: err instanceof TypeError ? err.message : '일정을 넣지 못했어요.' }]; }
    },
    'POST /api/chat': async (ctx, body) => {
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 2000) return [400, { error: '보낼 말을 2,000자 안으로 적어 주세요.' }];
      // 규칙 거르기: 위기 신호·지시문 요구·로또·코드는 모델을 부르지 않고 정해 둔 안내로 답해요(횟수 안 셈).
      const gate = ruleGate(text);
      if (gate) { await count(() => metrics.bump(gate.kind === 'crisis' ? 'chat_crisis' : 'chat_out')); return [200, { ...fixedReplyOf(gate.kind), mode: 'rule' }]; }
      // 무료는 기본 마침이(규칙, 모델 0번). 유료는 똑똑한 마침이(모델), 하루 한도를 넘으면 기본 마침이로 이어서.
      const plan = await plans.get(ctx.uid), paid = plan.paid;
      if (!paid) return basicChat(ctx, text);
      // 한 사람이 동시에 두 번 보내면 기록이 엉키므로 사람별로 잠급니다(함수 인스턴스가 달라도 저장소로 막힘).
      const lock = `lock:chat:${ctx.uid}`;
      if ((await store.incr(lock, 90)) > 1) return [409, { error: '앞의 말에 답하는 중이에요. 잠시 뒤에 다시 보내 주세요.' }];
      try {
        const limit = await plans.aiLimit(ctx.uid, limits);
        // 프리런칭: 사람별 하루 한도(기본 20)와 참여자 전체 하루 예산(운영자 API 키 비용 상한). 넘으면 기본 마침이.
        if (plan.prelaunch && providerCfg.kind !== 'demo') {
          if (limit <= 0) { await store.del(lock); return basicChat(ctx, text, '프리런칭에서는 지금 기본 마침이가 도와드려요. 일정 보기·넣기·옮기기·지우기는 그대로 돼요.'); }
          const used = await store.incr(users.key(ctx.uid, `usage:ai:${today()}`), 2 * 86400);
          if (used > limit) { await store.del(lock); return basicChat(ctx, text, `오늘 똑똑한 마침이와 ${limit}번 대화해서 지금은 기본 마침이가 이어서 도와드려요. 일정 보기·넣기·옮기기·지우기는 계속 돼요.`); }
          if (!(await prelaunch.spendAi())) { await store.del(lock); return basicChat(ctx, text, '오늘은 프리런칭 참여자가 많아 똑똑한 마침이 몫이 다 찼어요. 내일 다시 열려요. 지금은 기본 마침이가 도와드려요.'); }
          await count(() => metrics.bump('pre_chat'));
        } else if (providerCfg.kind !== 'demo' && limit > 0) {
          const used = await store.incr(users.key(ctx.uid, `usage:ai:${today()}`), 2 * 86400);
          if (used > limit) {
            await store.del(lock);
            return basicChat(ctx, text, `오늘 똑똑한 마침이와 ${limit}번 대화해서 지금은 기본 마침이가 이어서 도와드려요. 일정 보기·넣기·옮기기·지우기는 계속 돼요.`);
          }
        }
        const r = await chatTurn({ provider, schedule: ctx.schedule, history: ctx.history, userText: text, today: today(), birth: birthOf(ctx.profile), people: ctx.people, uid: ctx.uid });
        if (r.stop === 'out_of_scope') await count(() => metrics.bump('chat_out'));
        // 검증기 통과·폴백 개수만 날짜별로 셉니다(사용자 말과 답은 남기지 않아요). 모델을 바꿀 때 비교용.
        await count(async () => {
          await metrics.bump('chat_total');
          if (r.check?.fallback) {
            await metrics.bump('chat_fallback');
            for (const rule of new Set(r.check.issues)) await store.incr(`metrics:chat:${today()}:rule:${rule}`, 40 * 86400);
            console.info('[chat] 검증기 폴백', JSON.stringify({ issues: r.check.issues }));
          }
        });
        // 다음 턴에 쓸 기록. 사용자 말 경계에서 잘라 도구 호출과 결과가 짝을 잃지 않게 합니다.
        const starts = r.messages.map((m, i) => (m.role === 'user' ? i : -1)).filter(i => i >= 0);
        ctx.history = r.messages.slice(starts.length > 6 ? starts[starts.length - 6] : 0);
        await ctx.persist();
        return [200, { reply: r.reply, proposals: r.proposals, blocks: r.blocks, chips: r.chips ?? [], stop: r.stop, mode: 'smart' }];
      } catch (err) {
        // 원인을 운영 로그에서 볼 수 있게 남깁니다. 사용자 말과 키는 남기지 않습니다.
        console.error('[chat] AI 호출 실패', JSON.stringify({ code: err.code ?? 'unknown', status: err.status ?? null, requestId: err.requestId ?? null, message: String(err.message ?? err).slice(0, 500) }));
        const msg = { auth: '마침이의 AI 연결에 문제가 생겼어요. 잠시 뒤에 다시 시도해 주세요.', rate_limit: 'AI 사용량이 잠시 몰렸어요. 조금 뒤에 다시 시도해 주세요.', network: 'AI 서버에 닿지 않아요. 연결을 확인해 주세요.' }[err.code] ?? '답을 만들지 못했어요. 다시 시도해 주세요.';
        return [502, { error: msg, code: err.code ?? 'unknown' }];
      } finally { await store.del(lock); }
    },
    'GET /api/chart': async ctx => {
      const birth = birthOf(ctx.profile);
      return birth ? [200, natalChart(birth)] : [404, { error: '생년월일을 먼저 넣어 주세요.' }];
    },
    // 사주 리포트 첫 화면(주제 카드·네 기둥)
    // '지금 나는'(하는 일·분야·관심사, 고르기만): 사주 풀이를 지금 상황에 맞추는 데만 써요.
    'GET /api/me/now': async ctx => [200, { now: (await users.read(ctx.uid, 'now')) ?? null, options: nowOptions() }],
    'POST /api/me/now': async (ctx, body) => {
      const v = cleanNow(body);
      await users.write(ctx.uid, 'now', v);
      return [200, { now: v }];
    },
    'GET /api/report': async ctx => {
      const birth = await reportBirth(ctx);
      if (!birth) return [404, { error: '생년월일을 먼저 넣어 주세요.' }];
      const paid = await paidOf(ctx);
      return [200, { ...reportOverview(birth, today()), paid, prepare: paid && canPolish }];
    },
    // 주제 하나: 뼈대는 알고리즘, 유료는 AI가 이어 쓴 완성본(미리 만들어 저장). 화면은 완성본만 받아요. ?key=self
    'GET /api/report/topic': async (ctx, body, res, url) => {
      const birth = await reportBirth(ctx);
      if (!birth) return [404, { error: '생년월일을 먼저 넣어 주세요.' }];
      const key = url.searchParams.get('key') ?? '';
      if (!REPORT_KEYS.has(key)) return [400, { error: '없는 주제예요.' }];
      const topic = reportTopic(birth, key, today());
      const paid = await paidOf(ctx);
      if (!paid) return [200, { ...freeView(topic), paid }];
      const story = await storyOf(ctx.uid, topic, { waitMs: REPORT_WAIT_MS });
      return [200, { ...topic, ...(story ?? {}), paid, locked: false }];
    },
    // '내 사주'를 열면 유료 사용자의 주제 12개를 한꺼번에 미리 만들어 둬요(이미 있으면 건너뜀).
    'POST /api/report/prepare': async ctx => {
      const birth = await reportBirth(ctx);
      if (!birth) return [404, { error: '생년월일을 먼저 넣어 주세요.' }];
      if (!(await paidOf(ctx)) || !canPolish) return [200, { ready: 0, skipped: true }];
      const day = today();
      const topics = [...REPORT_KEYS].map(k => reportTopic(birth, k, day)).filter(t => t && t.sections.length && !t.needsTime && !t.needsGender);
      const out = await Promise.all(topics.map(t => storyOf(ctx.uid, t, { waitMs: 0 }).catch(() => null)));
      return [200, { ready: out.filter(Boolean).length, total: topics.length }];
    },
    // 오늘을 만든 네 겹(10년·올해·이번 달·오늘)과 "그래서" 한 줄
    'GET /api/flow': async ctx => {
      const birth = birthOf(ctx.profile);
      return birth ? [200, flowLayers(birth, today())] : [404, { error: '생년월일을 먼저 넣어 주세요.' }];
    },
    'POST /api/profile': async (ctx, body) => {
      const r = cleanProfile(body);
      if (r.error) return [400, { error: r.error }];
      await users.write(ctx.uid, 'profile', r.value);
      ctx.profile = r.value;
      return [200, stateOf(ctx, await users.get(ctx.uid))];
    },
    'POST /api/compat': async (ctx, body) => {
      const birth = birthOf(ctx.profile);
      if (!birth) return [400, { error: '내 생년월일을 먼저 넣어 주세요.' }];
      const from = birthDateFrom(body);
      if (from.error) return [400, { error: from.error }];
      const date = from.date;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [400, { error: '상대 생년월일을 YYYY-MM-DD로 넣어 주세요.' }];
      try { return [200, compatTaste(birth, date)]; } catch { return [400, { error: '계산할 수 없는 날짜예요(1900년 2월 5일 ~ 2100년).' }]; }
    },
    'GET /api/briefing': async (ctx, body, res, url) => {
      const date = url.searchParams.get('date') ?? today();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [400, { error: '날짜를 YYYY-MM-DD로 넣어 주세요.' }];
      const from = `${date}T00:00:00+09:00`;
      try { return [200, { ...dailyBriefing(birthOf(ctx.profile), ctx.schedule.listEvents(from, new Date(Date.parse(from) + 864e5).toISOString()), date, e => personOf(ctx, e.personId)), weather: await safeWeather(() => weather.day(ctx.uid, date)), weatherSetup: weather.enabled && !(await users.read(ctx.uid, 'weather')) }]; }
      catch { return [400, { error: '계산할 수 없는 날짜예요.' }]; }
    },
    // 스토리 스냅샷: 오늘 가장 중요한 자리와 지금 장면. 시각은 서버 시계만 씁니다(밖에서 넣을 수 없음).
    'GET /api/story': async ctx => {
      const now = clock();
      const date = kstParts(new Date(now).toISOString()).date;
      const from = `${date}T00:00:00+09:00`;
      const events = ctx.schedule.listEvents(from, new Date(Date.parse(from) + 2 * 864e5).toISOString());
      const setup = await setupOf(ctx);
      await count(() => metrics.visit(ctx.uid));
      const prefs = (await users.read(ctx.uid, 'prefs')) ?? {};
      const acts = (await users.read(ctx.uid, 'acts')) ?? {};
      // 일요일엔 지난 7일 일정으로 '이번 주 이야기'를 세요(개수만).
      const sunday = new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
      const weekEvents = sunday ? ctx.schedule.listEvents(new Date(Date.parse(from) - 6 * 864e5).toISOString(), new Date(Date.parse(from) + 864e5).toISOString()) : null;
      const snap = buildStorySnapshot({
        prefs, acts, weekEvents,
        birth: birthOf(ctx.profile), events, personFor: e => personOf(ctx, e.personId),
        pushSent: await store.get(`push:sent:${ctx.uid}:${date}`),
        weather: await safeWeather(() => weather.day(ctx.uid, date)), weatherEnabled: weather.enabled,
        setup, now
      });
      if (snap.meta.scene === 'post_meeting' && snap.meta.sceneEventId) await count(() => metrics.once(ctx.uid, 'after_ask', snap.meta.sceneEventId));
      // 오늘 한 가지는 그날 처음 권한 것 하나만 남겨요(행동 문장과 일정 id만, 메모는 아님). 14일 지나면 지워요.
      if (!acts[date] && snap.line?.act && ACT_SCENES.has(snap.meta.scene)) {
        const keep = Object.fromEntries(Object.entries(acts).filter(([d]) => Date.parse(from) - Date.parse(`${d}T00:00:00+09:00`) < 14 * 864e5));
        keep[date] = { text: snap.line.act, eventId: snap.line.eventId ?? null, answer: null };
        await users.write(ctx.uid, 'acts', keep);
        await count(() => metrics.bump('act_shown'));
        snap.acts.today = { ...keep[date] };
        if (weekEvents) snap.week = weekStory(weekEvents, keep, now);
      }
      return [200, snap];
    },
    // 오늘 한 가지에 답하기: 했어요(done) / 못 했어요(skip). 오늘과 어제 것만, 고쳐 답할 수 있어요.
    'POST /api/acts': async (ctx, body) => {
      const now = clock();
      const td = kstParts(new Date(now).toISOString()).date, yd = kstParts(new Date(now - 864e5).toISOString()).date;
      if (![td, yd].includes(body?.date)) return [400, { error: '오늘이나 어제 것만 답할 수 있어요.' }];
      if (!['done', 'skip'].includes(body?.answer)) return [400, { error: '답은 했어요 또는 못 했어요예요.' }];
      const acts = (await users.read(ctx.uid, 'acts')) ?? {};
      if (!acts[body.date]) return [404, { error: '그날 권한 한 가지가 없어요.' }];
      const before = acts[body.date].answer;
      acts[body.date] = { ...acts[body.date], answer: body.answer };
      await count(async () => { if (!before) await metrics.bump('act_answer'); if (body.answer === 'done' && before !== 'done') await metrics.bump('act_done'); });
      await users.write(ctx.uid, 'acts', acts);
      return [200, { date: body.date, answer: body.answer }];
    },
    // 화면에서 세는 숫자(정해 둔 이름만, 내용 없이). '왜?' 펼침은 사람마다 하루 한 번.
    'POST /api/metric': async (ctx, body) => {
      const name = body?.name;
      if (!CLIENT_METRICS.has(name)) return [400, { error: '모르는 이름이에요.' }];
      await count(() => (name === 'why_open' ? metrics.once(ctx.uid, name) : metrics.bump(name)));
      return [200, { ok: true }];
    },
    'GET /api/admin/metrics': async (ctx, body, res, url) => {
      if (!admins.has(ctx.uid)) return [404, { error: '없는 주소예요.' }];
      const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days')) || 14));
      return [200, await metrics.table(days)];
    },
    // 화면 설정(서버에 저장하는 것): 사주 말투. 알림 문구에도 쓰여서 기기가 아니라 계정에 둬요.
    'GET /api/prefs': async ctx => [200, { sajuVoice: (await users.read(ctx.uid, 'prefs'))?.sajuVoice ?? 'some' }],
    'POST /api/prefs': async (ctx, body) => {
      if (!SAJU_VOICES.includes(body?.sajuVoice)) return [400, { error: '사주 말투 값이 올바르지 않아요.' }];
      const next = { ...((await users.read(ctx.uid, 'prefs')) ?? {}), sajuVoice: body.sajuVoice };
      await users.write(ctx.uid, 'prefs', next);
      return [200, { sajuVoice: next.sajuVoice }];
    },
    // 음력 입력 도우미: 그해 달 목록(윤달·길이), 날짜까지 주면 양력도.
    'GET /api/lunar': async (ctx, body, res, url) => {
      const year = Number(url.searchParams.get('year'));
      try {
        const months = lunarMonths(year).map(m => ({ month: m.month, leap: m.leap, length: m.length }));
        const month = Number(url.searchParams.get('month')), day = Number(url.searchParams.get('day'));
        const solar = month && day ? lunarToSolar({ year, month, day, leap: url.searchParams.get('leap') === '1' }) : null;
        return [200, { year, months, solar }];
      } catch (e) { return [400, { error: e instanceof RangeError ? e.message : '음력 날짜를 확인해 주세요.' }]; }
    },
    'GET /api/tarot/today': async ctx => [200, dailyTarot(ctx.uid, today())],
    'GET /api/fortune': async (ctx, body, res, url) => {
      const birth = birthOf(ctx.profile);
      if (!birth) return [400, { error: '내 생년월일을 먼저 넣어 주세요.', needsProfile: true }];
      const t = today(), now = Number(t.slice(0, 4));
      const year = url.searchParams.has('year') ? Number(url.searchParams.get('year')) : fortuneYearFor(t);
      if (!Number.isInteger(year) || year < now || year > now + 1) return [400, { error: '올해와 다음 해만 볼 수 있어요.' }];
      return [200, yearlyFortune(birth, year)];
    },
    // 이번 달 흐름: 잘 맞물리는 날, 바뀌기 쉬운 날, 그날에 걸린 내 일정. 올해 앞뒤 1년만.
    'GET /api/month': async (ctx, body, res, url) => {
      const birth = birthOf(ctx.profile);
      if (!birth) return [400, { error: '내 생년월일을 먼저 넣어 주세요.', needsProfile: true }];
      const t = today(), ym = url.searchParams.get('ym') ?? t.slice(0, 7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || Math.abs(Number(ym.slice(0, 4)) - Number(t.slice(0, 4))) > 1) return [400, { error: '올해 앞뒤 1년만 볼 수 있어요.' }];
      const from = Date.parse(`${ym}-01T00:00:00+09:00`);
      try { return [200, monthFlow(birth, ym, ctx.schedule.listEvents(new Date(from).toISOString(), new Date(from + 32 * 864e5).toISOString()), t, holidayName)]; }
      catch (e) { return [400, { error: e instanceof RangeError ? e.message : '이 달은 계산할 수 없어요.' }]; }
    },
    'GET /api/people': async ctx => {
      const birth = birthOf(ctx.profile);
      const paid = await paidOf(ctx);
      return [200, { max: limitsOf(paid).people, paid, people: ctx.people.map(p => personView(birth, p, paid)), options: { rel: RELS, role: ROLES, style: STYLES } }];
    },
    'POST /api/people': async (ctx, body) => {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name || name.length > 20) return [400, { error: '별칭을 20자 안으로 적어 주세요.' }];
      const paid = await paidOf(ctx);
      const full = peopleFull(ctx, paid);
      if (full) return [full.status, { error: full.error, upsell: !paid }];
      // 생일은 선택이에요. 넣으면 일주 번호만 남기고 생년월일은 버립니다.
      const pb = personBirth(body);
      if (pb.error) return [400, { error: pb.error }];
      let info; try { info = cleanPersonInfo(body); } catch (e) { return [400, { error: e.message }]; }
      const person = { id: `p_${randomBytes(6).toString('hex')}`, name, ...(pb.pillar != null ? { pillar: pb.pillar } : {}), ...dropNull(info), createdAt: new Date().toISOString() };
      ctx.people.push(person);
      await ctx.savePeople();
      const birth = birthOf(ctx.profile);
      const can = birth && person.pillar != null;
      return [200, { person: personView(birth, person, paid), compat: paid && can ? compatCard(birth, person) : null, compatLocked: !paid && !!can }];
    },
    // 유료 플랜: 안드로이드 앱 안 구글 플레이 결제만. 가입은 앱에서 구글 결제창으로, 해지는 구글 플레이 구독 관리에서.
    'GET /api/billing': async ctx => [200, { ...(await billing.view(ctx.uid)), prelaunch: await prelaunchView(ctx.uid) }],
    'POST /api/billing/play/verify': async (ctx, body) => billingCall(() => billing.verify(ctx.uid, { purchaseToken: body.purchaseToken, productId: body.productId })),
    // 시험 모드(운영 배포가 아닐 때만): 구글 결제창 대신 가짜 구매를 만들고 바로 확인합니다.
    ...(billing._fake ? { 'POST /api/billing/fake-buy': async (ctx, body) => billingCall(async () => { const productId = billing.products[body.period === 'year' ? 'year' : 'month']; const token = `fake-${ctx.uid}-${Date.now()}`; const trial = body.trial === true && body.period !== 'year' && (await billing.view(ctx.uid)).trialEligible; billing._fake.buy(token, productId, { trial }); return billing.verify(ctx.uid, { purchaseToken: token, productId }); }) } : {}),
    // 앱 로그아웃: 이 기기의 열쇠만 지웁니다.
    'POST /api/app/logout': async (ctx, body, res, url, req) => { if (appAuth && req) await appAuth.revoke(req); return [200, { ok: true }]; },
    'POST /api/account/delete': async (ctx, body, res) => {
      if (!auth) return [400, { error: '내 컴퓨터 모드에는 계정이 없어요.' }];
      if (body.confirm !== true) return [400, { error: '탈퇴를 확인해 주세요.' }];
      await billing.forget(ctx.uid);
      await appAuth.revokeAll(ctx.uid);
      await push.forget(ctx.uid);
      await exporter.remove(ctx.uid);
      await mcpKeys.remove(ctx.uid);
      await referrals.forget(ctx.uid);
      await count(() => metrics.forget(ctx.uid));
      const u = await users.remove(ctx.uid);
      if (u?.provider === 'kakao') await social.unlink('kakao', u.sub);
      res.setHeader('set-cookie', auth.clearCookie());
      return [200, { ok: true, login: '/login' }];
    }
  };

  // MCP 토큰의 주인 찾기: OAuth 토큰이면 그 토큰을 허락한 사람, 고정 토큰이면 운영자(로그인이 없으면 local).
  const mcp = createMcpHandler({
    open: openUser, today, appUrl: publicUrl ?? 'http://127.0.0.1:8787',
    resolveKey: token => mcpKeys.resolve(token),
    // 도구를 부를 때마다 플랜과 분당 횟수를 확인합니다. 연결과 도구 목록은 무료도 열어 둡니다.
    gate: async uid => {
      if (!(await plans.isPaid(uid))) return `때마침 MCP 연동은 유료 플랜에서 쓸 수 있어요. 때마침 앱의 연동 탭에서 구독할 수 있어요: ${publicUrl ?? 'http://127.0.0.1:8787'}/#settings`;
      const n = await store.incr(`rate:mcp:${uid}:${Math.floor(Date.now() / 60000)}`, 120);
      return n > MCP_PER_MINUTE ? `1분에 ${MCP_PER_MINUTE}번까지 부를 수 있어요. 잠시 뒤에 다시 시도해 주세요.` : null;
    },
    authenticate: (oauth || mcpToken) ? async bearer => {
      if (mcpToken && bearer === mcpToken) { const uid = auth ? 'owner' : 'local'; await users.ensure(uid, auth ? 'password' : 'local'); return uid; }
      const rec = oauth ? await oauth.verifyAccessToken(bearer) : null;
      return rec?.uid && await users.get(rec.uid) ? rec.uid : null;
    } : null,
    ...(oauth ? { resourceMetadataUrl: oauth.prmUrl, scope: SCOPE } : {})
  });
  const sameOrigin = req => { const o = req.headers.origin; return !o || o === 'null' || (publicUrl && o === new URL(publicUrl).origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o); };
  // 소셜 로그인이 켜져 있으면 운영자 비밀번호 칸은 숨깁니다(제이크 12/9). 운영자는 /login?owner=1 로 엽니다.
  const loginPage = (res, code, next, error, extraHeaders = {}, showPw = false) => {
    const n = encodeURIComponent(next);
    const sso = (social?.enabled ?? []).map(p => ssoButton(p, `/auth/${p}?next=${escapeHtml(n)}`)).join('');
    const pw = auth?.passwordLogin && (!sso || showPw) ? `<form method="post" action="/login" class="auth-form"><input type="hidden" name="next" value="${escapeHtml(next)}"><label for="pw">운영자 비밀번호</label><input id="pw" name="password" type="password" autocomplete="current-password" required${sso ? '' : ' autofocus'}><button type="submit" class="btn${sso ? ' ghost' : ' primary'}">들어가기</button></form>` : '';
    res.writeHead(code, { ...PAGE_HEADERS, ...extraHeaders });
    res.end(page('로그인', `<h1>때마침 시작하기</h1><p class="muted">마침이가 기다리고 있어요.</p>${error ? `<p class="auth-error" role="alert">${escapeHtml(error)}</p>` : ''}${sso ? `<div class="sso-list">${sso}</div><p class="small muted">이메일은 받지 않아요. 로그인 계정의 고유 번호만 써서 내 일정을 구분해요.</p>` : ''}${pw}<p class="auth-links"><a href="/about">때마침 소개</a> · <a href="/privacy">개인정보처리방침</a></p>`));
  };
  // 로그인 없이 보는 공개 페이지(구글 OAuth 확인·플레이 콘솔이 요구하는 홈페이지와 개인정보처리방침)
  const PAGE_ALIAS = { '/privacy': '/privacy.html', '/about': '/about.html' };
  const safeNext = n => (typeof n === 'string' && /^\/(?![\/\\])/.test(n) ? n : '/');

  const go = (res, to) => { res.writeHead(302, { location: to, 'cache-control': 'no-store' }); res.end(); };
  /** 설정 화면에 보낼 프리런칭 상태 */
  async function prelaunchView(uid) {
    const rec = await prelaunch.memberRec(uid);
    if (!rec) return null;
    const cfg = await prelaunch.config();
    return { member: true, open: cfg.open, joinedAt: rec.joinedAt, endedAt: cfg.open ? null : (cfg.closedAt ?? null), aiPerDay: cfg.aiPerDay };
  }
  /** 프리런칭 링크 페이지(/pre/<코드>). 로그인 전이면 로그인하고 돌아오기, 로그인했으면 참여 버튼. 스크립트 없이 폼만. */
  // 링크 미리보기(카톡·문자 등). 이미지는 랜딩과 같은 1200x630, 주소는 이 앱 기준(프리런칭 주소).
  const preOg = (url) => {
    const base = publicUrl ?? '';
    const t = '때마침 프리런칭에 초대받았어요', d = '앱 출시 전, 내 사주를 아는 AI 일정 비서 마침이의 유료 기능을 웹에서 결제 없이 먼저 써 보세요.';
    return [`<meta name="description" content="${escapeHtml(d)}">`, `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="때마침">`, `<meta property="og:title" content="${escapeHtml(t)}">`, `<meta property="og:description" content="${escapeHtml(d)}">`,
      `<meta property="og:image" content="${escapeHtml(base)}/assets/landing/og.jpg">`, `<meta property="og:image:width" content="1200">`, `<meta property="og:image:height" content="630">`, `<meta property="og:image:alt" content="중요한 자리는, 때마침. AI 일정 비서 마침이">`,
      ...(url ? [`<meta property="og:url" content="${escapeHtml(base + url)}">`] : []), `<meta name="twitter:card" content="summary_large_image">`].join('');
  };
  async function prelaunchPage(req, res, code) {
    const html = (status, inner) => { res.writeHead(status, { ...PAGE_HEADERS, 'x-robots-tag': 'noindex, nofollow' }); res.end(page('프리런칭', inner, status === 200 ? preOg(`/pre/${String(code).toUpperCase()}`) : '')); };
    if (!(await allowAttempt(store, clientIp(req), 'pre', 60, 900))) return html(429, '<h1>잠시 뒤에 다시 열어 주세요</h1>');
    if (!auth) return go(res, '/');
    if (!preHere) return html(404, '<h1>없는 주소예요</h1>');
    code = String(code).toUpperCase();
    const me = await currentUser(req);
    const already = me ? await prelaunch.memberRec(me) : null;
    const c = await prelaunch.check(code);
    if (c.reason === 'closed') return html(410, '<h1>프리런칭이 끝났어요</h1><p class="small">참여해 주셔서 고마워요. 이제 때마침 앱에서 만나요. 참여했던 계정의 일정·사람·기록은 그대로 있어요.</p><p><a class="btn primary" href="/">때마침 열기</a></p>');
    if (already) return go(res, '/');
    if (c.reason === 'code') return html(404, '<h1>열 수 없는 프리런칭 링크예요</h1><p class="small">링크가 바뀌었을 수 있어요. 링크를 보낸 분께 새 링크를 받아 주세요.</p>');
    if (c.reason === 'full') return html(409, '<h1>프리런칭 자리가 다 찼어요</h1><p class="small">지금은 무료로 가입해 쓸 수 있어요. 자리가 늘어나면 다시 알려 드릴게요.</p><p><a class="btn ghost" href="/login">무료로 시작하기</a></p>');
    const action = `/pre/${escapeHtml(code)}`;
    if (req.method === 'POST' && me) {
      if (!sameOrigin(req)) return html(403, '<h1>다른 곳에서 보낸 요청이에요</h1>');
      const r = await prelaunch.join(me, code);
      if (!r.ok) return html(409, '<h1>참여하지 못했어요</h1><p class="small">자리가 방금 다 찼어요.</p><p><a class="btn primary" href="/">때마침 열기</a></p>');
      if (!r.already) await count(() => metrics.bump('pre_join'));
      return go(res, '/#settings');
    }
    if (req.method !== 'GET') return html(405, '<h1>열 수 없는 요청이에요</h1>');
    const cfg = c.cfg;
    const head = `<h1>때마침 프리런칭에 초대받았어요</h1>
<p class="small">때마침은 내 사주를 아는 일정 비서예요. 앱 출시 전까지 웹에서 유료 기능을 결제 없이 모두 써 볼 수 있어요.</p>
<ul class="small pre-list">
<li>똑똑한 마침이(AI)와 대화: 하루 ${cfg.aiPerDay}번</li>
<li>ChatGPT·Claude 같은 AI 앱에 내 일정 연결(개인 MCP 주소)</li>
<li>만나는 사람 50명, 상대와 궁합 보기, 궁합 맞춘 시간 찾기 제한 없음</li>
<li>내 캘린더 여러 개 가져오기</li>
</ul>
<p class="small"><b>꼭 알아 두세요</b></p>
<ul class="small pre-list">
<li>결제는 없어요. 카드나 결제 정보를 묻지 않아요.</li>
<li>프리런칭은 때마침 앱 출시와 함께 끝나요. 끝나면 무료 플랜으로 돌아가고, 개인 MCP 주소는 멈춰요.</li>
<li>가입 정보와 일정·사람·대화 기록은 그대로 남아요. 계속 쓰거나 탈퇴할 수 있어요.</li>
<li>써 보신 뒤 오늘 화면 위 띠에서 의견을 보내거나 안드로이드 내부 테스트를 신청할 수 있어요.</li>
</ul>`;
    if (me) return html(200, `${head}<form method="post" action="${action}"><button class="btn primary" type="submit">프리런칭 참여하기</button></form>`);
    return html(200, `${head}<p><a class="btn primary" href="/login?next=${encodeURIComponent(`/pre/${code}`)}">구글·카카오로 시작하기</a></p><p class="small muted">로그인하면 이 화면으로 돌아와요. 처음이면 바로 가입돼요.</p>`);
  }
  /** 프리런칭 다음 단계(/pre/next): 의견 보내기와 안드로이드 내부 테스트 신청(구글 플레이 이메일). 스크립트 없이 폼만. */
  async function prelaunchNext(req, res) {
    const html = (status, inner) => { res.writeHead(status, { ...PAGE_HEADERS, 'x-robots-tag': 'noindex, nofollow' }); res.end(page('의견·내부 테스트 신청', inner)); };
    if (!auth) return go(res, '/');
    if (!preHere) return html(404, '<h1>없는 주소예요</h1>');
    const me = await currentUser(req);
    if (!me) return go(res, '/login?next=%2Fpre%2Fnext');
    let notice = '', bad = false, keepText = '', keepEmail = '';
    if (req.method === 'POST') {
      if (!sameOrigin(req)) return html(403, '<h1>다른 곳에서 보낸 요청이에요</h1>');
      if (!(await allowAttempt(store, clientIp(req), 'pre-next', 30, 900))) return html(429, '<h1>잠시 뒤에 다시 해 주세요</h1>');
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 8192) return html(413, '<h1>내용이 너무 길어요</h1>'); }
      const f = Object.fromEntries(new URLSearchParams(raw));
      if (f.do === 'feedback') {
        const text = String(f.text ?? '').replace(/[\u0000-\u0008\u000b-\u001f]+/g, ' ').trim();
        if (!text) { notice = '한 글자 이상 적어 주세요.'; bad = true; }
        else if (text.length > 1000) { notice = '1,000자 안으로 적어 주세요.'; bad = true; keepText = text.slice(0, 1000); }
        else {
          const r = await prelaunch.addFeedback(me, text);
          if (r.ok) { notice = '의견을 받았어요. 고마워요. 꼼꼼히 읽어 볼게요.'; await count(() => metrics.bump('pre_feedback')); }
          else { notice = '오늘은 의견을 많이 보내 주셨어요. 내일 다시 보내 주세요.'; bad = true; keepText = text; }
        }
      } else if (f.do === 'tester') {
        const email = String(f.email ?? '').trim().toLowerCase();
        keepEmail = email;
        if (!/^[^\s@<>"']{1,64}@[^\s@<>"']{1,180}\.[a-z]{2,}$/.test(email) || email.length > 254) { notice = '이메일 주소를 다시 확인해 주세요.'; bad = true; }
        else if (f.consent !== 'yes') { notice = '안내를 확인하고 체크해 주세요.'; bad = true; }
        else { await prelaunch.setTester(me, email); notice = '내부 테스트를 신청했어요. 초대가 준비되면 구글 플레이에서 받을 수 있어요.'; await count(() => metrics.bump('pre_tester')); }
      } else if (f.do === 'untester') { await prelaunch.dropTester(me); notice = '신청을 취소하고 이메일을 지웠어요.'; }
      else return html(400, '<h1>알 수 없는 요청이에요</h1>');
    } else if (req.method !== 'GET') return html(405, '<h1>열 수 없는 요청이에요</h1>');
    const t = await prelaunch.tester(me);
    const tester = t
      ? `<p class="small">신청한 이메일: <b>${escapeHtml(t.email)}</b></p><p class="small muted">구글 플레이에 초대 목록이 올라가면 같은 이메일로 로그인한 플레이 스토어에서 때마침을 받을 수 있어요.</p><form method="post" action="/pre/next"><input type="hidden" name="do" value="untester"><button class="btn ghost" type="submit">신청 취소하기</button></form>`
      : `<form method="post" action="/pre/next" class="form pre-form"><input type="hidden" name="do" value="tester">
<label for="pre-email" class="small">구글 플레이 스토어에 로그인한 구글 계정 이메일</label>
<input id="pre-email" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" required placeholder="name@gmail.com" value="${escapeHtml(keepEmail)}">
<label class="check small"><input type="checkbox" name="consent" value="yes" required> 이 이메일을 구글 플레이 내부 테스트 초대에만 쓰는 데 동의해요. 정식 출시 뒤나 신청을 취소하면 바로 지워요.</label>
<button class="btn primary" type="submit">내부 테스트 신청하기</button></form>`;
    html(200, `<h1>써 보니 어떠셨어요?</h1>
<p class="small">정식 앱이 나오기 전에 의견을 듣고, 안드로이드 앱 내부 테스트에 먼저 초대해 드려요.</p>
${notice ? `<p class="status ${bad ? 'bad' : 'good'}" role="status">${escapeHtml(notice)}</p>` : ''}
<h2 class="pre-h">의견 보내기</h2>
<form method="post" action="/pre/next" class="form pre-form"><input type="hidden" name="do" value="feedback">
<label for="pre-text" class="small">좋았던 점, 불편했던 점, 있었으면 하는 기능 무엇이든 적어 주세요.</label>
<textarea id="pre-text" name="text" rows="5" maxlength="1000" required>${escapeHtml(keepText)}</textarea>
<button class="btn primary" type="submit">의견 보내기</button></form>
<h2 class="pre-h">안드로이드 내부 테스트 신청</h2>
<p class="small muted">안드로이드 폰에서만 받을 수 있어요. 아이폰 앱은 아직 없어요.</p>
${tester}
<p><a class="btn ghost" href="/">때마침으로 돌아가기</a></p>`);
  }
  /** 운영자 프리런칭 화면: 열기·끝내기(스위치), 링크 바꾸기, 자리·대화 한도. */
  async function prelaunchAdmin(req, res, uid) {
    const html = (status, inner) => { res.writeHead(status, { ...PAGE_HEADERS, 'x-robots-tag': 'noindex, nofollow' }); res.end(page('프리런칭 관리', inner)); };
    let notice = '';
    if (req.method === 'POST') {
      if (!sameOrigin(req)) return html(403, '<h1>다른 곳에서 보낸 요청이에요</h1>');
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 2048) return html(413, '<h1>내용이 너무 길어요</h1>'); }
      const f = Object.fromEntries(new URLSearchParams(raw));
      if (f.do === 'close' && f.confirm !== 'yes') notice = '끝내려면 확인 칸을 체크해 주세요.';
      else {
        try { await prelaunch.update(f.do, f); notice = { open: '프리런칭을 열었어요.', close: '프리런칭을 끝냈어요. 참여자의 유료 권한을 거뒀어요(가입 정보·기록은 그대로).', newcode: '링크를 바꿨어요. 예전 링크로는 새로 참여할 수 없어요.', limits: '한도를 저장했어요.' }[f.do]; }
        catch { notice = '알 수 없는 동작이에요.'; }
      }
      console.info('[prelaunch] admin', JSON.stringify({ uid, do: f.do }));
    } else if (req.method !== 'GET') return html(405, '<h1>열 수 없는 요청이에요</h1>');
    const cfg = await prelaunch.config(), n = await prelaunch.count(), ai = await prelaunch.aiUsedToday();
    const link = cfg.code ? `${prelaunchOpt.url ?? baseOf(res)}/pre/${cfg.code}` : null;
    const box = await prelaunch.inbox();
    const day = at => escapeHtml(kstParts(at).date + ' ' + kstParts(at).time);
    const inboxHtml = `<h2 class="pre-h">내부 테스트 신청 ${box.testers.length}명</h2>
${box.testers.length ? `<p class="small muted">플레이 콘솔 › 테스트 › 내부 테스트 › 테스터 › 이메일 목록에 붙여 넣으세요(쉼표로 구분).</p><textarea readonly rows="4" class="pre-emails">${escapeHtml(box.testers.map(t => t.email).join(', '))}</textarea>` : '<p class="small muted">아직 신청이 없어요.</p>'}
<h2 class="pre-h">받은 의견 ${box.feedback.length}개</h2>
${box.feedback.length ? `<ul class="small pre-list pre-fb">${box.feedback.slice(0, 100).map(f => `<li><span class="muted">${day(f.at)}</span><br>${escapeHtml(f.text)}</li>`).join('')}</ul>` : '<p class="small muted">아직 의견이 없어요.</p>'}`;
    const num = (name, label, v) => `<label class="small">${label} <input type="number" name="${name}" value="${escapeHtml(String(v))}" min="0" inputmode="numeric"></label>`;
    const btn = (doName, label, extra = '', cls = 'primary') => `<form method="post" action="/admin/prelaunch"><input type="hidden" name="do" value="${doName}">${extra}<button class="btn ${cls}" type="submit">${label}</button></form>`;
    html(200, `<h1>프리런칭 관리</h1>
${notice ? `<p class="status good" role="status">${escapeHtml(notice)}</p>` : ''}
<p class="small">상태: <b>${cfg.open ? '열림' : '닫힘'}</b>${prelaunchOpt.off ? ' (환경 변수 TTEMACHIM_PRELAUNCH=off로 강제 종료 중)' : ''}${cfg.from === 'env' ? ' · 환경 변수 코드로 시작' : ''}</p>
<p class="small">참여 ${n}명 / 자리 ${cfg.seats}명 · 오늘 똑똑한 마침이 ${ai}번 / 하루 예산 ${cfg.aiBudgetPerDay}번 · 한 사람 하루 ${cfg.aiPerDay}번</p>
${link ? `<p class="small">참여 링크<br><b class="pre-link">${escapeHtml(link)}</b></p>` : ''}
${cfg.open
  ? btn('close', '프리런칭 끝내기', '<label class="check small"><input type="checkbox" name="confirm" value="yes"> 참여자 전원의 유료 권한을 지금 거둬요. 가입 정보·기록은 남아요.</label>', 'danger') + btn('newcode', '링크 바꾸기(예전 링크 막기)', '', 'ghost')
  : btn('open', cfg.code ? '프리런칭 다시 열기' : '프리런칭 열기(링크 만들기)')}
<form method="post" action="/admin/prelaunch"><input type="hidden" name="do" value="limits">${num('seats', '자리', cfg.seats)} ${num('aiPerDay', '한 사람 하루 대화(최대 50)', cfg.aiPerDay)} ${num('aiBudgetPerDay', '전체 하루 대화 예산', cfg.aiBudgetPerDay)}<button class="btn ghost" type="submit">한도 저장</button></form>
${inboxHtml}
<p class="small muted">대화 1번 약 7원(Haiku 추정치, 실측 아님)이라 전체 하루 예산 ${cfg.aiBudgetPerDay}번이면 하루 최대 약 ${(cfg.aiBudgetPerDay * 7).toLocaleString('ko-KR')}원이에요.</p>`);
  }
  /** 선물 링크 페이지. 로그인했으면 받기 버튼, 아니면 로그인하고 돌아오기. 스크립트 없이 폼만. */
  async function giftPage(req, res, code) {
    const html = (status, inner, headers = {}) => { res.writeHead(status, { ...PAGE_HEADERS, 'x-robots-tag': 'noindex, nofollow', ...headers }); res.end(page('이용권 선물', inner)); };
    if (!(await allowAttempt(store, clientIp(req), 'gift', 30, 900))) return html(429, '<h1>잠시 뒤에 다시 열어 주세요</h1>');
    if (!GIFT_RE.test(code)) return html(404, '<h1>열 수 없는 선물 링크예요</h1>');
    const me = auth ? await currentUser(req) : 'local';
    const g = await referrals.peekGift(code);
    if (req.method === 'POST' && me) {
      const [st, r] = await refCall(() => referrals.claimGift(me, code));
      if (st !== 200) return html(st, `<h1>받지 못했어요</h1><p class="small">${escapeHtml(r.error)}</p><p><a class="btn primary" href="/">때마침 열기</a></p>`);
      return html(200, `<h1>1달 무료이용권을 받았어요</h1><p class="small">설정 › 추천·이용권에서 쓰면 그날부터 한 달 유료 기능이 열려요(구독 중이면 다음 결제가 0원). ${escapeHtml(new Date(r.voucher.exp).toISOString().slice(0, 10))}까지 쓸 수 있어요.</p><p><a class="btn primary" href="/">때마침 열기</a></p>`);
    }
    if (req.method !== 'GET') return html(405, '<h1>열 수 없는 요청이에요</h1>');
    if (!g) return html(404, '<h1>받을 수 없는 선물 링크예요</h1><p class="small">기간이 지났거나, 이미 받았거나, 보낸 분이 취소했어요.</p>');
    const head = `<h1>${escapeHtml(g.fromName)}님이 때마침 1달 무료이용권을 보냈어요</h1><p class="small">때마침은 내 사주를 아는 일정 비서예요. 이용권을 쓰면 똑똑한 마침이·AI 앱 연동(MCP)·궁합 보기 같은 유료 기능을 한 달 동안 써요. ${escapeHtml(g.exp.slice(0, 10))}까지 받을 수 있어요.</p>`;
    if (me) return html(200, `${head}<form method="post" action="/g/${escapeHtml(code)}"><button class="btn primary" type="submit">이용권 받기</button></form>`);
    const giverCode = await referrals.codeOf(g.from);
    return html(200, `${head}<p><a class="btn primary" href="/login?next=${encodeURIComponent(`/g/${code}`)}">로그인하고 받기</a></p><p class="small muted">처음이면 구글이나 카카오로 바로 가입돼요.</p>`, refFromCookie(req) ? {} : { 'set-cookie': refCookie(giverCode, 'gift') });
  }

  /** 미팅 안내 링크 공개 페이지 GET/POST, 그리고 캘린더 파일(/s/<토큰>/ics) */
  async function sharePublic(req, res, token, sub) {
    const html = (code, inner) => { res.writeHead(code, { ...PAGE_HEADERS, 'x-robots-tag': 'noindex, nofollow' }); res.end(page('미팅 안내', inner)); };
    const gone = () => html(404, '<h1>열 수 없는 링크예요</h1><p class="small">기간이 지났거나 보낸 분이 링크를 닫았어요.</p>');
    if (!(await allowAttempt(store, clientIp(req), 'share', 60, 900))) return html(429, '<h1>잠시 뒤에 다시 열어 주세요</h1>');
    const rec = await share.load(token);
    if (!rec) return gone();
    // 일정은 보낸 분 캘린더의 지금 상태로 보여 줘요(옮겼으면 바뀐 시각).
    const owner = !auth || (await users.get(rec.uid)) ? await openUser(rec.uid) : null;
    const event = owner?.schedule.get(rec.eventId);
    if (!event) return html(410, '<h1>바뀐 일정이에요</h1><p class="small">보낸 분이 일정을 지웠거나 옮겼어요. 보낸 분께 다시 확인해 주세요.</p>');
    const live = { ...rec, start: event.start, end: event.end ?? null, location: event.location ?? null, title: rec.title ? event.title : null };
    const base = baseOf(res), link = `${base}/s/${token}`;
    // 받은 사람의 반응은 보낸 분의 그 일정에도 바로 남겨요(내 캘린더 업데이트).
    const markGuest = async patch => { try { owner.schedule.setGuest(rec.eventId, { to: rec.to, ...patch }); await owner.persist(); } catch {} };
    const markSaved = async via => { if (rec.savedAt) return; rec.savedAt = new Date(clock()).toISOString(); await share.save(token, rec); await markGuest({ savedAt: rec.savedAt, savedVia: via }); };
    if (sub === 'ics' || sub === 'gcal') {
      if (req.method !== 'GET') return html(405, '<h1>열 수 없는 요청이에요</h1>');
      await markSaved(sub === 'ics' ? 'ics' : 'google');
      if (sub === 'gcal') { res.writeHead(302, { location: gcalUrl(live, link), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); return res.end(); }
      res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="meeting.ics"', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' });
      return res.end(shareIcs(live, link, clock()));
    }
    // 사주로 미팅 조언 듣기: 상대가 알려 준 계산값(암호화 보관)으로만 다시 보여 줘요. 내가 직접 넣은 생일이면 보여 주지 않아요.
    const person = rec.personId ? owner.people.find(p => p.id === rec.personId) : null;
    const tasteOf = () => (rec.birthDone && person?.sealed && person.pillar != null ? meetingTaste(person.natal ?? person.pillar, birthOf(owner.profile), kstParts(event.start).date, rec.from) : null);
    // 받은 사람이 때마침에 가입하면 보낸 사람이 추천인이 되도록(이미 다른 링크 쿠키가 있으면 그대로)
    const refHdr = !auth || refFromCookie(req) ? {} : { 'set-cookie': refCookie(await referrals.codeOf(rec.uid), 'share') };
    const show = (code, opts = {}) => { res.writeHead(code, { ...PAGE_HEADERS, 'x-robots-tag': 'noindex, nofollow', ...refHdr }); res.end(sharePage(live, token, { base, taste: tasteOf(), ...opts })); };
    if (req.method === 'GET') return show(200);
    if (req.method !== 'POST') return html(405, '<h1>열 수 없는 요청이에요</h1>');
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 4096) return html(413, '<h1>내용이 너무 길어요</h1>'); }
    const f = new URLSearchParams(raw);
    const again = (notice, bad = false, code = 200, opts = {}) => show(code, { notice, bad, ...opts });
    const act = f.get('do');
    if (act === 'answer' && rec.question) {
      if (rec.answer) return again('이미 답변을 보냈어요.', true, 409);
      const a = String(f.get('answer') ?? '').trim().replace(/[\u0000-\u0008\u000b-\u001f]+/g, ' ').slice(0, 300);
      if (!a) return again('한 글자 이상 적어 주세요.', true, 400);
      rec.answer = a; live.answer = a; await share.save(token, rec);
      await markGuest({ answer: a, answeredAt: new Date(clock()).toISOString() });
      return again('답변을 보냈어요. 캘린더 파일이 곧 내려받아져요. 안 되면 아래 버튼을 눌러 주세요.', false, 200, { saveNow: true });
    }
    if (act === 'decline' && rec.askBirthday && !rec.birthDone) {
      rec.declined = true; live.declined = true; await share.save(token, rec);
      return again('알겠어요. 생일은 묻지 않을게요.');
    }
    if (act === 'birth' && rec.askBirthday && !rec.birthDone) {
      if (f.get('consent') !== 'yes') return again('안내를 읽고 체크해 주세요.', true, 400);
      const date = String(f.get('date') ?? '');
      const time = String(f.get('time') ?? '').trim();
      let natal;
      try {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) throw new RangeError();
        if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new RangeError();
        natal = natalPillars(date, time || null);
      } catch { return again('생년월일과 시각을 다시 확인해 주세요(1900년 2월 5일 ~ 오늘).', true, 400); }
      if (!person) return gone();
      // 생년월일·시각은 여기서 버리고, 네 기둥 번호만 암호화해 보낸 분의 그 미팅 상대 프로필에 붙여요.
      // 본인이 직접 알려 준 값이 가장 정확하니 보낸 분이 넣어 둔 생일보다 앞서요.
      person.sealed = share.pillars.seal(natal); person.pillar = natal.day; person.natal = natal; await owner.savePeople();
      rec.birthDone = true; rec.declined = false; live.birthDone = true; live.declined = false; await share.save(token, rec);
      await markGuest({ tasteAt: new Date(clock()).toISOString() });
      return again('', false, 200, { taste: tasteOf() });
    }
    return again('다시 시도해 주세요.', true, 400);
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const send = (code, obj, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(obj)); };
    const redirect = (to, headers = {}) => { res.writeHead(302, { location: to, 'cache-control': 'no-store', ...headers }); res.end(); };
    try {
      // 안드로이드 앱(https://localhost)에서 오는 API 요청만 교차 출처로 열어 둡니다. 쿠키는 쓰지 않고 Bearer 열쇠만(credentials 없음).
      const origin = req.headers.origin;
      if (origin && APP_ORIGINS.has(origin) && url.pathname.startsWith('/api/')) {
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'origin');
        if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'authorization, content-type, x-ttemachim', 'access-control-max-age': '600' }); return res.end(); }
      }
      // 앱 로그인 열쇠 받기(로그인 문 앞). 브라우저 로그인 끝에 받은 코드, 또는 운영자 비밀번호.
      if ((url.pathname === '/api/app/session' || url.pathname === '/api/app/password' || url.pathname === '/api/app/kakao') && req.method === 'POST' && appAuth) {
        if (!/^application\/json/.test(req.headers['content-type'] ?? '') || req.headers['x-ttemachim'] !== '1') return send(403, { error: '허용되지 않은 요청입니다.' });
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 4096) return send(413, { error: '요청이 너무 큽니다.' }); }
        let b; try { b = JSON.parse(raw || '{}'); } catch { return send(400, { error: 'JSON 형식이 아닙니다.' }); }
        if (url.pathname === '/api/app/session') {
          if (!(await allowAttempt(store, clientIp(req), 'appsess', 30, 900))) return send(429, { error: '시도가 너무 많아요. 15분 뒤에 다시 해 주세요.' });
          const token = await appAuth.exchange(b.code, b.verifier);
          return token ? send(200, { token }) : send(400, { error: '로그인이 만료됐어요. 다시 시도해 주세요.' });
        }
        if (url.pathname === '/api/app/kakao') {
          // 카카오톡 간편로그인(앱 안 카카오 SDK): 기기의 카카오톡 로그인으로 받은 액세스 토큰을 서버가 카카오에 확인하고 열쇠를 줍니다.
          if (!(await allowAttempt(store, clientIp(req), 'appkakao', 30, 900))) return send(429, { error: '시도가 너무 많아요. 15분 뒤에 다시 해 주세요.' });
          const r = await social.verifyKakaoToken(b.accessToken);
          if (r.error) return send(r.status ?? 400, { error: r.error });
          const { uid } = await users.fromIdentity(r);
          return send(200, { token: await appAuth.issueToken(uid) });
        }
        if (!auth.passwordLogin) return send(400, { error: '비밀번호 로그인은 꺼져 있어요.' });
        if (!(await allowAttempt(store, clientIp(req), 'login', 10, 900))) return send(429, { error: '시도가 너무 많아요. 15분 뒤에 다시 해 주세요.' });
        const pwUid = auth.passwordUser(b.password);
        if (!pwUid) return send(401, { error: '비밀번호가 맞지 않아요.' });
        await users.ensure(pwUid, 'password');
        return send(200, { token: await appAuth.issueToken(pwUid) });
      }
      // 앱이 쓸 수 있는 로그인 방식(로그인 문 앞, 비밀값 없음)
      if (url.pathname === '/api/app/login-options' && req.method === 'GET') {
        // review: 심사 전용 비밀번호가 켜져 있으면 앱이 소셜 로그인 아래에 '심사용 로그인' 칸을 보여 줘요.
        return send(200, { providers: social?.enabled ?? [], kakaoNative: !!social?.kakaoNative, password: !!auth?.passwordLogin, review: !!reviewPassword, base: publicUrl ?? null });
      }
      if (oauth && await oauth.handle(req, res, url)) return;
      if (url.pathname === '/login') {
        if (!auth) return redirect('/');
        if (req.method === 'GET') return (await currentUser(req)) ? redirect(safeNext(url.searchParams.get('next'))) : loginPage(res, 200, safeNext(url.searchParams.get('next')), undefined, {}, url.searchParams.get('owner') === '1');
        if (req.method !== 'POST') return send(405, { error: 'GET과 POST만 됩니다.' });
        if (!sameOrigin(req)) return send(403, { error: '허용되지 않은 요청입니다.' });
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 4096) return send(413, { error: '요청이 너무 큽니다.' }); }
        const form = Object.fromEntries(new URLSearchParams(raw));
        const next = safeNext(form.next);
        if (!auth.passwordLogin) return loginPage(res, 400, next, '비밀번호 로그인은 꺼져 있어요.');
        if (!(await allowAttempt(store, clientIp(req), 'login', 10, 900))) return loginPage(res, 429, next, '시도가 너무 많아요. 15분 뒤에 다시 해 주세요.', {}, true);
        const pwUid = auth.passwordUser(form.password);
        if (!pwUid) return loginPage(res, 401, next, '비밀번호가 맞지 않아요.', {}, true);
        await users.ensure(pwUid, 'password');
        return redirect(next, { 'set-cookie': auth.sessionCookie(pwUid) });
      }
      // 소셜 로그인: /auth/<google|kakao> 로 시작해서 /auth/<…>/callback 으로 돌아옵니다.
      const ssoPath = /^\/auth\/(google|kakao)(\/callback)?$/.exec(url.pathname);
      if (ssoPath && social) {
        if (req.method !== 'GET') return send(405, { error: 'GET만 됩니다.' });
        const [, p, isCallback] = ssoPath;
        if (!isCallback) {
          if (!(await allowAttempt(store, clientIp(req), 'sso', 30, 900))) return loginPage(res, 429, '/', '시도가 너무 많아요. 15분 뒤에 다시 해 주세요.');
          const app = url.searchParams.get('app');
          if (app != null && !isChallenge(app)) return loginPage(res, 400, '/', '앱 로그인 요청이 올바르지 않아요. 앱에서 다시 시작해 주세요.');
          const go = await social.start(p, safeNext(url.searchParams.get('next')), app);
          return go ? redirect(go.location, { 'set-cookie': go.cookie }) : loginPage(res, 404, '/', '쓸 수 없는 로그인 방식이에요.');
        }
        // 톡캘린더 연결도 카카오 로그인과 같은 돌아올 주소를 씁니다. state로 구분.
        if (p === 'kakao') {
          const saved = await kakaocal.claim(url.searchParams.get('state'));
          if (saved) {
            const uid = saved.app ? saved.uid : await currentUser(req);
            let msg = 'ok';
            try { const ctx = uid ? await openUser(uid) : null; await kakaocal.finish(saved, uid, url, ctx ? allEvents(ctx) : []); }
            catch (e) { msg = e instanceof KakaoCalError ? e.message : '카카오 연결을 마치지 못했어요. 다시 시도해 주세요.'; if (!(e instanceof KakaoCalError)) console.error('[kakaocal] finish', e?.message); }
            if (saved.app) {
              const to = `${APP_SCHEME}://kakaocal?msg=${encodeURIComponent(msg)}`;
              const back = backToApp(to, escapeHtml, msg === 'ok' ? '톡캘린더를 연결했어요' : '연결하지 못했어요');
              res.writeHead(302, { ...PAGE_HEADERS, location: to });
              return res.end(page('앱으로 돌아가기', back.inner, back.head));
            }
            return redirect(`/#kakaocal=${encodeURIComponent(msg)}`);
          }
        }
        const r = await social.finish(p, req, url);
        if (r.error) return loginPage(res, 400, safeNext(r.next), r.error, { 'set-cookie': r.clear });
        const { uid } = await users.fromIdentity(r);
        // 추천·미팅 안내·선물 링크로 들어와 가입했으면 링크를 보낸 사람이 추천인(14일 안, 한 번)
        const ref = refFromCookie(req);
        if (ref) await referrals.trySet(uid, ref.code, ref.via);
        if (ref) r.clear = [].concat(r.clear ?? [], clearRef());
        if (r.app) {
          // 앱에서 시작한 로그인: 브라우저에는 쿠키를 남기지 않고 한 번용 코드로 앱에 돌려보냅니다.
          // 사용자가 누른 로그인에서 이어지는 302라야 Chrome 맞춤 탭이 ttemachim:// 앱 주소로 넘겨 줍니다(본문은 넘어가지 않을 때 대비).
          const to = await appAuth.issueCode(uid, r.app);
          const back = backToApp(to, escapeHtml);
          res.writeHead(302, { ...PAGE_HEADERS, location: to, 'set-cookie': r.clear });
          return res.end(page('앱으로 돌아가기', back.inner, back.head));
        }
        return redirect(safeNext(r.next), { 'set-cookie': [auth.sessionCookie(uid)].concat(r.clear ?? []) });
      }
      if (url.pathname === '/logout' && req.method === 'POST') {
        if (!auth) return redirect('/');
        return redirect('/login', { 'set-cookie': auth.clearCookie() });
      }
      // 운영자 사용 숫자 화면(개수만). 로그인 안 했으면 로그인으로, 운영자가 아니면 없는 주소처럼.
      if (url.pathname === '/admin/metrics' && req.method === 'GET') {
        const uid = auth ? await currentUser(req) : 'local';
        if (!uid) return redirect('/login?next=/admin/metrics');
        if (!admins.has(uid)) { res.writeHead(404, PAGE_HEADERS); return res.end(page('없는 주소', '<h1>없는 주소예요</h1>')); }
        const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days')) || 14));
        res.writeHead(200, PAGE_HEADERS);
        return res.end(metricsPage(await metrics.table(days), days));
      }
      if (url.pathname === '/mcp') return mcp(req, res);
      // 개인 MCP 주소(유료). 주소의 열쇠가 곧 비밀번호라 기록에 주소를 남기지 않습니다.
      const keyPath = /^\/mcp\/k\/([^/]{1,64})$/.exec(url.pathname);
      if (keyPath) { res.setHeader('x-robots-tag', 'noindex, nofollow'); res.setHeader('referrer-policy', 'no-referrer'); res.setHeader('cache-control', 'no-store'); return mcp(req, res, keyPath[1]); }
      // 구독 캘린더(구글·애플·아웃룩이 로그인 없이 가져감). 주소의 토큰이 곧 열쇠라 기록에 주소를 남기지 않습니다.
      // 미팅 안내 링크(로그인 없이 상대가 여는 한 장). 스크립트 없이 폼만 써요.
      // 추천 링크: 코드를 쿠키에 담고 앱(로그인)으로
      const rp = /^\/r\/([^/]{1,12})$/.exec(url.pathname);
      if (rp && req.method === 'GET') {
        const code = rp[1].toUpperCase();
        const owner = CODE_RE.test(code) ? await referrals.ownerOfCode(code) : null;
        if (!owner || !auth) return redirect('/');
        const me = await currentUser(req);
        if (me) { await referrals.trySet(me, code, 'link'); return redirect('/'); }
        return redirect('/login', { 'set-cookie': refCookie(code, 'link') });
      }
      // 프리런칭 링크와 운영자 화면
      if (url.pathname === '/pre/next') return prelaunchNext(req, res);
      const pp = /^\/pre\/([^/]{1,16})$/.exec(url.pathname);
      if (pp) return prelaunchPage(req, res, pp[1]);
      if (url.pathname === '/admin/prelaunch') {
        const uid = auth ? await currentUser(req) : 'local';
        if (!uid) return redirect('/login?next=/admin/prelaunch');
        // 운영자 계정 등록을 돕도록 거절된 계정 번호를 서버 기록에만 남겨요(화면엔 안 보임). TTEMACHIM_ADMIN_UIDS에 넣으면 열려요.
        if (!admins.has(uid)) { console.info('[admin] denied', JSON.stringify({ uid, path: url.pathname })); res.writeHead(404, PAGE_HEADERS); return res.end(page('없는 주소', '<h1>없는 주소예요</h1>')); }
        return prelaunchAdmin(req, res, uid);
      }
      // 선물 링크: 1달 무료이용권 받기
      const gp = /^\/g\/([^/]{1,32})$/.exec(url.pathname);
      if (gp) return giftPage(req, res, gp[1]);
      const sp = /^\/s\/([A-Za-z0-9_-]{24})(?:\/(ics|gcal))?$/.exec(url.pathname);
      if (sp) return sharePublic(req, res, sp[1], sp[2]);
      const calPath = /^\/cal\/([A-Za-z0-9_-]{1,64})\.ics$/.exec(url.pathname);
      if (calPath) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'GET만 됩니다.' });
        let text;
        try { text = await exporter.feed(calPath[1]); }
        catch (e) { if (e instanceof ExportError) return send(e.status, { error: e.message }); throw e; }
        if (text == null) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }); return res.end('없는 캘린더예요.'); }
        res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="ttemachim.ics"', 'cache-control': 'private, max-age=300', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' });
        return res.end(req.method === 'HEAD' ? undefined : text);
      }
      // 안드로이드 앱(TWA)이 이 사이트의 주인임을 확인하는 파일. 패키지 이름과 앱 서명 지문(SHA-256)이 있을 때만 줍니다.
      // 근거: developer.chrome.com/docs/android/trusted-web-activity (Digital Asset Links).
      if (url.pathname === '/.well-known/assetlinks.json' && (req.method === 'GET' || req.method === 'HEAD')) {
        const fps = twa.fingerprints ?? [];
        if (!twa.packageName || !fps.length) return send(404, { error: '앱 연결 정보가 아직 없어요.' });
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*' });
        return res.end(req.method === 'HEAD' ? undefined : JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: twa.packageName, sha256_cert_fingerprints: fps } }]));
      }
      // 매일 결제 크론(Vercel Cron이 Authorization: Bearer <CRON_SECRET>을 보냄): 기간이 지난 플레이 구독을 다시 확인.
      // 알림 예약 실행: Vercel 크론(하루 한 번, /api/cron/notify-daily)과 5분 간격 외부 예약(QStash 등, /api/cron/notify).
      if (url.pathname === '/api/cron/notify' || url.pathname === '/api/cron/notify-daily') {
        if (!cronSecret || req.headers.authorization !== `Bearer ${cronSecret}`) return send(401, { error: '권한이 없어요.' });
        return send(200, await push.tick({ daily: url.pathname.endsWith('-daily') }));
      }
      if (url.pathname === '/api/cron/billing') {
        if (!cronSecret || req.headers.authorization !== `Bearer ${cronSecret}`) return send(401, { error: '권한이 없어요.' });
        return send(200, { ...(await billing.runDaily()), referrals: await referrals.grantMonthly() });
      }
      // 구글 플레이 실시간 개발자 알림(Pub/Sub 푸시, 로그인 없이 옴). 주소의 ?token=으로 확인하고 상태는 구글에 다시 물어 고칩니다.
      if (url.pathname === '/api/billing/play/rtdn' && req.method === 'POST') {
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 16384) return send(413, { error: '요청이 너무 큽니다.' }); }
        const r = await billing.rtdn(raw, url.searchParams.get('token'));
        return send(r.status, { ok: r.status === 200 });
      }
      if (url.pathname.startsWith('/api/')) {
        // 로그인 문: 앱 API는 로그인한 사람만, 자기 저장 공간만.
        const uid = await currentUser(req);
        if (!uid) return send(401, { error: '로그인이 필요해요.', login: '/login' });
        if (req.method === 'POST') {
          // 다른 사이트의 폼 전송을 막기 위해 JSON과 전용 헤더를 요구합니다.
          if (!/^application\/json/.test(req.headers['content-type'] ?? '') || req.headers['x-ttemachim'] !== '1') return send(403, { error: '허용되지 않은 요청입니다.' });
        }
        let body = {};
        if (req.method === 'POST') {
          // .ics 파일 올리기만 크게(3MB 파일 + JSON 여유, Vercel 요청 한도 4.5MB 안).
          // 조각을 모아 한 번에 풀어야 한글이 조각 경계에서 깨지지 않습니다.
          const cap = url.pathname === '/api/calendars/file' ? 4_400_000 : 16384;
          const parts = []; let size = 0;
          for await (const chunk of req) { size += chunk.length; if (size > cap) return send(413, { error: '요청이 너무 큽니다.' }); parts.push(Buffer.from(chunk)); }
          const raw = Buffer.concat(parts).toString('utf8');
          try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { error: 'JSON 형식이 아닙니다.' }); }
        }
        const ctx = await openUser(uid);
        const m = /^\/api\/proposals\/([\w-]+)\/(approve|decline)$/.exec(url.pathname);
        if (m && req.method === 'POST') {
          try {
            if (m[2] === 'approve') { const event = ctx.schedule.approve(m[1], Number(body.option)); await ctx.persist(); return send(200, { event }); }
            ctx.schedule.decline(m[1]); await ctx.persist(); return send(200, { ok: true });
          } catch (err) { return send(err instanceof RangeError ? 404 : 409, { error: err.message }); }
        }
        const cm = /^\/api\/calendars\/(cal_[\w-]+)\/(sync|delete)$/.exec(url.pathname);
        if (cm && req.method === 'POST') {
          const [code, obj] = await calCall(() => cm[2] === 'sync' ? calendars.sync(ctx, cm[1]) : calendars.remove(ctx, cm[1]));
          return send(code, obj);
        }
        const pm = /^\/api\/people\/([\w-]+)(?:\/(delete|times|history|info))?$/.exec(url.pathname);
        if (pm) {
          const person = personOf(ctx, pm[1]);
          if (!person) return send(404, { error: '등록된 사람을 찾을 수 없어요.' });
          if (pm[2] === 'history' && req.method === 'GET') return send(200, ctx.schedule.personHistory(person.id));
          const birth = birthOf(ctx.profile);
          const paid = await paidOf(ctx);
          if (!pm[2] && req.method === 'GET') {
            const can = !!birth && person.pillar != null;
            return send(200, { ...personView(birth, person, paid), compat: paid && can ? compatView(birth, person) : null, compatLocked: !paid && can, timesLeft: paid ? null : (await limitsView(ctx)).timesLeft, needsProfile: !birth, tips: Object.fromEntries(KINDS.map(k => [k, bizTips(person, k)])) });
          }
          if (pm[2] === 'info' && req.method === 'POST') {
            let info; try { info = cleanPersonInfo(body); } catch (e) { return send(400, { error: e.message }); }
            if ('name' in body) { const n = typeof body.name === 'string' ? body.name.trim() : ''; if (!n || n.length > 20) return send(400, { error: '별칭을 20자 안으로 적어 주세요.' }); person.name = n; }
            for (const [k, v] of Object.entries(info)) { if (v == null) delete person[k]; else person[k] = v; }
            // 내가 직접 생일을 넣으면 상대가 알려 준 값보다 앞서요.
            const pb = personBirth(body);
            if (pb.error) return send(400, { error: pb.error });
            if (pb.pillar != null) { person.pillar = pb.pillar; delete person.sealed; delete person.natal; }
            await ctx.savePeople();
            return send(200, personView(birth, person, paid));
          }
          if (pm[2] === 'delete' && req.method === 'POST') {
            ctx.people = ctx.people.filter(p => p.id !== person.id);
            ctx.schedule.unlinkPerson(person.id);
            await ctx.savePeople(); await ctx.persist();
            return send(200, { ok: true });
          }
          if (pm[2] === 'times' && req.method === 'POST') {
            if (!birth) return send(400, { error: '내 생년월일을 먼저 넣어 주세요.' });
            if (person.pillar == null) return send(400, { error: '이 사람의 생일을 몰라 궁합으로 시간을 고를 수 없어요. 미팅 안내 링크로 생일을 물어볼 수 있어요.' });
            // 무료: 궁합 맞춘 시간 찾기 주 1번(찾아서 후보가 나왔을 때만 셈)
            const wk = `times:${ctx.uid}:${weekKey()}`;
            if (!paid && (await timesUsed(ctx.uid)) >= limitsOf(false).timesPerWeek) return send(403, { error: '무료 플랜은 궁합 맞춘 시간 찾기를 일주일에 1번 써요. 다음 주 월요일에 다시 열려요. 유료 플랜에서는 제한 없이 쓸 수 있어요.', upsell: true });
            const kind = KINDS.includes(body.kind) ? body.kind : 'first';
            const durationMinutes = Number.isInteger(body.durationMinutes) && body.durationMinutes >= 15 && body.durationMinutes <= 240 ? body.durationMinutes : 60;
            const t = today();
            const evs = ctx.schedule.listEvents(`${t}T00:00:00+09:00`, new Date(Date.parse(`${t}T00:00:00+09:00`) + 30 * 864e5).toISOString());
            const options = findTimes(birth, person, { kind, durationMinutes, from: t, events: evs });
            if (!paid && options.length) await store.incr(wk, 8 * 86400);
            if (!body.propose) return send(200, { options });
            if (!options.length) return send(200, { options, proposal: null, message: '10일 안에 빈 시간이 없어요.' });
            const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 100) : `${person.name} ${KIND_KO_SERVER[kind]}`;
            const proposal = ctx.schedule.propose({ title, durationMinutes, counterpart: person.name, personId: person.id, options: options.map(o => ({ start: o.start, reason: o.reason })) });
            await ctx.persist();
            return send(200, { options, proposal });
          }
          return send(405, { error: '지원하지 않는 방식입니다.' });
        }
        // 지운 일정 되돌리기(10분 안). 지울 때 저장해 둔 그대로만 되살립니다.
        if (url.pathname === '/api/events/restore' && req.method === 'POST') {
          const id = typeof body.id === 'string' ? body.id : '';
          const saved = /^[\w-]{1,80}$/.test(id) ? await store.take(`undo:${ctx.uid}:${id}`) : null;
          if (!saved) return send(404, { error: '되돌릴 수 있는 시간이 지났어요.' });
          const { removed, ...one } = saved; // 반복 일정을 '이후 모두' 지웠으면 한꺼번에 되살립니다.
          let event = null;
          for (const x of removed ?? [one]) { const r = ctx.schedule.restore(x); if (x.id === one.id) event = r; }
          await ctx.persist();
          return send(200, { event, count: (removed ?? [one]).length });
        }
        const ev = /^\/api\/events\/([\w-]+)\/(advice|meta|tarot|update|delete|memo|notes|detail|share)$/.exec(url.pathname);
        if (ev) {
          const event = ctx.schedule.get(ev[1]);
          if (!event) return send(404, { error: '일정을 찾을 수 없어요.' });
          if (ev[2] === 'detail' && req.method === 'GET') return send(200, { event });
          // 미팅 안내 링크(상대에게 보내는 한 장). 상대의 답은 나만 보고, 상대가 알려 준 생일은 나에게도 보이지 않아요.
          if (ev[2] === 'share' && req.method === 'GET') {
            const st = await share.status(event.share);
            if (!st) return send(200, { none: true });
            const { token, text, ...rest } = st;
            const link = token && !st.expired ? `${baseOf(res)}/s/${token}` : null;
            return send(200, { ...rest, url: link, text: link ? text(link) : null });
          }
          if (ev[2] === 'share' && req.method === 'POST') {
            if (body.close === true) { await share.close(event.share); ctx.schedule.setShare(event.id, null); await ctx.persist(); return send(200, { none: true }); }
            try {
              let personId = event.personId && personOf(ctx, event.personId) ? event.personId : null;
              // 생일을 물으려면 프로필이 있어야 해요. 만나는 사람이 없으면 받는 분 이름으로 하나 만들어 이 일정에 이어요.
              if (body.askBirthday === true && !personId) {
                const name = String(event.counterpart ?? body.to ?? '').replace(/\s*님$/, '').trim().slice(0, 20);
                if (!name) throw new ShareError(400, '받는 분 이름을 적어 주세요.');
                const full = peopleFull(ctx, await paidOf(ctx));
                if (full) throw new ShareError(full.status, `${full.error} 사람을 정리하거나 일정에 등록된 사람을 골라 주세요.`);
                const p = { id: `p_${randomBytes(6).toString('hex')}`, name, createdAt: new Date().toISOString() };
                ctx.people.push(p); await ctx.savePeople();
                ctx.schedule.linkPerson(event.id, p); personId = p.id;
              }
              const r = await share.create(ctx.uid, event, body, { personId, prev: event.share });
              ctx.schedule.setShare(event.id, r.share); await ctx.persist();
              const link = `${baseOf(res)}/s/${r.token}`;
              return send(200, { url: link, text: shareText(r.rec, link), expiresAt: r.share.expiresAt, personId });
            } catch (err) { if (err instanceof ShareError) return send(err.status, { error: err.message }); throw err; }
          }
          if (ev[2] === 'tarot' && req.method === 'GET') return send(200, meetingTarot(ctx.uid, event));
          if (ev[2] === 'advice' && req.method === 'GET') {
            // 지난 만남 기록: 같은 사람과 이 일정 전에 남긴 한 줄(나만 보는 기록, AI에는 안 보냄)
            const lp = event.personId ? ctx.schedule.personHistory(event.personId, { at: event.start, past: 10 }).past.find(x => x.after && x.id !== event.id && x.end <= event.start) : null;
            const lastMeet = lp ? { eventId: lp.id, title: lp.title, start: lp.start, after: lp.after } : null;
            return send(200, { ...lockAdvice(meetingAdvice(birthOf(ctx.profile), event, personOf(ctx, event.personId)), await paidOf(ctx)), weather: await safeWeather(() => weather.at(ctx.uid, event.start)), lastMeet });
          }
          if (ev[2] === 'meta' && req.method === 'POST') {
            try { const e = ctx.schedule.setMeta(ev[1], { kind: body.kind, dress: body.dress, personId: body.personId, pinned: body.pinned }, { kinds: KINDS, dresses: DRESSES, people: ctx.people.map(p => p.id) }); await ctx.persist(); return send(200, lockAdvice(meetingAdvice(birthOf(ctx.profile), e, personOf(ctx, e.personId)), await paidOf(ctx))); }
            catch (err) { return send(400, { error: '자리 성격이나 격식 값이 올바르지 않아요.' }); }
          }
          if (ev[2] === 'notes' && req.method === 'POST') {
            try {
              const pick = {}; for (const k of ['memo', 'todos', 'after', 'afterSkip', 'remind']) if (k in body) pick[k] = body[k];
              const had = !!ctx.schedule.get(ev[1])?.after;
              const e = ctx.schedule.setNotes(ev[1], { ...pick, scope: body.scope === 'following' ? 'following' : 'one' }); await ctx.persist();
              if (!had && e?.after) await count(() => metrics.bump('after_saved'));
              return send(200, { event: e });
            } catch (err) { return send(400, { error: err instanceof TypeError ? err.message : '저장하지 못했어요.' }); }
          }
          if (ev[2] === 'memo' && req.method === 'POST') {
            try { const e = ctx.schedule.setMemo(ev[1], body.memo); await ctx.persist(); return send(200, { event: e }); }
            catch (err) { return send(400, { error: err instanceof TypeError ? err.message : '메모를 남기지 못했어요.' }); }
          }
          // 직접 고치기·지우기: 사용자가 화면에서 누른 것만(모델은 proposeChange로 제안만)
          if ((ev[2] === 'update' || ev[2] === 'delete') && req.method === 'POST') {
            try {
              if (ev[2] === 'update') { const e = ctx.schedule.update(ev[1], { title: body.title, start: body.start, durationMinutes: body.durationMinutes, location: body.location, memo: body.memo, scope: body.scope === 'following' ? 'following' : 'one' }); await ctx.persist(); return send(200, { event: e }); }
              const e = ctx.schedule.remove(ev[1], body.scope === 'following' ? 'following' : 'one');
              await store.set(`undo:${ctx.uid}:${e.id}`, e, 600);
              await ctx.persist();
              return send(200, { event: e, undo: true, count: e.removed?.length ?? 1 });
            } catch (err) { return send(err.code === 'imported' ? 409 : 400, { error: err.message }); }
          }
          return send(405, { error: '지원하지 않는 방식입니다.' });
        }
        const route = routes[`${req.method} ${url.pathname}`];
        if (!route) return send(404, { error: '없는 주소입니다.' });
        const [code, obj] = await route(ctx, body, res, url, req);
        return send(code, obj);
      }
      // 첫 화면: 로그인 안 했으면 로그인으로(배포에서는 CDN이 주므로 화면 쪽에서도 401을 보고 이동).
      if (auth && (url.pathname === '/' || url.pathname === '/index.html') && !(await currentUser(req))) return redirect('/login');
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'GET만 됩니다.' });
      const rel = normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : PAGE_ALIAS[url.pathname] ?? url.pathname)).replace(/^([/\\])+/, '');
      if (rel.startsWith('..')) return send(404, { error: '없는 파일입니다.' });
      const file = join(PUBLIC, rel);
      const data = await readFile(file).catch(() => null);
      if (!data) return send(404, { error: '없는 파일입니다.' });
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'self'; script-src 'self'; connect-src 'self' blob:; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:" });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch (err) {
      console.error(err);
      send(500, { error: '서버 오류입니다.' });
    }
  }
  return {
    handle,
    openUser,
    users,
    /** 테스트·점검용: 한 사람의 화면 상태 */
    async stateFor(uid) { return stateOf(await openUser(uid), await users.get(uid)); }
  };
}
