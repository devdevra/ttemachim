// 내 캘린더로 내보내기: 사람마다 비밀 구독 주소(/cal/<토큰>.ics)를 만들어
// 구글·애플·아웃룩 캘린더가 때마침 앱이나 MCP로 직접 만든 일정을 읽어 가게 합니다(읽기 전용, RFC 5545).
//
// 저장:
//   user:<id>:export   { token: 암호화한 토큰, hash, createdAt }
//   export:<해시>       → 사용자 아이디(캘린더 앱은 로그인 없이 오므로 주소의 토큰으로 찾음)
//   export:rl:<해시>:<시> 시간당 요청 수
// 구글은 구독 캘린더를 대략 하루에 한 번 미만으로 다시 읽는다고 알려져 있어(공식 수치 없음) 실시간이 아닙니다.
import { createHash, randomBytes } from 'node:crypto';
import { sealer } from './calendars.js';

export const WINDOW_DAYS = 60;  // 일정을 넣는 범위(어제부터)
export const HOURLY_LIMIT = 120;
const DOMAIN = 'ttemachim.vercel.app';
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export class ExportError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const hashOf = token => createHash('sha256').update(`ttemachim:export:${token}`).digest('hex').slice(0, 40);

/** 글자 이스케이프(RFC 5545 3.3.11) */
export const icsText = s => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** 한 줄을 75바이트마다 접기(RFC 5545 3.1). 한글이 바이트 중간에서 잘리지 않게 글자 단위로 */
export function fold(line) {
  const out = []; let cur = '', size = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    const max = out.length ? 74 : 75; // 이어지는 줄은 앞의 공백 1바이트
    if (size + b > max) { out.push(cur); cur = ''; size = 0; }
    cur += ch; size += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/** 받침이 있으면 '이', 없으면 '가'를 붙여요. */
const iga = w => { const c = w.charCodeAt(w.length - 1) - 0xAC00; return w + (c >= 0 && c < 11172 && c % 28 ? '이' : '가'); };
const utcStamp = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const ymd = date => date.replace(/-/g, '');
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const kstDate = iso => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);

/**
 * 구독 캘린더 본문. 때마침 앱이나 MCP로 직접 만든 일정만 담습니다(제목·시간만).
 * 다른 캘린더에서 가져온 일정은 원래 캘린더에 이미 있으니 넣지 않고, 조언·오늘의 색도 넣지 않습니다.
 * @param {object} o
 * @param {object[]} o.events 때마침의 일정(가져온 일정 포함)
 * @param {string} o.today YYYY-MM-DD(한국)
 * @param {number} o.now
 */
export function buildFeed({ events, today, now }) {
  const stamp = utcStamp(now);
  const from = Date.parse(`${addDays(today, -1)}T00:00:00+09:00`), to = Date.parse(`${addDays(today, WINDOW_DAYS)}T00:00:00+09:00`);
  const mine = events.filter(e => !e.source && Date.parse(e.end ?? e.start) > from && Date.parse(e.start) < to).sort((a, b) => a.start.localeCompare(b.start));
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ttemachim//ko', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'NAME:때마침', 'X-WR-CALNAME:때마침', 'X-WR-TIMEZONE:Asia/Seoul',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'
  ];
  for (const e of mine) {
    lines.push('BEGIN:VEVENT', `UID:${icsText(e.id)}@${DOMAIN}`, `DTSTAMP:${stamp}`);
    if (e.allDay) lines.push(`DTSTART;VALUE=DATE:${ymd(kstDate(e.start))}`, `DTEND;VALUE=DATE:${ymd(kstDate(e.end ?? e.start) === kstDate(e.start) ? addDays(kstDate(e.start), 1) : kstDate(e.end))}`);
    else lines.push(`DTSTART:${utcStamp(Date.parse(e.start))}`, `DTEND:${utcStamp(Date.parse(e.end ?? e.start))}`);
    lines.push(`SUMMARY:${icsText(e.title)}`);
    // 미팅 안내를 받은 사람의 반응(내 캘린더에서도 보이게): 저장 여부와 답변
    const g = e.guest;
    if (g && (g.savedAt || g.answer)) lines.push(`DESCRIPTION:${icsText([g.savedAt && `${iga(g.to ?? '상대')} 자기 캘린더에 저장했어요.`, g.answer && `답변: ${g.answer}`].filter(Boolean).join('\n'))}`);
    if (e.busy === false) lines.push('TRANSP:TRANSPARENT');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/**
 * @param {object} o
 * @param {object} o.store
 * @param {object} o.users
 * @param {string} [o.secret]
 * @param {(uid:string)=>Promise<{events:object[]}>} o.load
 * @param {()=>string} o.today
 * @param {()=>number} [o.now]
 */
export function createExport({ store, users, secret, load, today, now = () => Date.now() }) {
  const box = sealer(`export:${secret ?? 'local-only'}`);
  const read = uid => users.read(uid, 'export');

  async function issue(uid) {
    const token = randomBytes(32).toString('base64url');
    const hash = hashOf(token);
    await store.set(`export:${hash}`, uid);
    const doc = { token: box.seal(token), hash, createdAt: new Date(now()).toISOString() };
    await users.write(uid, 'export', doc);
    return { token, doc };
  }
  const view = (base, token, doc) => (doc ? { url: `${base}/cal/${token}.ics`, createdAt: doc.createdAt } : { url: null });

  return {
    async status(uid, base) { const d = await read(uid); return view(base, d ? box.open(d.token) : null, d); },
    async create(uid, base, consent) {
      if (consent !== true) throw new ExportError('안내를 확인하고 체크해 주세요.');
      const d = await read(uid);
      if (d) return view(base, box.open(d.token), d);
      const { token, doc } = await issue(uid);
      return view(base, token, doc);
    },
    /** 새 주소로 바꾸고 예전 주소는 바로 막음 */
    async reset(uid, base) {
      const d = await read(uid);
      if (!d) throw new ExportError('아직 만든 주소가 없어요.', 404);
      await store.del(`export:${d.hash}`);
      const { token, doc } = await issue(uid);
      return view(base, token, doc);
    },
    async remove(uid) {
      const d = await read(uid);
      if (d) await store.del(`export:${d.hash}`);
      await store.del(users.key(uid, 'export'));
      return { url: null };
    },
    /** 캘린더 앱이 가져가는 본문. 없는 주소면 null */
    async feed(token) {
      if (!TOKEN_RE.test(token ?? '')) return null;
      const hash = hashOf(token);
      const uid = await store.get(`export:${hash}`);
      if (!uid || !(await users.get(uid))) return null;
      const d = await read(uid);
      if (d?.hash !== hash) return null;
      const hour = Math.floor(now() / 3600e3);
      if ((await store.incr(`export:rl:${hash}:${hour}`, 3600)) > HOURLY_LIMIT) throw new ExportError('요청이 너무 많아요.', 429);
      const who = await load(uid);
      return buildFeed({ events: who.events, today: today(), now: now() });
    }
  };
}
