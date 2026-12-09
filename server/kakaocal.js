// 카카오 톡캘린더에 바로 넣기: 사용자가 동의하면 때마침 앱이나 MCP로 확정한 일정을
// 톡캘린더의 '때마침' 서브 캘린더에 넣습니다(제목·시간만). 가져온 일정은 넣지 않습니다.
//
// 근거(2026-12-01 확인):
//   developers.kakao.com/docs/latest/ko/talkcalendar/rest-api
//     - 일정 만들기 POST /v2/api/calendar/create/event (calendar_id, event=JSON 문자열) → event_id
//     - 고치기 POST /v2/api/calendar/update/event/host, 지우기 DELETE /v2/api/calendar/delete/event?event_id=
//     - 서브 캘린더 만들기 POST /v2/api/calendar/create/calendar (name ≤ 50자) → calendar_id, 지우기 DELETE /v2/api/calendar/delete/calendar
//     - 제목 50자, 시간은 UTC RFC3339·5분 단위, 하루 종일은 YYYY-MM-DDT00:00:00Z
//   developers.kakao.com/docs/latest/ko/talkcalendar/common: 동의 항목 talk_calendar, 서비스당 서브 캘린더 3개, 사용 권한 승인 전에는 앱 팀원만
//   developers.kakao.com/docs/latest/ko/kakaologin/rest-api: scope로 추가 동의, refresh_token으로 갱신(남은 기간 1개월 미만일 때만 새 리프레시 토큰)
//
// 저장: user:<id>:kakaocal { token: 암호화한 {access, refresh, exp, rexp}, calendarId, map: {일정 id: {kid, fp}}, connectedAt, lastSyncAt, lastError }
//       kcal:<state> 연결 시작 표시(10분)
import { createHash, randomBytes } from 'node:crypto';
import { sealer } from './calendars.js';

const AUTHORIZE = 'https://kauth.kakao.com/oauth/authorize';
const TOKEN = 'https://kauth.kakao.com/oauth/token';
const API = 'https://kapi.kakao.com';
export const CAL_NAME = '때마침';
export const WINDOW_DAYS = 60;
const STATE_TTL = 600;
const FIVE = 5 * 60e3;

export class KakaoCalError extends Error {
  constructor(message, status = 400, code) { super(message); this.status = status; this.code = code; }
}

const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const kstDate = s => new Date(Date.parse(s) + 9 * 3600e3).toISOString().slice(0, 10);
const nextDay = d => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);

/** 때마침 일정 → 톡캘린더 event. 시작은 5분 단위로 내리고 끝은 올립니다. */
export function toKakaoEvent(e) {
  const chars = Array.from(String(e.title ?? '').trim() || '일정');
  const title = chars.length > 50 ? chars.slice(0, 49).join('') + '…' : chars.join('');
  if (e.allDay) {
    const s = kstDate(e.start), endD = e.end ? kstDate(e.end) : s;
    return { title, time: { start_at: `${s}T00:00:00Z`, end_at: `${endD > s ? endD : nextDay(s)}T00:00:00Z`, time_zone: 'Asia/Seoul', all_day: true, lunar: false } };
  }
  const s = Math.floor(Date.parse(e.start) / FIVE) * FIVE;
  let t = Math.ceil(Date.parse(e.end ?? e.start) / FIVE) * FIVE;
  if (t <= s) t = s + FIVE;
  return { title, time: { start_at: iso(s), end_at: iso(t), time_zone: 'Asia/Seoul', all_day: false, lunar: false } };
}
const fingerprint = ev => createHash('sha256').update(JSON.stringify(ev)).digest('base64url').slice(0, 16);

/**
 * @param {object} o
 * @param {object} o.store
 * @param {object} o.users
 * @param {string} [o.secret]
 * @param {{clientId:string, clientSecret?:string}|undefined} o.config 카카오 로그인과 같은 REST API 키
 * @param {string} o.base 공개 주소(돌아올 주소 <base>/auth/kakao/callback 은 카카오 로그인과 같음)
 * @param {typeof fetch} [o.fetch]
 * @param {()=>number} [o.now]
 */
export function createKakaoCal({ store, users, secret, config, base, fetch: f = globalThis.fetch, now = () => Date.now() }) {
  const box = sealer(`kakaocal:${secret ?? 'local-only'}`);
  const available = !!config?.clientId && !!base;
  const read = uid => users.read(uid, 'kakaocal');
  const write = (uid, doc) => users.write(uid, 'kakaocal', doc);
  const redirect = () => `${base}/auth/kakao/callback`;

  async function form(url, params) {
    const r = await f(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: new URLSearchParams(params).toString() });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  }
  const tokenDoc = (t, prev) => ({
    access: t.access_token, exp: now() + (Number(t.expires_in) || 3600) * 1000,
    refresh: t.refresh_token ?? prev?.refresh, rexp: t.refresh_token ? now() + (Number(t.refresh_token_expires_in) || 0) * 1000 : prev?.rexp
  });
  const secretParams = () => (config.clientSecret ? { client_secret: config.clientSecret } : {});

  /** 액세스 토큰. 5분 안에 끝나면 미리 갱신 */
  async function accessOf(doc, force = false) {
    const tok = JSON.parse(box.open(doc.token));
    if (!force && tok.exp - now() > FIVE) return tok.access;
    const r = await form(TOKEN, { grant_type: 'refresh_token', client_id: config.clientId, refresh_token: tok.refresh, ...secretParams() });
    if (!r.ok || !r.data.access_token) throw new KakaoCalError('카카오 연결이 만료됐어요. 다시 연결해 주세요.', 401, 'reconnect');
    doc.token = box.seal(JSON.stringify(tokenDoc(r.data, tok)));
    doc.dirty = true;
    return r.data.access_token;
  }

  /** 톡캘린더 API 호출. 401이면 한 번 갱신 후 다시 */
  async function call(doc, method, path, params) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const access = await accessOf(doc, attempt > 0);
      const url = new URL(API + path);
      const init = { method, headers: { authorization: `Bearer ${access}` } };
      if (method === 'DELETE' || method === 'GET') for (const [k, v] of Object.entries(params ?? {})) url.searchParams.set(k, v);
      else { init.headers['content-type'] = 'application/x-www-form-urlencoded;charset=utf-8'; init.body = new URLSearchParams(params).toString(); }
      const r = await f(url, init);
      const data = await r.json().catch(() => ({}));
      if (r.status === 401 && attempt === 0) continue;
      if (r.status === 403) throw new KakaoCalError('톡캘린더 권한이 없어요. 동의를 다시 받아야 하거나, 아직 카카오의 사용 권한 승인 전이라 팀원만 쓸 수 있어요.', 403, 'forbidden');
      if (!r.ok) throw Object.assign(new KakaoCalError(`톡캘린더가 요청을 받지 않았어요(${r.status}${data.code != null ? `, ${data.code}` : ''}).`, 502, 'api'), { apiStatus: r.status });
      return data;
    }
    throw new KakaoCalError('카카오 연결이 만료됐어요. 다시 연결해 주세요.', 401, 'reconnect');
  }

  /** '때마침' 서브 캘린더를 찾거나 만듭니다 */
  async function ensureCalendar(doc) {
    const list = await call(doc, 'GET', '/v2/api/calendar/calendars', { filter: 'USER' });
    const found = (list.calendars ?? []).find(c => c.name === CAL_NAME && c.id !== 'primary');
    if (found) return found.id;
    const made = await call(doc, 'POST', '/v2/api/calendar/create/calendar', { name: CAL_NAME });
    if (!made.calendar_id) throw new KakaoCalError('톡캘린더에 때마침 캘린더를 만들지 못했어요.', 502, 'api');
    return made.calendar_id;
  }

  /** 넣을 일정: 앱이나 MCP로 만든 것(source 없음), 끝나지 않았고 60일 안 */
  function wanted(events) {
    const t = now(), to = t + WINDOW_DAYS * 864e5;
    return events.filter(e => !e.source && Date.parse(e.end ?? e.start) > t && Date.parse(e.start) < to);
  }

  /**
   * 때마침 일정과 톡캘린더를 맞춥니다. 같은 일을 여러 번 해도 결과가 같아서, 중간에 멈춰도 다음 번에 따라잡습니다.
   * @param {object[]} events 사용자의 모든 일정
   * @param {number} [budgetMs] 이 시간이 지나면 남은 건 다음 번에
   */
  async function sync(uid, events, budgetMs = 3000) {
    const doc = await read(uid);
    if (!doc) return null;
    const until = now() + budgetMs;
    const want = wanted(events);
    const allIds = new Set(events.map(e => e.id));
    const map = doc.map ?? {};
    let done = 0, error = null, cleaned = 0;
    try {
      for (const e of want) {
        if (now() > until) break;
        const ev = toKakaoEvent(e), fp = fingerprint(ev), m = map[e.id];
        if (m?.fp === fp) continue;
        if (m) {
          try { await call(doc, 'POST', '/v2/api/calendar/update/event/host', { event_id: m.kid, event: JSON.stringify(ev) }); map[e.id] = { kid: m.kid, fp }; done++; continue; }
          catch (err) { if (err.apiStatus !== 400 && err.apiStatus !== 404) throw err; } // 카카오에서 지운 일정이면 새로 만듦
        }
        const r = await call(doc, 'POST', '/v2/api/calendar/create/event', { calendar_id: doc.calendarId, event: JSON.stringify(ev) });
        if (!r.event_id) throw new KakaoCalError('톡캘린더가 일정 번호를 주지 않았어요.', 502, 'api');
        map[e.id] = { kid: r.event_id, fp }; done++;
      }
      // 때마침에서 사라진 일정은 톡캘린더에서도 지우고, 끝난 일정은 기록만 정리
      const wantIds = new Set(want.map(e => e.id));
      for (const [id, m] of Object.entries(map)) {
        if (wantIds.has(id)) continue;
        if (allIds.has(id)) { delete map[id]; cleaned++; continue; }
        if (now() > until) break;
        try { await call(doc, 'DELETE', '/v2/api/calendar/delete/event', { event_id: m.kid }); }
        catch (err) { if (err.apiStatus !== 400 && err.apiStatus !== 404) throw err; }
        delete map[id]; done++;
      }
    } catch (err) {
      if (!(err instanceof KakaoCalError)) console.warn('[kakaocal] sync failed', err?.message);
      error = err instanceof KakaoCalError ? err.message : '톡캘린더와 연결하지 못했어요. 잠시 뒤에 다시 시도할게요.';
    }
    // 바뀐 게 없으면 저장도 하지 않음(일정 저장마다 불리므로)
    if (done || cleaned || doc.dirty || error !== (doc.lastError ?? null) || !doc.lastSyncAt || now() - Date.parse(doc.lastSyncAt) > 3600e3) {
      delete doc.dirty;
      await write(uid, { ...doc, map, lastSyncAt: new Date(now()).toISOString(), lastError: error });
    }
    return { done, error };
  }

  const view = doc => doc
    ? { available, connected: true, connectedAt: doc.connectedAt, lastSyncAt: doc.lastSyncAt ?? null, lastError: doc.lastError ?? null, count: Object.keys(doc.map ?? {}).length }
    : { available, connected: false };

  return {
    available,
    async status(uid) { return view(await read(uid)); },
    /** 연결 시작: 카카오 동의 화면 주소 */
    async start(uid, consent, { app = false } = {}) {
      if (!available) throw new KakaoCalError('카카오 연결이 아직 준비되지 않았어요.', 503);
      if (consent !== true) throw new KakaoCalError('안내를 확인하고 체크해 주세요.');
      const state = randomBytes(24).toString('base64url');
      await store.set(`kcal:${state}`, app ? { uid, app: true } : { uid }, STATE_TTL);
      const u = new URL(AUTHORIZE);
      for (const [k, v] of Object.entries({ client_id: config.clientId, redirect_uri: redirect(), response_type: 'code', scope: 'talk_calendar', state })) u.searchParams.set(k, v);
      return { location: u.toString() };
    },
    /** 이 state가 캘린더 연결용인지(카카오 로그인 콜백 주소를 같이 씀) */
    async claim(state) { return state ? store.take(`kcal:${state}`) : null; },
    /**
     * 동의 후 돌아왔을 때. sessionUid는 지금 로그인한 사람(시작한 사람과 같아야 함).
     * 앱에서 시작한 연결은 바깥 브라우저에 로그인이 없으므로, 앱 토큰으로 시작할 때 묶어 둔 사람(한 번용 state)을 씁니다.
     */
    async finish(saved, sessionUid, url, events) {
      if (!saved || !sessionUid || saved.uid !== sessionUid) throw new KakaoCalError('연결 요청이 만료됐거나 다른 계정에서 시작됐어요. 다시 시도해 주세요.');
      if (url.searchParams.get('error')) throw new KakaoCalError('카카오 연결을 취소했어요.');
      const code = url.searchParams.get('code');
      if (!code) throw new KakaoCalError('카카오가 코드를 주지 않았어요. 다시 시도해 주세요.');
      const r = await form(TOKEN, { grant_type: 'authorization_code', client_id: config.clientId, redirect_uri: redirect(), code, ...secretParams() });
      if (!r.ok || !r.data.access_token) throw new KakaoCalError('카카오 연결을 마치지 못했어요. 다시 시도해 주세요.', 502);
      const granted = String(r.data.scope ?? '').split(/[ ,]+/);
      if (r.data.scope && !granted.includes('talk_calendar')) throw new KakaoCalError('톡캘린더 권한에 동의해야 연결할 수 있어요.');
      const doc = { token: box.seal(JSON.stringify(tokenDoc(r.data))), connectedAt: new Date(now()).toISOString(), map: {} };
      doc.calendarId = await ensureCalendar(doc);
      delete doc.dirty;
      await write(sessionUid, doc);
      return sync(sessionUid, events, 8000);
    },
    sync,
    /** 연결 끊기. removeEvents면 '때마침' 캘린더째 지움(그 안의 일정도 함께) */
    async disconnect(uid, removeEvents = false) {
      const doc = await read(uid);
      if (!doc) return view(null);
      let warning = null;
      if (removeEvents && doc.calendarId) {
        try { await call(doc, 'DELETE', '/v2/api/calendar/delete/calendar', { calendar_id: doc.calendarId }); }
        catch { warning = '톡캘린더의 때마침 캘린더는 지우지 못했어요. 카카오톡 캘린더에서 직접 지워 주세요.'; }
      }
      await store.del(users.key(uid, 'kakaocal'));
      return { ...view(null), warning };
    },
    async forget(uid) { await store.del(users.key(uid, 'kakaocal')); }
  };
}
