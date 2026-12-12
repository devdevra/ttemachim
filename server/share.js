// 미팅 안내 링크: 상대에게 카카오톡 등으로 보내는 한 장(일정 안내, 질문 한 줄, 알려 줄 정보, 선택으로 생일 물어보기).
// 4단계 설계(때마침 4단계 설계: 생일 모르는 상대 조언, '제이크 결정 반영').
// - 링크 토큰은 서버에 해시로만 둡니다. 보낸 사람이 다시 복사할 수 있게 일정에는 암호화한 토큰을 둡니다.
// - 상대가 알려 준 생년월일은 저장하지 않습니다. 일주 번호(0~59)만 계산해 암호화하고, 보낸 사람에게도 보여 주지 않습니다.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { escapeHtml } from './auth.js';

export const SHARE_TTL_DAYS = 14;
const TOKEN = /^[A-Za-z0-9_-]{24}$/;
const clip = (v, n) => (typeof v === 'string' ? v.trim().replace(/[\u0000-\u001f]+/g, ' ').slice(0, n) : '');

export class ShareError extends Error { constructor(status, message) { super(message); this.status = status; } }

function sealer(secret, label) {
  const key = createHash('sha256').update(`ttemachim:${label}:${secret ?? 'local-only'}`).digest();
  return {
    seal(text) { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]); return [iv, c.getAuthTag(), enc].map(b => b.toString('base64url')).join('.'); },
    open(box) { const [iv, tag, enc] = String(box).split('.').map(s => Buffer.from(s, 'base64url')); const d = createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag); return Buffer.concat([d.update(enc), d.final()]).toString('utf8'); }
  };
}

/** 상대가 알려 준 일주 번호의 암호화. 사람 기록에는 이 상자만 저장합니다. */
export function pillarBox(secret) {
  const s = sealer(secret, 'person-pillar');
  const ok = n => Number.isInteger(n) && n >= 0 && n < 60;
  /** 상자 안: 예전 것은 일주 번호 하나, 지금은 {"v":2,"p":[년,월,일,시|null]} 네 기둥 번호. 생년월일 자체는 넣지 않아요. */
  const read = box => {
    try {
      const raw = s.open(box);
      if (/^\d+$/.test(raw)) { const n = Number(raw); return ok(n) ? { day: n, natal: null } : null; }
      const j = JSON.parse(raw);
      const [y, m, d, h] = Array.isArray(j?.p) ? j.p : [];
      if (![y, m, d].every(ok) || !(h == null || ok(h))) return null;
      return { day: d, natal: { year: y, month: m, day: d, hour: h ?? null } };
    } catch { return null; }
  };
  return {
    /** n: 일주 번호, 또는 { year, month, day, hour } 기둥 번호 */
    seal: n => s.seal(typeof n === 'number' ? String(n) : JSON.stringify({ v: 2, p: [n.year, n.month, n.day, n.hour ?? null] })),
    open: box => read(box)?.day ?? null,
    natal: box => read(box)?.natal ?? null
  };
}

const WD = ['일', '월', '화', '수', '목', '금', '토'];
/** 한국 시각 "12월 3일(목) 오후 2시" */
export function whenKo(iso) {
  const d = new Date(Date.parse(iso) + 9 * 3600e3);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${WD[d.getUTCDay()]}) ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${m ? ` ${m}분` : ''}`;
}

const monthDay = iso => { const d = new Date(Date.parse(iso) + 9 * 3600e3); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`; };

/**
 * 카카오톡 등에 붙일 문구. 보내는 사람 이름으로 짧게 쓰고, 링크는 맨 끝 한 줄에 둡니다.
 * 생일을 물을 때는 보이지 않고 암호화된다는 점을 꼭 알립니다.
 */
export function shareText(rec, url) {
  const what = rec.title ? `'${rec.title}'` : '미팅';
  const lines = [`${rec.to}, 안녕하세요. ${rec.from}입니다.`, `${whenKo(rec.start)} ${what} 안내드려요.`, ''];
  const what2 = rec.info && rec.location ? '장소와 전달 사항은' : rec.location ? '장소는' : rec.info ? '전달 사항은' : null;
  lines.push(what2 ? `${what2} 아래 링크에 정리해 두었어요.` : '일정은 아래 링크에서 확인하실 수 있어요.');
  lines.push(rec.question ? '미팅 전에 여쭤볼 것도 하나 남겨 두었어요. 답해 주시면서 일정도 캘린더에 저장해 두세요.' : '링크에서 일정을 바로 캘린더에 저장하실 수 있어요.');
  lines.push('', '▶ 미팅 안내 보기', url);
  return lines.join('\n');
}

/** 카카오톡 링크 미리보기(오픈 그래프). 생일 이야기는 넣지 않아요. */
export function shareMeta(rec, base) {
  const e = escapeHtml;
  const title = `${rec.to}, 미팅 안내예요`;
  const desc = `${whenKo(rec.start)} · ${rec.from}님이 보낸 안내예요`;
  return `<meta name="description" content="${e(desc)}"><meta property="og:type" content="website"><meta property="og:site_name" content="때마침"><meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(desc)}"><meta property="og:image" content="${e(base)}/icons/icon-512.png"><meta property="og:image:width" content="512"><meta property="og:image:height" content="512">`;
}

/**
 * @param {object} o
 * @param {object} o.store 키-값 저장소
 * @param {string} [o.secret]
 * @param {() => number} [o.now]
 */
export function createShare({ store, secret, now = () => Date.now() }) {
  const tok = sealer(secret, 'share-token');
  const hashOf = t => createHash('sha256').update(`share:${t}`).digest('base64url');
  const keyOf = h => `share:${h}`;

  return {
    pillars: pillarBox(secret),
    /**
     * 링크 만들기. 같은 일정에 앞서 만든 링크가 있으면 닫고 새로 만듭니다.
     * @returns {{ token, share: { h, box, expiresAt }, rec }}
     */
    async create(uid, event, input, { personId = null, prev = null } = {}) {
      const to = clip(input.to, 20), from = clip(input.from, 20);
      if (!to) throw new ShareError(400, '받는 분 이름을 적어 주세요.');
      if (!from) throw new ShareError(400, '보내는 사람 이름을 적어 주세요.');
      if (event.allDay) throw new ShareError(400, '하루 종일 일정은 안내 링크를 만들 수 없어요.');
      const askBirthday = input.askBirthday === true;
      if (askBirthday && !personId) throw new ShareError(400, '생일을 물으려면 만나는 사람을 먼저 골라 주세요.');
      if (prev?.h) await store.del(keyOf(prev.h));
      const token = randomBytes(18).toString('base64url');
      const h = hashOf(token);
      const expiresAt = new Date(now() + SHARE_TTL_DAYS * 864e5).toISOString();
      const rec = {
        uid, eventId: event.id, personId: askBirthday ? personId : null, to, from,
        title: input.showTitle === true ? clip(event.title, 60) : null,
        start: event.start, end: event.end ?? null, location: clip(event.location ?? '', 100) || null,
        info: clip(input.info, 300) || null, question: clip(input.question, 100) || null,
        askBirthday, answer: null, birthDone: false, declined: false,
        createdAt: new Date(now()).toISOString(), expiresAt
      };
      await store.set(keyOf(h), rec, SHARE_TTL_DAYS * 86400);
      return { token, share: { h, box: tok.seal(token), expiresAt }, rec };
    },
    /** 보낸 사람이 다시 볼 때: 토큰과 상대의 답(생일 자체는 없음) */
    async status(share) {
      if (!share?.h) return null;
      const rec = await store.get(keyOf(share.h));
      if (!rec) return { expired: true };
      let token = null; try { token = tok.open(share.box); } catch {}
      return { token, expiresAt: rec.expiresAt, savedAt: rec.savedAt ?? null, answer: rec.answer, birthDone: rec.birthDone, declined: rec.declined, askBirthday: rec.askBirthday, question: !!rec.question, to: rec.to, text: url => shareText(rec, url) };
    },
    async close(share) { if (share?.h) await store.del(keyOf(share.h)); },
    /** 공개 페이지용 */
    async load(token) {
      if (!TOKEN.test(token ?? '')) return null;
      const rec = await store.get(keyOf(hashOf(token)));
      if (!rec || Date.parse(rec.expiresAt) <= now()) return null;
      return rec;
    },
    async save(token, rec) {
      const left = Math.max(60, Math.floor((Date.parse(rec.expiresAt) - now()) / 1000));
      await store.set(keyOf(hashOf(token)), rec, left);
    }
  };
}

const hm = iso => { const d = new Date(Date.parse(iso) + 9 * 3600e3); const h = d.getUTCHours(), m = d.getUTCMinutes(); return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(m).padStart(2, '0')}`; };
const longDay = iso => { const d = new Date(Date.parse(iso) + 9 * 3600e3); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${WD[d.getUTCDay()]}요일`; };
const utc = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = v => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) { const out = []; let cur = '', size = 0; for (const ch of line) { const b = Buffer.byteLength(ch); if (size + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; size = 0; } cur += ch; size += b; } out.push(cur); return out.join('\r\n '); }
const endOf = rec => Date.parse(rec.end ?? rec.start) > Date.parse(rec.start) ? Date.parse(rec.end) : Date.parse(rec.start) + 3600e3;
const calTitle = rec => rec.title || `${rec.from}님과 미팅`;

/** 받은 사람이 자기 캘린더에 넣는 일정 한 개(.ics). 미팅 안내 링크도 함께 적어요. */
export function shareIcs(rec, url, now = Date.now()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ttemachim//ko', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:share-${rec.eventId}@ttemachim.vercel.app`, `DTSTAMP:${utc(now)}`, `DTSTART:${utc(Date.parse(rec.start))}`, `DTEND:${utc(endOf(rec))}`, `SUMMARY:${icsText(calTitle(rec))}`];
  if (rec.location) lines.push(`LOCATION:${icsText(rec.location)}`);
  lines.push(`DESCRIPTION:${icsText([rec.info, `미팅 안내: ${url}`].filter(Boolean).join('\n\n'))}`, 'END:VEVENT', 'END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** 구글 캘린더 '일정 추가' 화면 주소 */
export function gcalUrl(rec, url) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: calTitle(rec), dates: `${utc(Date.parse(rec.start))}/${utc(endOf(rec))}`, details: [rec.info, `미팅 안내: ${url}`].filter(Boolean).join('\n\n'), ctz: 'Asia/Seoul' });
  if (rec.location) q.set('location', rec.location);
  return `https://calendar.google.com/calendar/render?${q}`;
}

/**
 * 받은 사람이 여는 한 장(스크립트 없음, 폼만). 명함처럼 일정만 또렷이 보이고,
 * 아래에 '질문에 답하고 일정 저장'과 '사주로 미팅 조언 듣기'가 이어집니다.
 * @param {object} o
 * @param {string} o.base 바깥 주소(https://…)
 * @param {{day:string, self:string|null, pair:string[], withOwner:boolean, hourKnown:boolean}|null} [o.taste] 사주 미팅 조언 결과
 * @param {boolean} [o.saveNow] 답변 직후: 캘린더 파일을 바로 내려받게 해요
 */
export function sharePage(rec, token, { notice = '', bad = false, base = '', taste = null, saveNow = false } = {}) {
  const e = escapeHtml;
  const act = `/s/${token}`, ics = `${act}/ics`, link = `${base}${act}`;
  const rows = [
    rec.title ? ['미팅', rec.title] : null,
    rec.location ? ['장소', rec.location] : null,
    rec.info ? ['전달', rec.info] : null
  ].filter(Boolean).map(([k, v]) => `<div class="sc-row"><dt>${e(k)}</dt><dd>${e(v)}</dd></div>`).join('');
  const card = `<article class="sc-card" aria-label="미팅 안내">
<div class="sc-top"><span class="sc-k">MEETING</span><span class="sc-logo">때마침</span></div>
<img class="sc-env" src="/assets/objects/envelope.webp" alt="" width="112" height="112">
<p class="sc-to">${e(rec.to)}께</p>
<h1 class="sc-date">${e(longDay(rec.start))}</h1>
<p class="sc-time">${e(hm(rec.start))}${rec.end ? ` – ${e(hm(rec.end))}` : ''}</p>
${rows ? `<dl class="sc-rows">${rows}</dl>` : ''}
<div class="sc-foot"><span class="sc-fk">보낸 분</span><span class="sc-from">${e(rec.from)}</span><img class="sc-seal" src="/assets/objects/seal.webp" alt="" width="40" height="40"></div>
</article>`;
  const calBtns = `<div class="sc-cal"><a class="btn primary" href="${e(ics)}">캘린더에 저장</a><a class="btn" href="${e(`${act}/gcal`)}" rel="noopener noreferrer">구글 캘린더에 저장</a></div>
<p class="sc-note">아이폰·갤럭시·아웃룩은 '캘린더에 저장'을, 구글 캘린더는 아래 버튼을 눌러 주세요.</p>`;
  let save;
  if (rec.question && !rec.answer) {
    save = `<section class="sc-sec"><h2 class="sc-h">미팅 전에 여쭤봐요</h2>
<form method="post" action="${e(act)}" class="form"><input type="hidden" name="do" value="answer"><label for="a" class="sc-q">${e(rec.question)}</label><textarea id="a" name="answer" rows="3" maxlength="300" required placeholder="편하게 적어 주세요"></textarea><button class="btn primary" type="submit">답변 보내고 캘린더에 저장</button></form>
<a class="sc-skip" href="${e(ics)}">답변 없이 일정만 저장</a></section>`;
  } else {
    save = `<section class="sc-sec"><h2 class="sc-h">일정 저장</h2>${rec.answer ? `<p class="sc-answered"><span>보내 주신 답변</span>${e(rec.answer)}</p>` : ''}${calBtns}</section>`;
  }
  let mini = '';
  if (rec.askBirthday) {
    const head = `<div class="sc-mini-head"><img src="/assets/machimi.webp" alt="" width="52" height="52"><div><p class="sc-eyebrow">사주 미팅 조언</p><h2 class="sc-h">사주로 미팅 조언 듣기</h2></div></div>`;
    let body;
    if (taste) {
      const item = (k, v) => `<div class="sc-adv"><p class="sc-ak">${e(k)}</p>${Array.isArray(v) ? `<ul>${v.map(l => `<li>${e(l)}</li>`).join('')}</ul>` : `<p>${e(v)}</p>`}</div>`;
      body = `<div class="sc-taste">${item('이날의 결', taste.day)}${taste.self ? item('나의 미팅 강점', taste.self) : ''}${taste.pair.length ? item(`${rec.from}님과 대화할 때`, taste.pair) : ''}</div>
<p class="sc-note">${taste.hourKnown ? '태어난 시각까지 넣어' : '생년월일로'} 명리 규칙에 따라 본 참고예요. 입력한 정보는 암호화되어 ${e(rec.from)}님에게 보이지 않아요.</p>`;
    } else if (rec.birthDone) {
      body = '<p class="sc-note">참여해 주셔서 고마워요.</p>';
    } else {
      body = `<p class="sc-lead">생년월일과 태어난 시각을 넣으면 이날 미팅에서 나의 강점과 ${e(rec.from)}님과 대화를 풀어 갈 방법을 사주로 알려 드려요.</p>
<form method="post" action="${e(act)}" class="form"><input type="hidden" name="do" value="birth">
<div class="sc-birth"><div class="sc-f"><label for="b">생년월일 (양력)</label><input id="b" name="date" type="date" min="1900-02-05" required></div>
<div class="sc-f"><label for="t">태어난 시각 <span class="sc-opt">(선택)</span></label><input id="t" name="time" type="time"></div></div>
<p class="sc-hint">시각을 모르면 비워 두세요. 넣으면 더 자세히 봐요.</p>
<label class="check"><input type="checkbox" name="consent" value="yes" required> 아래 안내를 읽었어요.</label>
<button class="btn primary" type="submit">미팅 조언 보기</button></form>
<p class="sc-privacy">입력한 정보는 암호화되어 저장되고 ${e(rec.from)}님에게 제공되지 않아요. 다만 ${e(rec.from)}님이 유료 플랜을 쓰면 두 분의 사업 궁합 결과는 볼 수 있어요.</p>`;
    }
    mini = `<section class="sc-mini">${head}${body}</section>`;
  }
  const refresh = saveNow ? `<meta http-equiv="refresh" content="1;url=${e(ics)}">` : '';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(rec.to)}, 미팅 안내 · 때마침</title>${shareMeta(rec, base)}${refresh}<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap"><link rel="stylesheet" href="/pretendard.css"><link rel="stylesheet" href="/wanted-sans.css"><link rel="stylesheet" href="/style.css"></head>
<body class="sc-body"><main class="sc">${card}
${notice ? `<p class="status sc-status ${bad ? 'bad' : 'good'}" role="status">${e(notice)}</p>` : ''}
${save}${mini}
<p class="sc-legal">이 링크는 ${monthDay(rec.expiresAt)}까지 열려요 · <a href="/login">때마침으로 내 일정 관리하기</a></p></main></body></html>`;
}
