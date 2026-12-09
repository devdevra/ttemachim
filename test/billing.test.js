import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { memoryStore } from '../server/store.js';
import { createUsers } from '../server/users.js';
import { createPlans, effectivePlan, addPeriod, AI_LIMITS } from '../server/plans.js';
import { createBilling, billingMode, planFromPlay, parseServiceAccount, DEFAULT_PRODUCTS } from '../server/billing.js';

const DAY = 864e5;
const T0 = Date.parse('2026-12-01T03:00:00Z');

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = { client_email: 'play@ttemachim.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: 'https://oauth2.googleapis.com/token' };
const PKG = 'app.vercel.ttemachim.twa';

/** 구글 흉내: 서비스 계정 토큰 발급, 구독 조회·승인·해지. subs[토큰] = 구독. */
function fakeGoogle() {
  const subs = {}, calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url); calls.push({ path: u.pathname, method: init.method ?? 'GET', body: init.body, auth: init.headers?.authorization });
    const ok = d => ({ ok: true, status: 200, json: async () => d });
    if (u.href === SA.token_uri) {
      const a = new URLSearchParams(init.body).get('assertion').split('.');
      assert.ok(createVerify('RSA-SHA256').update(`${a[0]}.${a[1]}`).verify(publicKey, Buffer.from(a[2], 'base64url')), 'JWT 서명이 맞아야 함');
      const claims = JSON.parse(Buffer.from(a[1], 'base64url'));
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/androidpublisher');
      return ok({ access_token: 'ya29.test', expires_in: 3600 });
    }
    assert.equal(init.headers.authorization, 'Bearer ya29.test');
    let m = /\/applications\/([^/]+)\/purchases\/subscriptionsv2\/tokens\/([^/:]+)(:cancel)?$/.exec(u.pathname);
    if (m) {
      assert.equal(decodeURIComponent(m[1]), PKG);
      const sub = subs[decodeURIComponent(m[2])];
      if (!sub) return { ok: false, status: 404, json: async () => ({}) };
      if (m[3]) { sub.lineItems[0].autoRenewingPlan.autoRenewEnabled = false; sub.subscriptionState = 'SUBSCRIPTION_STATE_CANCELED'; return ok({}); }
      return ok(structuredClone(sub));
    }
    m = /\/purchases\/subscriptions\/([^/]+)\/tokens\/([^/:]+):acknowledge$/.exec(u.pathname);
    if (m) { subs[decodeURIComponent(m[2])].acknowledgementState = 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED'; assert.ok(JSON.parse(init.body).externalAccountIds.obfuscatedAccountId.length <= 64); return { ok: true, status: 204, json: async () => ({}) }; }
    throw new Error(`unexpected ${u.href}`);
  };
  const buy = (token, productId, { state = 'SUBSCRIPTION_STATE_ACTIVE', expiry, linked } = {}) => {
    subs[token] = { subscriptionState: state, acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING', linkedPurchaseToken: linked, lineItems: [{ productId, expiryTime: expiry ?? '2027-01-01T03:00:00Z', autoRenewingPlan: { autoRenewEnabled: true }, latestSuccessfulOrderId: `GPA.000${Object.keys(subs).length}` }] };
  };
  return { fetch, subs, calls, buy };
}

function setup({ mode = 'play', fetch, rtdnToken = 'rtdn-secret' } = {}) {
  let t = T0;
  const store = memoryStore();
  const users = createUsers(store);
  const plans = createPlans(store, users, { now: () => t });
  const billing = createBilling({ store, plans, mode, play: { packageName: PKG, serviceAccount: SA, rtdnToken }, secret: 's', fetch, now: () => t, log: { error() {} } });
  return { plans, billing, store, advance: days => { t += days * DAY; }, now: () => t };
}
const push = (n, messageId = String(Math.random())) => JSON.stringify({ message: { data: Buffer.from(JSON.stringify({ version: '1.0', packageName: PKG, eventTimeMillis: String(T0), ...n })).toString('base64'), messageId }, subscription: 'projects/p/subscriptions/s' });

test('플랜: 상태별로 유료 여부와 끝나는 날을 계산한다', () => {
  const now = T0;
  assert.equal(effectivePlan(null, now).paid, false);
  assert.equal(effectivePlan({ status: 'active', periodEnd: '2026-12-31T00:00:00Z' }, now).paid, true);
  assert.equal(effectivePlan({ status: 'canceled', periodEnd: new Date(now + DAY).toISOString() }, now).paid, true);
  assert.equal(effectivePlan({ status: 'canceled', periodEnd: new Date(now - 1).toISOString() }, now).paid, false);
  assert.equal(effectivePlan({ status: 'past_due', pastDueSince: new Date(now - 2 * DAY).toISOString() }, now).paid, true);
  assert.equal(effectivePlan({ status: 'past_due', pastDueSince: new Date(now - 3 * DAY).toISOString() }, now).paid, false);
  // 다음 결제일: 같은 날짜의 다음 달, 없는 날은 그달 마지막 날
  assert.equal(addPeriod('2026-01-31T03:00:00.000Z', 'month'), '2026-02-28T03:00:00.000Z');
  assert.equal(addPeriod('2026-12-01T03:00:00.000Z', 'month'), '2027-01-01T03:00:00.000Z');
  assert.equal(addPeriod('2028-02-29T00:00:00.000Z', 'year'), '2029-02-28T00:00:00.000Z');
});

test('플랜: 운영자와 로컬은 항상 유료, 대화 한도는 무료 10·유료 50', async () => {
  const { plans } = setup();
  assert.equal(await plans.isPaid('owner'), true);
  assert.equal(await plans.isPaid('local'), true);
  assert.equal(await plans.aiLimit('u1'), AI_LIMITS.free);
  await plans.set('u1', { status: 'active', period: 'month', periodEnd: '2027-01-01T00:00:00Z' });
  assert.equal(await plans.aiLimit('u1'), AI_LIMITS.paid);
  assert.deepEqual(AI_LIMITS, { free: 10, paid: 50 });
});

test('결제 모드: 패키지와 서비스 계정이 있으면 play, 가짜는 운영 배포에서 꺼진다', () => {
  assert.equal(billingMode({ play: { packageName: PKG, serviceAccount: SA } }), 'play');
  assert.equal(billingMode({ play: { packageName: PKG, serviceAccount: null } }), 'off');
  assert.equal(billingMode({ fake: true, production: false }), 'fake');
  assert.equal(billingMode({ fake: true, production: true }), 'off');
  assert.equal(billingMode({}), 'off');
  // 서비스 계정 키: JSON 그대로나 base64 둘 다
  assert.equal(parseServiceAccount(JSON.stringify(SA)).client_email, SA.client_email);
  assert.equal(parseServiceAccount(Buffer.from(JSON.stringify(SA)).toString('base64')).client_email, SA.client_email);
  assert.equal(parseServiceAccount('nope'), null);
});

test('플레이 상태 → 플랜: 유예 기간은 유료, 보류·만료·대기는 무료', () => {
  const sub = state => ({ subscriptionState: state, lineItems: [{ productId: 'ttemachim_month', expiryTime: '2027-01-01T00:00:00Z', autoRenewingPlan: { autoRenewEnabled: true } }] });
  assert.equal(planFromPlay(sub('SUBSCRIPTION_STATE_ACTIVE')).status, 'active');
  assert.equal(planFromPlay(sub('SUBSCRIPTION_STATE_IN_GRACE_PERIOD')).status, 'active');
  assert.equal(planFromPlay(sub('SUBSCRIPTION_STATE_CANCELED')).status, 'canceled');
  for (const s of ['SUBSCRIPTION_STATE_ON_HOLD', 'SUBSCRIPTION_STATE_PAUSED', 'SUBSCRIPTION_STATE_EXPIRED', 'SUBSCRIPTION_STATE_PENDING']) assert.equal(planFromPlay(sub(s)).status, 'free', s);
});

test('플레이: 앱에서 받은 토큰을 구글에 확인하고 승인한 뒤 유료로, 토큰은 암호화해 저장', async () => {
  const g = fakeGoogle();
  const { billing, plans, store } = setup({ fetch: g.fetch });
  g.buy('tok-1', DEFAULT_PRODUCTS.month);
  const v = await billing.verify('u1', { purchaseToken: 'tok-1', productId: DEFAULT_PRODUCTS.month });
  assert.equal(v.status, 'active');
  assert.equal(v.paid, true);
  assert.equal(v.period, 'month');
  assert.equal(v.periodEnd, '2027-01-01T03:00:00Z');
  assert.equal(g.subs['tok-1'].acknowledgementState, 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED');
  const raw = JSON.stringify(await plans.raw('u1'));
  assert.doesNotMatch(raw, /tok-1/);
  assert.doesNotMatch(JSON.stringify(v), /tok-1|token/);
  assert.deepEqual(await store.get('billing:subs'), ['u1']);
  // 서비스 계정 토큰은 한 번만 받아 다시 씁니다
  await billing.verify('u1', { purchaseToken: 'tok-1' });
  assert.equal(g.calls.filter(c => c.path === '/token').length, 1);
  assert.equal(g.calls.filter(c => c.path.endsWith(':acknowledge')).length, 1);
});

test('플레이: 다른 계정의 구독 토큰은 가져갈 수 없고, 남의 상품·없는 토큰은 거절', async () => {
  const g = fakeGoogle();
  const { billing } = setup({ fetch: g.fetch });
  g.buy('tok-1', DEFAULT_PRODUCTS.year);
  await billing.verify('u1', { purchaseToken: 'tok-1' });
  await assert.rejects(billing.verify('u2', { purchaseToken: 'tok-1' }), e => e.status === 409);
  await assert.rejects(billing.verify('u2', { purchaseToken: 'tok-x' }), e => e.status === 400);
  g.buy('tok-2', 'other_app_coins');
  await assert.rejects(billing.verify('u2', { purchaseToken: 'tok-2' }), /구독 상품이 아니에요/);
  await assert.rejects(billing.verify('u2', { purchaseToken: 'tok-1', productId: 'other' }), /구독 상품이 아니에요/);
});

test('실시간 알림: 비밀값 확인, 구글에 다시 물어 해지·만료를 반영, 같은 메시지는 한 번만', async () => {
  const g = fakeGoogle();
  const { billing, plans } = setup({ fetch: g.fetch });
  g.buy('tok-1', DEFAULT_PRODUCTS.month);
  await billing.verify('u1', { purchaseToken: 'tok-1' });
  const n = { subscriptionNotification: { version: '1.0', notificationType: 3, purchaseToken: 'tok-1' } };
  assert.equal((await billing.rtdn(push(n), 'wrong')).status, 401);
  assert.equal((await billing.rtdn('not json', 'rtdn-secret')).status, 400);
  // 사용자가 구글 플레이에서 해지 → 기간 끝까지 유료
  g.subs['tok-1'].subscriptionState = 'SUBSCRIPTION_STATE_CANCELED';
  assert.equal((await billing.rtdn(push(n, 'm1'), 'rtdn-secret')).status, 200);
  assert.equal((await plans.get('u1')).status, 'canceled');
  assert.equal(await plans.isPaid('u1'), true);
  // 만료
  g.subs['tok-1'].subscriptionState = 'SUBSCRIPTION_STATE_EXPIRED';
  const before = g.calls.length;
  await billing.rtdn(push(n, 'm1'), 'rtdn-secret'); // 같은 메시지 → 다시 묻지 않음
  assert.equal(g.calls.length, before);
  await billing.rtdn(push({ subscriptionNotification: { notificationType: 13, purchaseToken: 'tok-1' } }, 'm2'), 'rtdn-secret');
  assert.equal(await plans.isPaid('u1'), false);
  // 모르는 토큰 알림은 조용히 넘김(앱이 확인을 보내면 그때 묶음), 다른 앱 알림도 무시
  g.buy('tok-new', DEFAULT_PRODUCTS.month);
  assert.equal((await billing.rtdn(push({ subscriptionNotification: { notificationType: 4, purchaseToken: 'tok-new' } }, 'm3'), 'rtdn-secret')).status, 200);
  assert.equal((await billing.rtdn(JSON.stringify({ message: { data: Buffer.from(JSON.stringify({ packageName: 'other.app', testNotification: { version: '1.0' } })).toString('base64'), messageId: 'm4' } }), 'rtdn-secret')).status, 200);
});

test('실시간 알림: 월→연 바꾸기(새 토큰 + linkedPurchaseToken)는 같은 사람에게 이어 붙인다', async () => {
  const g = fakeGoogle();
  const { billing, plans } = setup({ fetch: g.fetch });
  g.buy('tok-m', DEFAULT_PRODUCTS.month);
  await billing.verify('u1', { purchaseToken: 'tok-m' });
  g.subs['tok-m'].subscriptionState = 'SUBSCRIPTION_STATE_EXPIRED';
  g.buy('tok-y', DEFAULT_PRODUCTS.year, { linked: 'tok-m', expiry: '2027-12-01T03:00:00Z' });
  await billing.rtdn(push({ subscriptionNotification: { notificationType: 4, purchaseToken: 'tok-y' } }), 'rtdn-secret');
  const v = await billing.view('u1');
  assert.equal(v.period, 'year');
  assert.equal(v.status, 'active');
  assert.equal(g.subs['tok-y'].acknowledgementState, 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED');
  assert.equal(await plans.isPaid('u1'), true);
});

test('환불(voided) 알림이 오면 다시 물어 무료로', async () => {
  const g = fakeGoogle();
  const { billing, plans } = setup({ fetch: g.fetch });
  g.buy('tok-1', DEFAULT_PRODUCTS.month);
  await billing.verify('u1', { purchaseToken: 'tok-1' });
  g.subs['tok-1'].subscriptionState = 'SUBSCRIPTION_STATE_EXPIRED';
  await billing.rtdn(push({ voidedPurchaseNotification: { purchaseToken: 'tok-1', orderId: 'GPA.1', productType: 1, refundType: 1 } }), 'rtdn-secret');
  assert.equal(await plans.isPaid('u1'), false);
});

test('매일 크론: 기간이 지난 구독만 다시 물어 갱신·만료를 반영', async () => {
  const g = fakeGoogle();
  const { billing, plans, advance } = setup({ fetch: g.fetch });
  g.buy('tok-1', DEFAULT_PRODUCTS.month, { expiry: '2026-12-10T03:00:00Z' });
  await billing.verify('u1', { purchaseToken: 'tok-1' });
  assert.deepEqual(await billing.runDaily(), { checked: 0, ended: 0, failed: 0 });
  advance(10);
  g.subs['tok-1'].lineItems[0].expiryTime = '2027-01-10T03:00:00Z'; // 알림을 놓친 갱신
  assert.deepEqual(await billing.runDaily(), { checked: 1, ended: 0, failed: 0 });
  assert.equal((await billing.view('u1')).periodEnd, '2027-01-10T03:00:00Z');
  advance(40);
  g.subs['tok-1'].subscriptionState = 'SUBSCRIPTION_STATE_EXPIRED';
  assert.deepEqual(await billing.runDaily(), { checked: 1, ended: 1, failed: 0 });
  assert.equal(await plans.isPaid('u1'), false);
  assert.deepEqual(await billing.runDaily(), { checked: 0, ended: 0, failed: 0 });
});

test('탈퇴: 다음 결제를 멈추고(개발자 해지) 토큰 연결을 지운다', async () => {
  const g = fakeGoogle();
  const { billing, store } = setup({ fetch: g.fetch });
  g.buy('tok-1', DEFAULT_PRODUCTS.month);
  await billing.verify('u1', { purchaseToken: 'tok-1' });
  await billing.forget('u1');
  const cancel = g.calls.find(c => c.path.endsWith(':cancel'));
  assert.equal(JSON.parse(cancel.body).cancellationContext.cancellationType, 'DEVELOPER_REQUESTED_STOP_PAYMENTS');
  assert.deepEqual(await store.get('billing:subs'), []);
  // 같은 구글 구독을 새 계정이 이어 받을 수 있다(예전 계정은 지워짐)
  g.subs['tok-1'].subscriptionState = 'SUBSCRIPTION_STATE_CANCELED';
  assert.equal((await billing.verify('u2', { purchaseToken: 'tok-1' })).status, 'canceled');
});

test('꺼진 모드에서는 확인을 받지 않는다', async () => {
  const { billing } = setup({ mode: 'off' });
  await assert.rejects(billing.verify('u1', { purchaseToken: 't' }), e => e.status === 503);
  assert.equal((await billing.view('u1')).mode, 'off');
});
