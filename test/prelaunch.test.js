// 프리런칭: 링크로 참여한 사람은 결제 없이 유료, 운영자 스위치 한 번으로 종료(기록은 남음), 대화 비용 상한.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';
import { memoryStore } from '../server/store.js';

const SECRET = 'y'.repeat(40);
const GOOGLE = { clientId: 'g-client.apps.googleusercontent.com', clientSecret: 'g-secret' };
const PW = 'owner-pass-1234';
const CODE = 'ABCD2345';
const jwt = claims => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

async function start(opts = {}) {
  let app;
  const srv = createServer((q, r) => app.handle(q, r));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const idp = { sub: 'g-1', nonce: null };
  const fetchImpl = async (url, init = {}) => {
    if (String(url) === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'at', id_token: jwt({ iss: 'https://accounts.google.com', aud: GOOGLE.clientId, sub: idp.sub, name: '사용자', exp: Math.floor(Date.now() / 1000) + 600, nonce: idp.nonce }) });
    throw new Error(`예상 못 한 호출 ${url}`);
  };
  const store = memoryStore();
  app = await createApp({ today: () => '2026-12-08', publicUrl: base, secret: SECRET, ownerPassword: PW, social: { google: GOOGLE }, fetch: fetchImpl, store, ...opts });
  return { base, idp, store, close: () => new Promise(r => { srv.close(r); srv.closeAllConnections(); }) };
}
const cookieOf = (res, name) => res.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith(`${name}=`));
async function login(s, sub) {
  s.idp.sub = sub;
  const go = await fetch(`${s.base}/auth/google?next=/`, { redirect: 'manual' });
  const to = new URL(go.headers.get('location'));
  s.idp.nonce = to.searchParams.get('nonce');
  const back = await fetch(`${s.base}/auth/google/callback?code=abc&state=${to.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: cookieOf(go, 'tm_sso') } });
  return cookieOf(back, 'tm_session');
}
async function ownerLogin(s) {
  const r = await fetch(`${s.base}/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `password=${PW}&next=/` });
  return cookieOf(r, 'tm_session');
}
const get = (s, cookie, p) => fetch(s.base + p, { headers: { cookie }, redirect: 'manual' });
const post = (s, cookie, p, form = '') => fetch(s.base + p, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: form, redirect: 'manual' });
const json = async (s, cookie, p) => (await get(s, cookie, p)).json();

test('링크로 참여하면 결제 없이 유료, 끝내면 무료로 돌아가고 기록은 남는다', async () => {
  const s = await start({ prelaunch: { code: CODE } });
  try {
    // 로그인 전: 안내와 로그인 버튼(돌아올 주소 포함)
    const anon = await (await get(s, '', `/pre/${CODE.toLowerCase()}`)).text();
    assert.match(anon, /프리런칭에 초대받았어요/);
    assert.match(anon, /결제는 없어요/);
    assert.match(anon, /<meta property="og:image" content="http:\/\/127\.0\.0\.1:\d+\/assets\/landing\/og\.jpg">/);
    assert.match(anon, /og:url" content="http:\/\/127\.0\.0\.1:\d+\/pre\/ABCD2345"/);
    assert.match(anon, /login\?next=%2Fpre%2FABCD2345/);
    assert.equal((await get(s, '', '/pre/ZZZZ9999')).status, 404);

    const a = await login(s, 'g-1');
    assert.equal((await json(s, a, '/api/billing')).status, 'free');
    assert.match(await (await get(s, a, `/pre/${CODE}`)).text(), /프리런칭 참여하기/);
    // 다른 사이트에서 보낸 참여 요청은 막힘
    const cross = await fetch(`${s.base}/pre/${CODE}`, { method: 'POST', headers: { cookie: a, origin: 'https://evil.example' }, redirect: 'manual' });
    assert.equal(cross.status, 403);
    const join = await post(s, a, `/pre/${CODE}`);
    assert.equal(join.status, 302);
    assert.equal(join.headers.get('location'), '/#settings');
    let b = await json(s, a, '/api/billing');
    assert.equal(b.status, 'prelaunch'); assert.equal(b.paid, true); assert.equal(b.prelaunch.open, true); assert.equal(b.prelaunch.aiPerDay, 20);
    assert.equal(b.trialEligible, false);
    assert.equal((await json(s, a, '/api/state')).chatMode, 'smart');
    // 다시 열면 바로 앱으로(자리 다시 안 셈)
    assert.equal((await get(s, a, `/pre/${CODE}`)).headers.get('location'), '/');
    // 일정 하나 남겨 두기
    const ev = await fetch(`${s.base}/api/events`, { method: 'POST', headers: { cookie: a, 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify({ title: '투자 미팅', start: '2026-12-10T10:00:00+09:00' }) });
    assert.equal(ev.status, 200);

    // 운영자만 관리 화면
    assert.equal((await get(s, a, '/admin/prelaunch')).status, 404);
    const o = await ownerLogin(s);
    const adm = await (await get(s, o, '/admin/prelaunch')).text();
    assert.match(adm, /참여 1명 \/ 자리 300명/);
    assert.match(adm, new RegExp(`/pre/${CODE}`));
    // 확인 없이 끝내기는 안 됨
    assert.match(await (await post(s, o, '/admin/prelaunch', 'do=close')).text(), /확인 칸을 체크/);
    assert.equal((await json(s, a, '/api/billing')).status, 'prelaunch');
    assert.match(await (await post(s, o, '/admin/prelaunch', 'do=close&confirm=yes')).text(), /프리런칭을 끝냈어요/);

    b = await json(s, a, '/api/billing');
    assert.equal(b.status, 'free'); assert.equal(b.paid, false);
    assert.equal(b.prelaunch.member, true); assert.equal(b.prelaunch.open, false); assert.ok(b.prelaunch.endedAt);
    assert.equal((await json(s, a, '/api/state')).chatMode, 'basic');
    const st = await json(s, a, '/api/state');
    assert.ok(JSON.stringify(st).includes('투자 미팅'), '일정은 그대로');
    assert.equal((await get(s, a, `/pre/${CODE}`)).status, 410);

    // 다시 열면 참여했던 사람은 다시 유료
    await post(s, o, '/admin/prelaunch', 'do=open');
    assert.equal((await json(s, a, '/api/billing')).status, 'prelaunch');
    // 링크를 바꾸면 예전 링크로 새로 참여 못 함
    await post(s, o, '/admin/prelaunch', 'do=newcode');
    const c = await login(s, 'g-2');
    assert.equal((await post(s, c, `/pre/${CODE}`)).status, 404);
  } finally { await s.close(); }
});

test('자리가 차면 더 못 들어오고, 비상 스위치(env off)는 저장된 설정보다 먼저', async () => {
  const s = await start({ prelaunch: { code: CODE } });
  try {
    const o = await ownerLogin(s);
    await post(s, o, '/admin/prelaunch', 'do=limits&seats=1&aiPerDay=5&aiBudgetPerDay=100');
    const a = await login(s, 'g-1');
    assert.equal((await post(s, a, `/pre/${CODE}`)).status, 302);
    assert.equal((await json(s, a, '/api/billing')).prelaunch.aiPerDay, 5);
    const b = await login(s, 'g-2');
    assert.equal((await get(s, b, `/pre/${CODE}`)).status, 409);
    assert.equal((await post(s, b, `/pre/${CODE}`)).status, 409);
    assert.equal((await json(s, b, '/api/billing')).status, 'free');
  } finally { await s.close(); }

  const off = await start({ prelaunch: { code: CODE, off: true } });
  try {
    const a = await login(off, 'g-1');
    assert.equal((await get(off, a, `/pre/${CODE}`)).status, 410);
  } finally { await off.close(); }
  // 코드가 없으면 닫힌 상태로 시작
  const none = await start();
  try { assert.equal((await get(none, '', `/pre/${CODE}`)).status, 410); } finally { await none.close(); }
});

test('프리런칭 대화: 사람별 하루 한도와 전체 하루 예산을 넘으면 기본 마침이', async () => {
  let calls = 0;
  const provider = { id: 'claude', model: 'claude-haiku-5-5', complete: async () => { calls++; return { text: '네, 오늘 일정은 비어 있어요.', toolCalls: [], stop: 'end' }; } };
  const s = await start({ prelaunch: { code: CODE }, ai: { kind: 'claude', model: 'claude-haiku-5-5' }, providerFactory: () => provider });
  try {
    const o = await ownerLogin(s);
    await post(s, o, '/admin/prelaunch', 'do=limits&seats=10&aiPerDay=2&aiBudgetPerDay=3');
    const chat = (c, text) => fetch(`${s.base}/api/chat`, { method: 'POST', headers: { cookie: c, 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify({ text }) }).then(r => r.json());
    const a = await login(s, 'g-1'), b = await login(s, 'g-2');
    await post(s, a, `/pre/${CODE}`); await post(s, b, `/pre/${CODE}`);
    const modes = [];
    for (const c of [a, a, a]) modes.push((await chat(c, '오늘 일정 알려줘')).mode);
    assert.deepEqual(modes, ['smart', 'smart', 'basic']); // 한 사람 하루 2번
    assert.equal((await chat(b, '오늘 일정 알려줘')).mode, 'smart'); // 전체 3번째
    const over = await chat(b, '오늘 일정 알려줘');
    assert.equal(over.mode, 'basic'); // 전체 예산 3번 넘음
    assert.match(over.reply, /프리런칭 참여자가 많아/);
    assert.equal(calls, 3);
  } finally { await s.close(); }
});

test('프리런칭 전용 주소가 있으면 앱 주소에서는 참여 링크가 열리지 않고, 관리 화면 링크도 전용 주소', async () => {
  const main = await start({ prelaunch: { code: CODE, url: 'https://pre.example.app' } });
  try {
    assert.equal((await get(main, '', `/pre/${CODE}`)).status, 404);
    const o = await ownerLogin(main);
    const adm = await (await get(main, o, '/admin/prelaunch')).text();
    assert.match(adm, /https:\/\/pre\.example\.app\/pre\/ABCD2345/);
  } finally { await main.close(); }
});

test('다음 단계: 의견 보내기와 내부 테스트 신청(이메일·동의), 취소하면 지워지고 운영자 화면에 목록', async () => {
  const s = await start({ prelaunch: { code: CODE } });
  try {
    assert.match((await get(s, '', '/pre/next')).headers.get('location'), /\/login\?next=%2Fpre%2Fnext/);
    const a = await login(s, 'g-1');
    await post(s, a, `/pre/${CODE}`);
    assert.equal((await json(s, a, '/api/state')).prelaunch, true);
    const page = await (await get(s, a, '/pre/next')).text();
    assert.match(page, /의견 보내기/); assert.match(page, /내부 테스트 신청하기/);
    assert.match(await (await post(s, a, '/pre/next', 'do=feedback&text=' + encodeURIComponent('알림이 <좋아요>'))).text(), /의견을 받았어요/);
    assert.match(await (await post(s, a, '/pre/next', 'do=tester&email=nope')).text(), /이메일 주소를 다시/);
    assert.match(await (await post(s, a, '/pre/next', 'do=tester&email=Me%40Gmail.com')).text(), /안내를 확인하고 체크/);
    const ok = await (await post(s, a, '/pre/next', 'do=tester&email=Me%40Gmail.com&consent=yes')).text();
    assert.match(ok, /내부 테스트를 신청했어요/); assert.match(ok, /me@gmail\.com/);
    const b = await login(s, 'g-2');
    await post(s, b, '/pre/next', 'do=tester&email=b%40gmail.com&consent=yes');
    const o = await ownerLogin(s);
    let adm = await (await get(s, o, '/admin/prelaunch')).text();
    assert.match(adm, /내부 테스트 신청 2명/);
    assert.match(adm, /me@gmail\.com, b@gmail\.com/);
    assert.match(adm, /알림이 &lt;좋아요&gt;/);
    // 다른 사이트에서 보낸 신청은 막힘
    assert.equal((await fetch(`${s.base}/pre/next`, { method: 'POST', headers: { cookie: a, origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' }, body: 'do=untester', redirect: 'manual' })).status, 403);
    assert.match(await (await post(s, a, '/pre/next', 'do=untester')).text(), /이메일을 지웠어요/);
    adm = await (await get(s, o, '/admin/prelaunch')).text();
    assert.match(adm, /내부 테스트 신청 1명/);
    assert.doesNotMatch(adm, /me@gmail\.com/);
  } finally { await s.close(); }
  const main = await start({ prelaunch: { code: CODE, url: 'https://pre.example.app' } });
  try { const a = await login(main, 'g-1'); assert.equal((await get(main, a, '/pre/next')).status, 404); assert.equal((await json(main, a, '/api/state')).prelaunch, false); } finally { await main.close(); }
});
