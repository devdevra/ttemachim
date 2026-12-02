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
  return {
    seal: n => s.seal(String(n)),
    open(box) { try { const n = Number(s.open(box)); return Number.isInteger(n) && n >= 0 && n < 60 ? n : null; } catch { return null; } }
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
  const what = rec.title ? `'${rec.title}' 미팅` : '미팅';
  const lines = [`${rec.to}, 안녕하세요. ${rec.from}입니다.`, `${whenKo(rec.start)} ${what} 안내드려요.`, ''];
  const what2 = rec.info && rec.location ? '장소와 전달 사항은' : rec.location ? '장소는' : rec.info ? '전달 사항은' : null;
  lines.push(what2 ? `${what2} 아래 링크에 정리해 두었어요.` : '일정은 아래 링크에서 확인하실 수 있어요.');
  lines.push(rec.question ? '미팅 전에 여쭤볼 것도 하나 남겨 두었어요.' : '궁금한 점이 있으면 링크에서 편하게 남겨 주세요.');
  if (rec.askBirthday) lines.push('', '괜찮으시면 생일도 알려 주세요. 생년월일은 저에게 보이지 않고, 암호화되어 미팅 준비에만 쓰여요.');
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
      return { token, expiresAt: rec.expiresAt, answer: rec.answer, birthDone: rec.birthDone, declined: rec.declined, askBirthday: rec.askBirthday, to: rec.to, text: url => shareText(rec, url) };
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

/** 상대가 여는 한 장(스크립트 없음, 폼만). */
export function sharePage(rec, token, { notice = '', bad = false } = {}) {
  const e = escapeHtml;
  const act = `/s/${token}`;
  const rows = [
    ['언제', `${whenKo(rec.start)}${rec.end ? `부터 ${Math.max(5, Math.round((Date.parse(rec.end) - Date.parse(rec.start)) / 60000))}분` : ''}`],
    rec.title ? ['무엇', rec.title] : null,
    rec.location ? ['어디', rec.location] : null,
    rec.info ? ['알려 드려요', rec.info] : null
  ].filter(Boolean);
  const q = rec.question ? e(rec.question) : '미팅 전에 궁금한 점이나 나누고 싶은 이야기가 있으면 남겨 주세요.';
  const answer = rec.answer
    ? `<p class="muted small">남겨 주신 답: ${e(rec.answer)}</p>`
    : `<form method="post" action="${act}" class="form"><input type="hidden" name="do" value="answer"><label for="a">${q}</label><textarea id="a" name="answer" rows="3" maxlength="300" required></textarea><button class="btn primary" type="submit">보내기</button></form>`;
  let birth = '';
  if (rec.askBirthday && !rec.birthDone && !rec.declined) {
    birth = `<section class="share-birth"><h2>생일 알려 주기 (선택)</h2>
<p class="small">${e(rec.from)}님이 미팅 준비에 참고하려고 생일을 물어요. 생년월일은 <b>${e(rec.from)}님에게 보이지 않아요.</b> 저장하지 않고, 궁합 참고용 계산값만 암호화해 보관해요.</p>
<form method="post" action="${act}" class="form"><input type="hidden" name="do" value="birth"><label for="b">생년월일(양력)</label><input id="b" name="date" type="date" min="1900-02-05" required>
<label class="check"><input type="checkbox" name="consent" value="yes" required> 위 내용을 읽었고, 미팅 준비 참고용으로 알려 주는 데 동의해요.</label>
<button class="btn primary" type="submit">알려 주기</button></form>
<form method="post" action="${act}"><input type="hidden" name="do" value="decline"><button class="link-btn" type="submit">알려 주지 않을래요</button></form></section>`;
  } else if (rec.askBirthday && rec.birthDone) birth = '<p class="small">생일을 알려 주셔서 고마워요. 보낸 분에게는 생일이 보이지 않아요.</p>';
  const table = rows.map(([k, v]) => `<dt>${e(k)}</dt><dd>${e(v)}</dd>`).join('');
  return `<h1>${e(rec.to)}, 미팅 안내예요</h1><p class="muted small">${e(rec.from)}님이 보냈어요.</p>
${notice ? `<p class="status ${bad ? 'bad' : 'good'}" role="status">${e(notice)}</p>` : ''}
<dl class="share-info">${table}</dl>${answer}${birth}
<p class="muted small">이 링크는 ${monthDay(rec.expiresAt)}까지 열려요. 때마침은 사주를 참고하는 일정 비서예요.</p>`;
}
