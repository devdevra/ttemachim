// 휴대폰 알림(Web Push): 아침 브리핑과 미팅 전 알림.
// 표준: Push API + VAPID(RFC 8292) + 내용 암호화(RFC 8291). 보내기는 web-push(MPL-2.0)에 맡깁니다.
// 아이폰은 iOS 16.4 이상, 홈 화면에 추가한 웹앱에서만 받을 수 있습니다(WebKit 블로그 13878).
//
// 저장:
//   user:<id>:push           { settings, subs: [{ id, endpoint, keys, label, createdAt }] } 기기 최대 5대
//   push:users               알림을 켠 사람 목록(예약 실행이 이 사람들만 돕니다)
//   push:sent:<id>:<날짜>     그날 보낸 알림(같은 알림을 두 번 보내지 않게, 이틀 뒤 지워짐)
//   push:tick                5분 간격 예약 실행이 마지막으로 온 시각(정확 모드 판단)
import { hkdfSync, createECDH, randomBytes } from 'node:crypto';
import * as webpush from 'web-push';
import { leadOf } from '../src/content/story.js';
import { FCM_TOKEN } from './fcm.js';

export const MAX_DEVICES = 5;
export const MORNING_HOURS = [7, 8, 9];
export const EVENING_HOURS = [19, 20, 21];
export const BEFORE_MINUTES = [0, 10, 30, 60];
export const MAX_REMIND = 120; // 일정별 알림에서 고를 수 있는 가장 이른 시각(분)
// 저녁 정리는 원하는 사람만 켜요(기본 꺼짐). 정확 모드(5분 예약)일 때만 보내요.
export const DEFAULT_SETTINGS = Object.freeze({ morning: true, morningHour: 7, before: 30, hideTitles: false, evening: false, eveningHour: 20 });
const PRECISE_WINDOW_MS = 30 * 60e3; // 최근 30분 안에 5분 간격 호출이 있었으면 정확 모드
const SLACK_MS = 2 * 60e3; // 5분 간격 호출의 흔들림을 감안한 여유
const BRIEF_TTL = 3 * 3600;

// 알려진 푸시 서버만 받습니다. 아무 주소나 받으면 서버가 그 주소로 요청을 보내게 됩니다(SSRF).
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export class PushError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const b64url = buf => Buffer.from(buf).toString('base64url');
// P-256 곡선의 위수 n. 개인키는 1..n-1 이어야 합니다.
const P256_N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');

/** TTEMACHIM_SECRET에서 VAPID 키를 만듭니다. 같은 비밀값이면 늘 같은 키(새 환경 변수가 필요 없음). */
export function vapidFromSecret(secret) {
  if (!secret) { const k = webpush.generateVAPIDKeys(); return k; }
  for (let i = 0; ; i++) {
    const d = Buffer.from(hkdfSync('sha256', String(secret), 'ttemachim', `vapid-p256-${i}`, 32));
    const n = BigInt(`0x${d.toString('hex')}`);
    if (n === 0n || n >= P256_N) continue;
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(d);
    return { publicKey: b64url(ecdh.getPublicKey()), privateKey: b64url(d) };
  }
}

/** 브라우저가 준 구독 정보를 검사해 저장할 모양으로. 이상하면 PushError */
export function cleanSubscription(sub) {
  let u;
  try { u = new URL(String(sub?.endpoint ?? '')); } catch { throw new PushError('알림 구독 정보가 올바르지 않아요.'); }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) throw new PushError('알림 구독 정보가 올바르지 않아요.');
  if (!PUSH_HOSTS.some(re => re.test(u.hostname))) throw new PushError('지원하지 않는 알림 서버예요.');
  if (u.href.length > 1024) throw new PushError('알림 구독 정보가 너무 길어요.');
  const p256dh = String(sub?.keys?.p256dh ?? ''), auth = String(sub?.keys?.auth ?? '');
  if (!B64URL.test(p256dh) || !B64URL.test(auth) || p256dh.length < 80 || p256dh.length > 100 || auth.length < 16 || auth.length > 32) throw new PushError('알림 구독 정보가 올바르지 않아요.');
  return { endpoint: u.href, keys: { p256dh, auth } };
}

export function cleanSettings(input, prev = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...prev };
  if (typeof input?.morning === 'boolean') s.morning = input.morning;
  if (MORNING_HOURS.includes(Number(input?.morningHour))) s.morningHour = Number(input.morningHour);
  if (BEFORE_MINUTES.includes(Number(input?.before))) s.before = Number(input.before);
  if (typeof input?.hideTitles === 'boolean') s.hideTitles = input.hideTitles;
  if (typeof input?.evening === 'boolean') s.evening = input.evening;
  if (EVENING_HOURS.includes(Number(input?.eveningHour))) s.eveningHour = Number(input.eveningHour);
  return s;
}

/** 한국 시각 조각 */
export function kstNow(ms) {
  const d = new Date(ms + 9 * 3600e3);
  return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}
const hm = iso => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(11, 16);
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * 저녁 정리 알림 문구. day는 스토리 스냅샷의 day(오늘 일정 상태, 내일 첫 일정).
 * 아직 남은 일정이 있거나, 오늘 마친 자리도 내일 일정도 없으면 null(보내지 않음).
 */
export function eveningMessage(day, { hideTitles = false } = {}, date = '') {
  const timed = (day?.events ?? []).filter(e => !e.allDay && e.busy);
  if (timed.some(e => e.status !== 'ended')) return null;
  const done = timed.length, open = timed.filter(e => e.memo === 'none').length;
  const tf = day?.tomorrowFirst ?? null;
  if (!done && !tf) return null;
  const parts = [
    done ? `오늘 자리 ${done}개를 마쳤어요.` : '오늘은 잡힌 자리가 없었어요.',
    open ? `기록이 없는 자리가 ${open}개 있어요. 한 줄만 남겨 두면 다음 만남에 꺼내 드려요.` : null,
    tf ? (hideTitles ? `내일 첫 일정은 ${tf.time}이에요.` : `내일은 ${tf.time} ${tf.title}부터예요.`) : '내일은 아직 비어 있어요.'
  ].filter(Boolean);
  return { title: '오늘 정리', body: cut(parts.join(' '), 160), url: '/', tag: `evening-${date}` };
}

/**
 * 아침 브리핑 알림 문구. brief는 dailyBriefing 결과.
 * 오늘의 자리(primaryId)가 있으면 화면과 같은 틀 "[오늘의 결]이라, [시각·자리]에서는 [행동 하나]"로 시작해요.
 */
export function morningMessage(brief, { hideTitles = false } = {}, { primaryId = null, sajuVoice = 'some' } = {}) {
  const p = brief.personal;
  const pc = primaryId ? brief.cards?.find(c => c.eventId === primaryId) : null;
  const story = pc?.attitude ? `${leadOf(p?.why?.tenGod, sajuVoice)}${pc.time} ${hideTitles ? '자리' : pc.title}에서는 ${pc.attitude}` : null;
  const tail = [p ? [story ?? p.headline, `오늘의 색은 ${p.color.name}이에요.`].filter(Boolean).join(' ') : '생년월일을 넣으면 오늘의 조언도 함께 와요.', brief.weather?.line].filter(Boolean).join(' ');
  if (brief.empty) return { title: '오늘은 일정이 없어요', body: cut(tail, 160), url: '/', tag: `brief-${brief.date}` };
  const first = brief.cards[0];
  const title = hideTitles ? `오늘 일정 ${brief.cards.length}개 · 첫 일정 ${first.time}` : `오늘 일정 ${brief.cards.length}개 · 첫 일정 ${first.time} ${first.title}`;
  const extra = brief.alerts?.length ? ` ${brief.alerts[0].type === 'overlap' || brief.alerts[0].type === 'tight' ? '시간이 겹치거나 빠듯한 일정이 있어요.' : ''}` : '';
  return { title: cut(title, 80), body: cut(`${tail}${extra}`.trim(), 160), url: '/', tag: `brief-${brief.date}` };
}

/** 미팅 전 알림 문구. card는 meetingAdvice 결과 */
export function meetingMessage(card, minutes, { hideTitles = false } = {}, { sajuVoice = 'some' } = {}) {
  const when = minutes <= 1 ? '곧' : minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60}시간 뒤` : `${minutes}분 뒤`;
  const title = hideTitles ? `${when}에 미팅이 있어요` : `${when} · ${card.time} ${card.title}`;
  const body = [`${card.kindKo} 자리 · ${card.dressKo}.`, card.attitude ? `${leadOf(card.why?.tenGod, sajuVoice)}${card.attitude}` : card.prep ?? ''].filter(Boolean).join(' ');
  return { title: cut(title, 80), body: cut(body, 160), url: card.eventId && /^[\w-]{1,80}$/.test(card.eventId) ? `/?event=${card.eventId}` : '/', tag: `mtg-${card.eventId ?? card.start}` };
}

/**
 * @param {object} o
 * @param {object} o.store 키-값 저장소
 * @param {object} o.users createUsers 결과
 * @param {string} [o.secret] TTEMACHIM_SECRET (VAPID 키를 만듦)
 * @param {string} [o.publicUrl] VAPID subject(애플은 URL이나 mailto만 받음)
 * @param {(uid:string)=>Promise<object|null>} o.load 사람 하나의 { birth, events(from,to), briefing(date), advice(event), story?(date) → { primaryId, sajuVoice } }
 * @param {Function} [o.send] 테스트용 web-push sendNotification 대체
 * @param {{send:Function}|null} [o.fcm] 안드로이드 앱 알림(createFcm 결과). 없으면 앱 기기 등록을 받지 않음
 * @param {()=>number} [o.now]
 */
export function createPush({ store, users, secret, publicUrl, load, send = webpush.sendNotification, fcm = null, now = () => Date.now() }) {
  const vapid = vapidFromSecret(secret);
  const vapidDetails = { subject: publicUrl?.startsWith('https://') ? publicUrl : 'mailto:push@ttemachim.invalid', publicKey: vapid.publicKey, privateKey: vapid.privateKey };

  const read = async uid => (await users.read(uid, 'push')) ?? { settings: { ...DEFAULT_SETTINGS }, subs: [] };
  const write = (uid, doc) => users.write(uid, 'push', doc);
  const index = async () => (await store.get('push:users')) ?? [];
  async function setIndexed(uid, on) {
    const list = await index();
    const has = list.includes(uid);
    if (on && !has) await store.set('push:users', [...list, uid]);
    if (!on && has) await store.set('push:users', list.filter(x => x !== uid));
  }
  const precise = async () => now() - ((await store.get('push:tick')) ?? 0) < PRECISE_WINDOW_MS;

  /** 한 사람의 모든 기기로. 없어진 구독(404·410)은 지웁니다. 보낸 기기 수 */
  async function deliver(uid, doc, msg, { ttl, urgency = 'normal' }) {
    const payload = JSON.stringify(msg);
    const gone = [];
    let ok = 0;
    await Promise.all(doc.subs.map(async s => {
      try {
        if (s.fcm) { if (!fcm) return; await fcm.send(s.fcm, msg, { ttl, urgency }); }
        else await send({ endpoint: s.endpoint, keys: s.keys }, payload, { vapidDetails, TTL: Math.max(60, Math.round(ttl)), urgency });
        ok++;
      }
      catch (e) {
        if (e?.statusCode === 404 || e?.statusCode === 410 || e?.gone) gone.push(s.id);
        else console.warn('[push] send failed', e?.statusCode ?? e?.name ?? 'error'); // 구독 주소는 남기지 않음
      }
    }));
    if (gone.length) {
      doc.subs = doc.subs.filter(s => !gone.includes(s.id));
      await write(uid, doc);
      if (!doc.subs.length) await setIndexed(uid, false);
    }
    return ok;
  }

  return {
    publicKey: vapid.publicKey,

    async status(uid) {
      const doc = await read(uid);
      return { publicKey: vapid.publicKey, native: !!fcm, settings: doc.settings, devices: doc.subs.map(s => ({ id: s.id, label: s.label, app: !!s.fcm || undefined, createdAt: s.createdAt })), precise: await precise() };
    },

    /** 안드로이드 앱: 기기의 FCM 토큰을 등록합니다(같은 토큰은 한 번만). */
    async registerNative(uid, token, label) {
      if (!fcm) throw new PushError('앱 알림이 아직 준비되지 않았어요.', 503);
      const t = String(token ?? '');
      if (!FCM_TOKEN.test(t)) throw new PushError('알림 등록 정보가 올바르지 않아요.');
      const doc = await read(uid);
      doc.subs = doc.subs.filter(s => s.fcm !== t);
      doc.subs.push({ id: randomBytes(6).toString('hex'), fcm: t, label: typeof label === 'string' ? label.slice(0, 40) : '안드로이드 앱', createdAt: new Date(now()).toISOString() });
      if (doc.subs.length > MAX_DEVICES) doc.subs = doc.subs.slice(-MAX_DEVICES);
      await write(uid, doc);
      await setIndexed(uid, true);
      return this.status(uid);
    },

    async subscribe(uid, input, label) {
      const sub = cleanSubscription(input);
      const doc = await read(uid);
      doc.subs = doc.subs.filter(s => s.endpoint !== sub.endpoint);
      doc.subs.push({ id: randomBytes(6).toString('hex'), ...sub, label: typeof label === 'string' ? label.slice(0, 40) : null, createdAt: new Date(now()).toISOString() });
      if (doc.subs.length > MAX_DEVICES) doc.subs = doc.subs.slice(-MAX_DEVICES); // 가장 오래된 기기부터 뺌
      await write(uid, doc);
      await setIndexed(uid, true);
      return this.status(uid);
    },

    async unsubscribe(uid, endpoint) {
      const doc = await read(uid);
      const key = String(endpoint ?? '');
      doc.subs = doc.subs.filter(s => s.endpoint !== key && s.fcm !== key);
      await write(uid, doc);
      if (!doc.subs.length) await setIndexed(uid, false);
      return this.status(uid);
    },

    async settings(uid, input) {
      const doc = await read(uid);
      doc.settings = cleanSettings(input, doc.settings);
      await write(uid, doc);
      return this.status(uid);
    },

    async test(uid) {
      const doc = await read(uid);
      if (!doc.subs.length) throw new PushError('이 계정에 알림을 켠 기기가 없어요.', 409);
      if ((await store.incr(`push:test:${uid}`, 60)) > 1) throw new PushError('시험 알림은 1분에 한 번만 보낼 수 있어요.', 429);
      const n = await deliver(uid, doc, { title: '때마침 알림이 켜졌어요', body: '아침 브리핑과 미팅 전 알림이 이렇게 와요.', url: '/', tag: 'test' }, { ttl: 600, urgency: 'high' });
      if (!n) throw new PushError('알림을 보내지 못했어요. 이 기기에서 알림을 다시 켜 주세요.', 502);
      return { sent: n };
    },

    /** 탈퇴할 때 */
    async forget(uid) { await setIndexed(uid, false); },

    /**
     * 예약 실행 한 번. daily=true면 Vercel 하루 한 번 크론, 아니면 5분 간격(QStash 등).
     * 반환: 보낸 알림 수 요약
     */
    async tick({ daily = false } = {}) {
      const t = now();
      if (!daily) await store.set('push:tick', t);
      const isPrecise = !daily || await precise();
      const { date, hour } = kstNow(t);
      const out = { users: 0, morning: 0, meetings: 0, evening: 0 };
      for (const uid of await index()) {
        const doc = await read(uid);
        if (!doc.subs.length || !(await users.get(uid))) { await setIndexed(uid, false); continue; }
        const who = await load(uid);
        if (!who) continue;
        out.users++;
        const s = doc.settings;
        const sentKey = `push:sent:${uid}:${date}`;
        const sent = (await store.get(sentKey)) ?? { morning: false, ev: {} };
        let changed = false;

        // 아침 브리핑: 정확 모드면 고른 시각부터 정오 전까지, 하루 한 번 모드면 그 크론 때.
        const morningDue = s.morning && !sent.morning && hour < 12 && (isPrecise ? hour >= s.morningHour : daily);
        if (morningDue) {
          const msg = morningMessage(await who.briefing(date), s, await who.story?.(date, t) ?? {});
          if (await deliver(uid, doc, msg, { ttl: BRIEF_TTL })) { out.morning++; }
          sent.morning = true; changed = true; // 실패해도 다시 시도하지 않음(같은 아침에 여러 번 오는 것보다 나음)
        }

        // 저녁 정리: 켠 사람만, 정확 모드에서 고른 시각부터 자정 전까지 하루 한 번.
        if (s.evening && !sent.evening && isPrecise && !daily && hour >= s.eveningHour && who.evening) {
          const msg = eveningMessage(await who.evening(date, t), s, date);
          if (msg && await deliver(uid, doc, msg, { ttl: BRIEF_TTL })) out.evening++;
          sent.evening = true; changed = true;
        }

        // 미팅 전 알림: 시작까지 (고른 분 + 여유) 안에 들어온 일정.
        // 일정에 따로 정한 알림(remind)이 있으면 그 값이 먼저고, 없으면 설정의 '몇 분 전'을 씁니다.
        if (doc.subs.length) {
          const from = new Date(t).toISOString(), to = new Date(t + MAX_REMIND * 60e3 + SLACK_MS).toISOString();
          for (const e of who.events(from, to)) {
            if (e.busy === false || e.allDay) continue;
            const start = Date.parse(e.start);
            if (!(start > t)) continue;
            const before = Number.isInteger(e.remind) ? e.remind : s.before;
            if (!(before > 0) || start - t > before * 60e3 + SLACK_MS) continue;
            const k = `${e.id ?? ''}|${e.start}`;
            if (sent.ev[k]) continue;
            const minutes = Math.round((start - t) / 60e3);
            const msg = meetingMessage(who.advice(e), minutes, s, await who.story?.(date, t) ?? {});
            if (await deliver(uid, doc, msg, { ttl: (start - t) / 1000, urgency: 'high' })) out.meetings++;
            sent.ev[k] = 1; changed = true;
          }
        }
        if (changed) await store.set(sentKey, sent, 2 * 86400);
      }
      return out;
    }
  };
}
