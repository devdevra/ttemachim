// 바깥 캘린더 가져오기(읽기 전용). iCal 비공개 주소를 연결하거나 .ics 파일을 올리면
// 어제부터 60일 뒤까지의 일정을 사용자 일정에 { source } 표시와 함께 넣습니다.
// 비공개 주소는 비밀번호처럼 다룹니다: 암호화해 저장하고, 화면·API·로그에는 도메인만 보입니다.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { parseIcs } from '../src/calendar/ics.js';

export const MAX_FEEDS = 20; // 내부 상한. 실제 한도는 플랜으로 정해 max로 넘겨요.
export const MAX_BYTES = 3 * 1024 * 1024;
export const STALE_MS = 60 * 60e3;       // 앱을 열 때 이보다 오래됐으면 다시 가져옴
export const MIN_GAP_MS = 10 * 60e3;     // '지금 가져오기'는 10분에 한 번
const TIMEOUT_MS = 8000, MAX_REDIRECTS = 3, PAST_DAYS = 1, FUTURE_DAYS = 60;

class CalendarError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

/** 내부망·특수 주소인지(서버가 대신 여는 주소라 SSRF를 막습니다) */
export function isPrivateIp(ip) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (isIP(ip) === 6) {
    const x = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mapped) return isPrivateIp(mapped[1]);
    return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || /^ff/.test(x) || x.startsWith('64:ff9b:') || x.startsWith('2001:db8');
  }
  return true;
}

/** 사용자가 붙여 넣은 주소를 https 주소로. webcal://은 https://로 바꿉니다. */
export function normalizeFeedUrl(raw) {
  let s = String(raw ?? '').trim();
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, 'https://');
  let u;
  try { u = new URL(s); } catch { throw new CalendarError('캘린더 주소 형식이 아니에요. https:// 로 시작하는 주소를 붙여 넣어 주세요.'); }
  if (u.protocol !== 'https:') throw new CalendarError('https:// 주소만 연결할 수 있어요.');
  if (u.username || u.password) throw new CalendarError('아이디·비밀번호가 들어간 주소는 연결할 수 없어요.');
  if (u.port && u.port !== '443') throw new CalendarError('기본 포트(443) 주소만 연결할 수 있어요.');
  if (s.length > 2048) throw new CalendarError('주소가 너무 길어요.');
  u.hash = '';
  // 구글 캘린더 공유 링크(?cid=…)나 화면 주소를 넣는 경우가 많아 바로 안내합니다.
  if (u.hostname === 'calendar.google.com' && !/^\/calendar\/ical\//.test(u.pathname)) {
    throw new CalendarError("이건 캘린더 공유 링크예요. 구글 캘린더 설정 > 캘린더 통합의 'iCal 형식의 비공개 주소'(…/calendar/ical/…/basic.ics)를 넣어 주세요.");
  }
  return u;
}

/** 주소를 안전하게 열어 글로 받습니다. 리다이렉트도 매번 다시 검사합니다. */
export async function fetchFeed(rawUrl, { fetch = globalThis.fetch, lookup = dnsLookup } = {}) {
  let u = normalizeFeedUrl(rawUrl);
  for (let hop = 0; ; hop++) {
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true }).catch(() => []);
    if (!addrs.length) throw new CalendarError('캘린더 주소의 서버를 찾지 못했어요.');
    if (addrs.some(a => isPrivateIp(a.address))) throw new CalendarError('이 주소는 연결할 수 없어요.');
    let res;
    try {
      res = await fetch(u.href, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'text/calendar, text/plain;q=0.5, */*;q=0.1', 'user-agent': 'ttemachim-calendar/1.0' } });
    } catch (e) { throw new CalendarError(e?.name === 'TimeoutError' ? '캘린더 서버가 답하지 않아요. 잠시 뒤에 다시 해 주세요.' : '캘린더 주소에 닿지 않아요.', 502); }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc || hop >= MAX_REDIRECTS) throw new CalendarError('캘린더 주소가 너무 여러 번 옮겨져요.', 502);
      u = normalizeFeedUrl(new URL(loc, u).href);
      continue;
    }
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      console.warn('[calendar] feed refused', res.status, host); // 주소 경로(비밀 부분)는 남기지 않음
      if (host === 'calendar.google.com' && /\/public\/basic\.ics$/.test(u.pathname)) {
        throw new CalendarError("이건 'iCal 형식의 공개 주소'라 캘린더를 공개하지 않았으면 열리지 않아요. 같은 화면 바로 아래 'iCal 형식의 비공개 주소'(…/private-…/basic.ics)를 넣어 주세요.", 502);
      }
      throw new CalendarError(`캘린더를 열 수 없어요(${res.status}). 주소가 바뀌었거나(재설정) 공유가 꺼졌는지 확인해 주세요.`, 502);
    }
    if (!res.ok) throw new CalendarError(`캘린더 서버가 오류를 냈어요(${res.status}).`, 502);
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_BYTES) throw new CalendarError('캘린더가 너무 커요(3MB까지).', 413);
    const reader = res.body.getReader(); const chunks = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel().catch(() => {}); throw new CalendarError('캘린더가 너무 커요(3MB까지).', 413); }
      chunks.push(value);
    }
    return { text: Buffer.concat(chunks.map(c => Buffer.from(c))).toString('utf8'), host: u.hostname };
  }
}

/** 출처 이름: 구글·애플·아웃룩은 알아보기 쉽게 */
export function sourceLabel(host) {
  const h = String(host ?? '').toLowerCase();
  if (h === 'calendar.google.com' || h.endsWith('.google.com')) return '구글 캘린더';
  if (h.endsWith('icloud.com')) return '애플 캘린더';
  if (h.endsWith('outlook.live.com') || h.endsWith('outlook.office365.com') || h.endsWith('office.com')) return '아웃룩';
  return h;
}

export function sealer(secret) {
  const key = createHash('sha256').update(`ttemachim:calendar:${secret ?? 'local-only'}`).digest();
  return {
    seal(text) { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]); return [iv, c.getAuthTag(), enc].map(b => b.toString('base64url')).join('.'); },
    open(box) { const [iv, tag, enc] = box.split('.').map(s => Buffer.from(s, 'base64url')); const d = createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag); return Buffer.concat([d.update(enc), d.final()]).toString('utf8'); }
  };
}

/**
 * @param {{ users, secret?, fetch?, lookup?, now?, today: () => 'YYYY-MM-DD' }} o
 */
export function createCalendars({ users, secret, fetch, lookup, now = () => Date.now(), today }) {
  const box = sealer(secret);
  const read = async uid => (await users.read(uid, 'calendars')) ?? { feeds: [] };
  const write = (uid, doc) => users.write(uid, 'calendars', doc);
  const windowNow = () => {
    const t0 = Date.parse(`${today()}T00:00:00+09:00`);
    return { from: new Date(t0 - PAST_DAYS * 864e5).toISOString(), to: new Date(t0 + FUTURE_DAYS * 864e5).toISOString() };
  };
  const view = f => ({ id: f.id, kind: f.kind, name: f.name, source: f.source, host: f.host ?? null, lastSync: f.lastSync ?? null, count: f.count ?? 0, truncated: !!f.truncated, error: f.error ?? null });
  const newId = () => `cal_${randomBytes(6).toString('base64url')}`;

  /** 글을 읽어 일정에 반영. 실패하면 이전 일정은 그대로 두고 오류만 적습니다. */
  async function apply(ctx, feed, text) {
    const r = parseIcs(text, windowNow());
    const name = feed.name ?? r.name ?? feed.source;
    ctx.schedule.replaceImported(feed.id, feed.source, r.events);
    Object.assign(feed, { name, lastSync: new Date(now()).toISOString(), count: r.events.length, truncated: r.truncated, error: null });
  }
  async function pull(ctx, feed) {
    feed.lastTry = new Date(now()).toISOString();
    try {
      const { text } = await fetchFeed(box.open(feed.url), { fetch, lookup });
      await apply(ctx, feed, text);
    } catch (e) {
      feed.error = e instanceof CalendarError || /iCalendar|캘린더 파일/.test(e.message) ? e.message : '캘린더를 가져오지 못했어요.';
    }
  }

  /** 플랜 한도. 무료는 1개, 유료는 내부 상한까지(화면엔 개수를 쓰지 않아요). */
  function full(doc, max) {
    if (doc.feeds.length < Math.min(max, MAX_FEEDS)) return;
    if (max < MAX_FEEDS) throw new CalendarError(`무료 플랜은 캘린더를 ${max}개까지 연결해요. 유료 플랜에서는 제한 없이 연결할 수 있어요.`, 403);
    throw new CalendarError(`캘린더는 ${MAX_FEEDS}개까지 연결할 수 있어요.`);
  }

  return {
    CalendarError,
    async list(uid) { return (await read(uid)).feeds.map(view); },

    async addUrl(ctx, { url, consent, max = MAX_FEEDS }) {
      if (consent !== true) throw new CalendarError('안내를 확인하고 동의해 주세요.');
      const doc = await read(ctx.uid);
      full(doc, max);
      const u = normalizeFeedUrl(url);
      if (doc.feeds.some(f => f.kind === 'url' && box.open(f.url) === u.href)) throw new CalendarError('이미 연결한 캘린더예요.');
      const { text, host } = await fetchFeed(u.href, { fetch, lookup });
      const feed = { id: newId(), kind: 'url', host, source: sourceLabel(host), url: box.seal(u.href), name: null, lastTry: new Date(now()).toISOString() };
      try { await apply(ctx, feed, text); } catch (e) { throw new CalendarError(e.message); } // 캘린더가 아닌 주소면 안내 문구 그대로
      doc.feeds.push(feed);
      await ctx.persist(); await write(ctx.uid, doc);
      return view(feed);
    },

    async addFile(ctx, { text, name, consent, max = MAX_FEEDS }) {
      if (consent !== true) throw new CalendarError('안내를 확인하고 동의해 주세요.');
      if (typeof text !== 'string' || !text) throw new CalendarError('.ics 파일을 골라 주세요.');
      if (Buffer.byteLength(text) > MAX_BYTES) throw new CalendarError('파일이 너무 커요(3MB까지).', 413);
      const doc = await read(ctx.uid);
      full(doc, max);
      const label = String(name ?? '').replace(/\.ics$/i, '').trim().slice(0, 40) || '올린 파일';
      const feed = { id: newId(), kind: 'file', source: label, name: null };
      try { await apply(ctx, feed, text); } catch (e) { throw new CalendarError(e.message); }
      doc.feeds.push(feed);
      await ctx.persist(); await write(ctx.uid, doc);
      return view(feed);
    },

    /** 한 캘린더를 지금 다시 가져오기(10분에 한 번) */
    async sync(ctx, id) {
      const doc = await read(ctx.uid);
      const feed = doc.feeds.find(f => f.id === id);
      if (!feed) throw new CalendarError('연결한 캘린더를 찾을 수 없어요.', 404);
      if (feed.kind !== 'url') throw new CalendarError('올린 파일은 다시 올려서 바꿔 주세요.');
      if (feed.lastTry && now() - Date.parse(feed.lastTry) < MIN_GAP_MS) throw new CalendarError('방금 가져왔어요. 10분 뒤에 다시 해 주세요.', 429);
      await pull(ctx, feed);
      await ctx.persist(); await write(ctx.uid, doc);
      return view(feed);
    },

    /** 앱을 열 때: 1시간 넘은 주소만 다시 가져옵니다. 바뀐 게 있으면 true */
    async syncStale(ctx) {
      const doc = await read(ctx.uid);
      const due = doc.feeds.filter(f => f.kind === 'url' && (!f.lastTry || now() - Date.parse(f.lastTry) >= STALE_MS));
      if (!due.length) return { synced: 0, feeds: doc.feeds.map(view) };
      await Promise.all(due.map(f => pull(ctx, f)));
      await ctx.persist(); await write(ctx.uid, doc);
      return { synced: due.length, feeds: doc.feeds.map(view) };
    },

    async remove(ctx, id) {
      const doc = await read(ctx.uid);
      const feed = doc.feeds.find(f => f.id === id);
      if (!feed) throw new CalendarError('연결한 캘린더를 찾을 수 없어요.', 404);
      const removed = ctx.schedule.removeImported(id);
      doc.feeds = doc.feeds.filter(f => f.id !== id);
      await ctx.persist(); await write(ctx.uid, doc);
      return { removed };
    }
  };
}
