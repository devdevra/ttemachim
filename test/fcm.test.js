import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { createFcm } from '../server/fcm.js';
import { createPush } from '../server/push.js';
import { memoryStore } from '../server/store.js';
import { createUsers } from '../server/users.js';
import { createApp } from '../server/app.js';
import { meetingAdvice, dailyBriefing } from '../src/content/meeting.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = JSON.stringify({ type: 'service_account', project_id: 'ttemachim-app', client_email: 'push@ttemachim-app.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: 'https://oauth2.googleapis.com/token' });
const TOKEN = 'fcm-device-token:APA91b' + 'x'.repeat(120);

/** 구글 인증 서버와 FCM을 흉내 냅니다. */
function fakeGoogle({ unregistered = new Set() } = {}) {
  const calls = [];
  const f = async (url, init) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      const jwt = new URLSearchParams(init.body).get('assertion');
      const [h, c, s] = jwt.split('.');
      assert.ok(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url')));
      assert.equal(JSON.parse(Buffer.from(c, 'base64url')).scope, 'https://www.googleapis.com/auth/firebase.messaging');
      calls.push({ kind: 'token' });
      return new Response(JSON.stringify({ access_token: 'at-1', expires_in: 3600 }), { status: 200 });
    }
    assert.equal(url, 'https://fcm.googleapis.com/v1/projects/ttemachim-app/messages:send');
    assert.equal(init.headers.authorization, 'Bearer at-1');
    const { message } = JSON.parse(init.body);
    calls.push({ kind: 'send', message });
    if (unregistered.has(message.token)) return new Response(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] } }), { status: 404 });
    return new Response(JSON.stringify({ name: 'projects/ttemachim-app/messages/1' }), { status: 200 });
  };
  return { f, calls };
}

test('FCM: 키가 없으면 꺼짐, 서비스 계정 서명으로 v1 API에 알림 하나, 접근 토큰은 다시 씀', async () => {
  assert.equal(createFcm({ raw: undefined }), null);
  assert.equal(createFcm({ raw: '{"client_email":"a"}' }), null);
  const g = fakeGoogle();
  const fcm = createFcm({ raw: Buffer.from(SA).toString('base64'), fetch: g.f });
  assert.equal(fcm.projectId, 'ttemachim-app');
  await fcm.send(TOKEN, { title: '30분 뒤 · 08:00 투자사 미팅', body: '본문', url: '/?event=e1', tag: 'mtg-e1' }, { ttl: 1500, urgency: 'high' });
  await fcm.send(TOKEN, { title: '두 번째', body: 'b' });
  assert.deepEqual(g.calls.map(c => c.kind), ['token', 'send', 'send']);
  const m = g.calls[1].message;
  assert.deepEqual(m.notification, { title: '30분 뒤 · 08:00 투자사 미팅', body: '본문' });
  assert.deepEqual(m.data, { url: '/?event=e1', tag: 'mtg-e1' });
  assert.equal(m.android.ttl, '1500s');
  assert.equal(m.android.priority, 'HIGH');
  assert.equal(m.android.notification.channel_id, 'ttemachim');
});

test('앱 알림: 기기 토큰 등록, 예약 알림은 웹 푸시와 FCM 모두로, 앱을 지운 기기는 지움', async () => {
  const store = memoryStore(), users = createUsers(store);
  await users.ensure('u1', 'google');
  const g = fakeGoogle();
  const fcm = createFcm({ raw: SA, fetch: g.f });
  const t = Date.parse('2026-11-30T22:10:00Z');
  const load = async () => ({ events: () => [], briefing: date => dailyBriefing(null, [], date), advice: e => meetingAdvice(null, e) });
  const push = createPush({ store, users, secret: 'k'.repeat(32), load, send: async () => {}, fcm, now: () => t });
  await assert.rejects(push.registerNative('u1', 'bad token!'), /올바르지/);
  const st = await push.registerNative('u1', TOKEN);
  assert.deepEqual([st.native, st.devices.length, st.devices[0].app, st.devices[0].label], [true, 1, true, '안드로이드 앱']);
  assert.doesNotMatch(JSON.stringify(st), /APA91b/); // 토큰은 돌려주지 않음
  await push.registerNative('u1', TOKEN); // 같은 토큰은 한 번만
  assert.equal((await push.status('u1')).devices.length, 1);
  assert.equal((await push.test('u1')).sent, 1);
  assert.equal(g.calls.at(-1).message.token, TOKEN);
  g.calls.length = 0;
  await push.tick({ daily: true });
  assert.ok(g.calls.some(c => c.kind === 'send'));
  // 앱을 지우면 FCM이 UNREGISTERED → 지움
  const g2 = fakeGoogle({ unregistered: new Set([TOKEN]) });
  const push2 = createPush({ store, users, secret: 'k'.repeat(32), load, send: async () => {}, fcm: createFcm({ raw: SA, fetch: g2.f }), now: () => t + 864e5 });
  await push2.tick({ daily: true });
  assert.equal((await push2.status('u1')).devices.length, 0);
  // FCM 열쇠가 없으면 앱 등록을 받지 않음
  const off = createPush({ store, users, secret: 'k'.repeat(32), load, send: async () => {} });
  await assert.rejects(off.registerNative('u1', TOKEN), e => e.status === 503);
});

test('앱 알림 API: /api/push/native로 등록, unsubscribe에 토큰으로 해제', async () => {
  const g = fakeGoogle();
  const app = await createApp({ today: () => '2026-12-01', secret: 'y'.repeat(32), fcm: createFcm({ raw: SA, fetch: g.f }) });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    const on = await post('/api/push/native', { token: TOKEN, label: 'Galaxy' });
    assert.deepEqual([on.status, on.body.devices[0].label, on.body.native], [200, 'Galaxy', true]);
    assert.equal((await post('/api/push/test', {})).status, 200);
    assert.equal((await post('/api/push/unsubscribe', { token: TOKEN })).body.devices.length, 0);
  } finally { srv.close(); }
});
