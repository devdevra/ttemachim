import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createECDH, randomBytes, hkdfSync, createDecipheriv } from 'node:crypto';
import * as webpush from 'web-push';
import { vapidFromSecret, cleanSubscription, cleanSettings, createPush, morningMessage, meetingMessage, kstNow } from '../server/push.js';
import { memoryStore } from '../server/store.js';
import { createUsers } from '../server/users.js';
import { createApp } from '../server/app.js';
import { meetingAdvice, dailyBriefing } from '../src/content/meeting.js';

/** 브라우저 쪽 구독 하나(실제 P-256 키) */
function browserSub(host = 'https://fcm.googleapis.com/fcm/send/abc123') {
  const ua = createECDH('prime256v1'); ua.generateKeys();
  const auth = randomBytes(16);
  return { ua, auth, sub: { endpoint: host, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } } };
}
/** RFC 8291(aes128gcm)으로 브라우저처럼 풀기 */
function decrypt(body, ua, auth) {
  const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const secret = ua.computeSecret(asPub);
  const ikm = Buffer.from(hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  const end = plain.lastIndexOf(2); // 마지막 레코드 구분자 0x02 뒤는 채움
  return plain.subarray(0, end).toString('utf8');
}

test('알림 키: 같은 비밀값이면 같은 VAPID 키, 애플이 받는 서명 머리글, 내용은 기기 키로만 풀린다', () => {
  const a = vapidFromSecret('s'.repeat(32)), b = vapidFromSecret('s'.repeat(32)), c = vapidFromSecret('t'.repeat(32));
  assert.deepEqual(a, b);
  assert.notEqual(a.publicKey, c.publicKey);
  assert.equal(Buffer.from(a.publicKey, 'base64url').length, 65);
  const { ua, auth, sub } = browserSub('https://web.push.apple.com/QABC');
  const req = webpush.generateRequestDetails(sub, JSON.stringify({ title: '오늘 일정 2개', body: '한글 본문' }), { vapidDetails: { subject: 'https://ttemachim.vercel.app', publicKey: a.publicKey, privateKey: a.privateKey }, TTL: 600, urgency: 'high' });
  assert.equal(req.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(req.headers.TTL, 600);
  assert.equal(req.headers.Urgency, 'high');
  assert.match(req.headers.Authorization, /^vapid t=.+, k=/);
  // JWT: 대상은 푸시 서버 주소, sub는 URL, 만료는 하루 안(애플 규칙)
  const jwt = /t=([^,]+)/.exec(req.headers.Authorization)[1];
  const claims = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url'));
  assert.equal(claims.aud, 'https://web.push.apple.com');
  assert.equal(claims.sub, 'https://ttemachim.vercel.app');
  assert.ok(claims.exp - Date.now() / 1000 <= 86400);
  assert.deepEqual(JSON.parse(decrypt(req.body, ua, auth)), { title: '오늘 일정 2개', body: '한글 본문' });
});

test('알림 구독: 알려진 푸시 서버만, 키 모양 검사, 설정 값 검사', () => {
  const { sub } = browserSub();
  assert.equal(cleanSubscription(sub).endpoint, sub.endpoint);
  for (const host of ['https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) assert.ok(cleanSubscription({ ...sub, endpoint: host }));
  for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://169.254.169.254/x', 'https://fcm.googleapis.com.evil.example/x', 'https://a:b@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x']) {
    assert.throws(() => cleanSubscription({ ...sub, endpoint: bad }), /알림/);
  }
  assert.throws(() => cleanSubscription({ ...sub, keys: { p256dh: 'short', auth: sub.keys.auth } }), /올바르지/);
  assert.deepEqual(cleanSettings({ morning: false, morningHour: 3, before: 45, hideTitles: 'yes' }), { morning: false, morningHour: 7, before: 30, hideTitles: false, evening: false, eveningHour: 20 });
  assert.deepEqual(cleanSettings({ morningHour: 9, before: 60, hideTitles: true }), { morning: true, morningHour: 9, before: 60, hideTitles: true, evening: false, eveningHour: 20 });
  assert.deepEqual(cleanSettings({ evening: true, eveningHour: 18 }), { ...cleanSettings({}), evening: true, eveningHour: 20 }); // 19~21시만
});

test('알림 문구: 브리핑·미팅 전, 제목 숨기기', () => {
  const birth = { date: '1990-05-15', time: '09:30', gender: 'male' };
  const events = [{ id: 'e1', title: '투자사 미팅', start: '2026-12-01T01:00:00Z', end: '2026-12-01T02:00:00Z', kind: 'negotiation' }, { id: 'e2', title: '팀 회의', start: '2026-12-01T05:00:00Z', end: '2026-12-01T06:00:00Z' }];
  const m = morningMessage(dailyBriefing(birth, events, '2026-12-01'));
  assert.equal(m.title, '오늘 일정 2개 · 첫 일정 10:00 투자사 미팅');
  assert.match(m.body, /오늘의 색은 .+이에요\./);
  assert.equal(morningMessage(dailyBriefing(birth, events, '2026-12-01'), { hideTitles: true }).title, '오늘 일정 2개 · 첫 일정 10:00');
  assert.equal(morningMessage(dailyBriefing(null, [], '2026-12-02')).title, '오늘은 일정이 없어요');
  const mm = meetingMessage(meetingAdvice(birth, events[0]), 30);
  assert.equal(mm.title, '30분 뒤 · 10:00 투자사 미팅');
  assert.match(mm.body, /^협상 자리 · /);
  assert.equal(meetingMessage(meetingAdvice(birth, events[0]), 30, { hideTitles: true }).title, '30분 뒤에 미팅이 있어요');
  assert.ok(Buffer.byteLength(JSON.stringify(mm)) < 4096); // 애플 한도 4KB
  assert.deepEqual(kstNow(Date.parse('2026-11-30T22:05:00Z')), { date: '2026-12-01', hour: 7, minute: 5 });
});

test('예약 실행: 아침 브리핑 한 번, 미팅 전 알림 한 번, 없어진 기기는 지움', async () => {
  const store = memoryStore(), users = createUsers(store);
  await users.ensure('u1', 'google');
  let t = Date.parse('2026-11-30T22:10:00Z'); // 한국 12월 1일 7:10
  const sent = [];
  let gone = false;
  const send = async (sub, payload, opts) => { if (gone) throw Object.assign(new Error('gone'), { statusCode: 410 }); sent.push({ sub: sub.endpoint, msg: JSON.parse(payload), opts }); };
  const events = [
    { id: 'e1', title: '투자사 미팅', start: '2026-11-30T23:00:00Z', end: '2026-12-01T00:00:00Z' }, // 8:00
    { id: 'e2', title: '연차', start: '2026-11-30T15:00:00Z', end: '2026-12-01T15:00:00Z', allDay: true, busy: false }
  ];
  const load = async () => ({
    events: (from, to) => events.filter(e => Date.parse(e.start) < Date.parse(to) && Date.parse(e.end) > Date.parse(from)),
    briefing: date => dailyBriefing(null, events, date),
    advice: e => meetingAdvice(null, e)
  });
  const push = createPush({ store, users, secret: 'k'.repeat(32), publicUrl: 'https://ttemachim.vercel.app', load, send, now: () => t });
  const { sub } = browserSub();
  await push.subscribe('u1', sub, 'iPhone 앱');
  assert.deepEqual(await store.get('push:users'), ['u1']);

  // 하루 한 번 크론(7시대): 브리핑만. 미팅은 50분 뒤라 아직(30분 전 설정)
  assert.deepEqual(await push.tick({ daily: true }), { users: 1, morning: 1, meetings: 0, evening: 0 });
  assert.equal(sent[0].msg.title, '오늘 일정 1개 · 첫 일정 08:00 투자사 미팅');
  assert.equal(sent[0].opts.TTL, 3 * 3600);
  assert.equal((await push.tick({ daily: true })).morning, 0); // 두 번 보내지 않음

  // 5분 간격 실행: 7:30이면 미팅 30분 전
  t = Date.parse('2026-11-30T22:30:00Z');
  assert.deepEqual(await push.tick(), { users: 1, morning: 0, meetings: 1, evening: 0 });
  assert.equal(sent[1].msg.title, '30분 뒤 · 08:00 투자사 미팅');
  assert.equal(sent[1].opts.urgency, 'high');
  assert.ok(sent[1].opts.TTL <= 1800);
  t += 5 * 60e3;
  assert.equal((await push.tick()).meetings, 0); // 같은 미팅은 한 번만
  assert.equal((await push.status('u1')).precise, true);

  // 하루 종일·한가함 일정은 미팅 알림 없음, 정확 모드에선 고른 시각 전에는 브리핑 없음
  await push.settings('u1', { morningHour: 9 });
  t = Date.parse('2026-12-01T22:40:00Z'); // 12월 2일 7:40
  assert.equal((await push.tick()).morning, 0);
  t = Date.parse('2026-12-02T00:05:00Z'); // 9:05
  assert.equal((await push.tick()).morning, 1);

  // 일정별 알림: 2시간 전으로 정한 일정은 설정(30분 전)보다 먼저, '없음'은 오지 않음. 누르면 그 일정이 열리는 주소
  events.push({ id: 'e3', title: '계약 미팅', start: '2026-12-02T03:00:00Z', end: '2026-12-02T04:00:00Z', remind: 120 }, { id: 'e4', title: '조용한 일정', start: '2026-12-02T02:00:00Z', end: '2026-12-02T02:30:00Z', remind: 0 });
  t = Date.parse('2026-12-02T01:00:00Z');
  assert.equal((await push.tick()).meetings, 1);
  assert.equal(sent.at(-1).msg.title, '2시간 뒤 · 12:00 계약 미팅');
  assert.equal(sent.at(-1).msg.url, '/?event=e3');
  t = Date.parse('2026-12-02T01:45:00Z');
  assert.equal((await push.tick()).meetings, 0); // e4는 알림 없음, e3는 이미 보냄
  await push.settings('u1', { before: 0 });
  events.push({ id: 'e5', title: '따로 정한 일정', start: '2026-12-02T02:10:00Z', end: '2026-12-02T02:40:00Z', remind: 30 });
  assert.equal((await push.tick()).meetings, 1); // 설정을 꺼도 일정에 정한 알림은 옴
  await push.settings('u1', { before: 30 });

  // 시험 알림은 1분에 한 번
  assert.equal((await push.test('u1')).sent, 1);
  await assert.rejects(push.test('u1'), /1분에 한 번/);

  // 푸시 서버가 410(구독 없어짐)을 주면 그 기기와 목록에서 뺌
  gone = true;
  t = Date.parse('2026-12-02T22:10:00Z');
  await push.tick({ daily: true });
  assert.equal((await push.status('u1')).devices.length, 0);
  assert.deepEqual(await store.get('push:users'), []);
});

test('알림 API: 구독·설정·시험, 예약 실행은 CRON_SECRET이 있어야', async () => {
  const sent = [];
  const app = await createApp({ today: () => '2026-12-01', secret: 'y'.repeat(32), cronSecret: 'c'.repeat(24), pushSend: async (s, p) => { sent.push(JSON.parse(p)); } });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    const st = await (await fetch(base + '/api/push')).json();
    assert.equal(st.publicKey, vapidFromSecret('y'.repeat(32)).publicKey);
    assert.equal(st.devices.length, 0);
    assert.equal((await post('/api/push/test', {})).status, 409);
    assert.equal((await post('/api/push/subscribe', { subscription: { endpoint: 'https://evil.example/x', keys: {} } })).status, 400);
    const { sub } = browserSub();
    const on = await post('/api/push/subscribe', { subscription: sub, label: 'Android Chrome' });
    assert.deepEqual([on.status, on.body.devices.length, on.body.devices[0].label], [200, 1, 'Android Chrome']);
    assert.doesNotMatch(JSON.stringify(on.body), /fcm\.googleapis/); // 구독 주소는 돌려주지 않음
    assert.equal((await post('/api/push/settings', { before: 10 })).body.settings.before, 10);
    assert.equal((await post('/api/push/test', {})).status, 200);
    assert.equal(sent[0].title, '때마침 알림이 켜졌어요');
    assert.equal((await fetch(base + '/api/cron/notify')).status, 401);
    assert.equal((await fetch(base + '/api/cron/notify', { headers: { authorization: 'Bearer wrong' } })).status, 401);
    const ok = await fetch(base + '/api/cron/notify-daily', { headers: { authorization: `Bearer ${'c'.repeat(24)}` } });
    assert.equal(ok.status, 200);
    assert.equal((await post('/api/push/unsubscribe', { endpoint: sub.endpoint })).body.devices.length, 0);
  } finally { srv.close(); }
});

test('저녁 정리 알림: 켠 사람만, 정확 모드에서 고른 시각에 한 번, 남은 일정이 있으면 안 보냄', async () => {
  const store = memoryStore(), users = createUsers(store);
  await users.ensure('u1', 'google');
  const sent = [];
  const send = async (sub, payload) => { sent.push(JSON.parse(payload)); };
  let t = Date.parse('2026-12-02T10:00:00Z'); // 한국 19:00
  let day = { events: [
    { allDay: false, busy: true, status: 'ended', memo: 'saved' },
    { allDay: false, busy: true, status: 'ended', memo: 'none' }
  ], tomorrowFirst: { time: '10:00', title: 'B사 미팅' } };
  const load = async () => ({ events: () => [], briefing: date => dailyBriefing(null, [], date), advice: e => meetingAdvice(null, e), evening: async () => day });
  const push = createPush({ store, users, secret: 'k'.repeat(32), publicUrl: 'https://ttemachim.vercel.app', load, send, now: () => t });
  await push.subscribe('u1', browserSub().sub, 'iPhone 앱');
  sent.length = 0;
  assert.equal((await push.tick()).evening, 0); // 기본은 꺼짐
  await push.settings('u1', { evening: true, eveningHour: 20, morning: false });
  assert.equal((await push.tick()).evening, 0); // 19시: 아직
  t = Date.parse('2026-12-02T11:05:00Z'); // 20:05
  assert.equal((await push.tick({ daily: true })).evening, 0); // 하루 한 번 크론으로는 안 보냄
  assert.equal((await push.tick()).evening, 1);
  assert.equal(sent.at(-1).title, '오늘 정리');
  assert.match(sent.at(-1).body, /오늘 자리 2개를 마쳤어요\. 기록이 없는 자리가 1개 있어요\..*내일은 10:00 B사 미팅부터예요\./);
  t += 10 * 60e3;
  assert.equal((await push.tick()).evening, 0); // 하루 한 번
  // 다음 날: 아직 끝나지 않은 일정이 있으면 보내지 않음, 제목 숨기기 반영
  t = Date.parse('2026-12-03T11:05:00Z');
  day = { events: [{ allDay: false, busy: true, status: 'upcoming', memo: 'none' }], tomorrowFirst: null };
  assert.equal((await push.tick()).evening, 0);
  t = Date.parse('2026-12-04T11:05:00Z');
  await push.settings('u1', { hideTitles: true });
  day = { events: [], tomorrowFirst: { time: '09:00', title: '비밀 미팅' } };
  assert.equal((await push.tick()).evening, 1);
  assert.doesNotMatch(sent.at(-1).body, /비밀/);
  assert.match(sent.at(-1).body, /내일 첫 일정은 09:00이에요/);
});
