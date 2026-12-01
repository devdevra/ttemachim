import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { memoryStore } from '../server/store.js';
import { createUsers } from '../server/users.js';
import { createPlans, effectivePlan, addPeriod, AI_LIMITS } from '../server/plans.js';
import { createBilling, billingMode } from '../server/billing.js';

const DAY = 864e5;
const T0 = Date.parse('2026-12-01T03:00:00Z');

function setup({ mode = 'fake', fetch, webhookSecret } = {}) {
  let t = T0;
  const store = memoryStore();
  const users = createUsers(store);
  const plans = createPlans(store, users, { now: () => t });
  const billing = createBilling({ store, plans, mode, toss: { clientKey: 'test_ck_x', secretKey: 'test_sk_x', webhookSecret }, secret: 's', fetch, now: () => t, log: { error() {} } });
  return { plans, billing, store, advance: days => { t += days * DAY; }, now: () => t };
}

/** 토스페이먼츠 흉내: 빌링키 발급과 승인. fail=true면 승인 거절. */
function fakeToss() {
  const calls = []; let fail = false;
  const fetch = async (url, init) => {
    const path = new URL(url).pathname, body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, method: init.method, body, auth: init.headers.authorization });
    const ok = data => ({ ok: true, status: 200, json: async () => data });
    if (path === '/v1/billing/authorizations/issue') return ok({ billingKey: 'bk_real_123', customerKey: body.customerKey, card: { issuerCode: '61', number: '43301234****123*', cardType: '신용' } });
    if (init.method === 'DELETE') return { ok: true, status: 200, json: async () => ({}) };
    if (path.startsWith('/v1/billing/')) return fail ? { ok: false, status: 403, json: async () => ({ code: 'REJECT_CARD_PAYMENT', message: '한도초과 혹은 잔액부족' }) } : ok({ paymentKey: `pk_${calls.length}`, approvedAt: new Date().toISOString(), status: 'DONE' });
    throw new Error(`unexpected ${path}`);
  };
  return { fetch, calls, setFail: v => { fail = v; } };
}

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

test('결제 모드: 키가 있으면 toss, 가짜는 운영 배포에서 꺼진다', () => {
  assert.equal(billingMode({ toss: { clientKey: 'a', secretKey: 'b' } }), 'toss');
  assert.equal(billingMode({ fake: true, production: false }), 'fake');
  assert.equal(billingMode({ fake: true, production: true }), 'off');
  assert.equal(billingMode({}), 'off');
});

test('토스: 카드 등록 → 빌링키 발급 → 첫 결제, 빌링키는 암호화해 저장', async () => {
  const toss = fakeToss();
  const { billing, plans, store } = setup({ mode: 'toss', fetch: toss.fetch });
  const s = await billing.start('u1', 'month');
  assert.equal(s.clientKey, 'test_ck_x');
  assert.match(s.customerKey, /^tmc_[\w-]{22,}$/);
  assert.equal(s.amount, 5900);
  // 다른 고객 키로는 확인할 수 없다
  await assert.rejects(billing.confirm('u1', { authKey: 'a', customerKey: 'tmc_other' }), /구독 요청/);
  const v = await billing.confirm('u1', { authKey: 'auth_1', customerKey: s.customerKey });
  assert.equal(v.status, 'active');
  assert.equal(v.periodEnd, '2027-01-01T03:00:00.000Z');
  assert.deepEqual(v.card, { issuerCode: '61', last4: null, type: '신용' });
  const charge = toss.calls.find(c => c.path === '/v1/billing/bk_real_123');
  assert.deepEqual(charge.body, { amount: 5900, customerKey: s.customerKey, orderId: 'tm-u1-2026-12-01', orderName: '때마침 유료 플랜 1개월' });
  assert.equal(charge.auth, `Basic ${Buffer.from('test_sk_x:').toString('base64')}`);
  assert.doesNotMatch(JSON.stringify(await store.get(plans.key('u1'))), /bk_real_123/);
  assert.equal((await billing.view('u1')).customerKey, undefined);
  // 이미 유료면 다시 시작할 수 없다
  await assert.rejects(billing.start('u1', 'year'), /이미 유료/);
});

test('토스: 첫 결제가 실패하면 빌링키를 지우고 무료로 남는다', async () => {
  const toss = fakeToss(); toss.setFail(true);
  const { billing, plans } = setup({ mode: 'toss', fetch: toss.fetch });
  const s = await billing.start('u1', 'month');
  await assert.rejects(billing.confirm('u1', { authKey: 'a', customerKey: s.customerKey }), /첫 결제가 되지 않았어요/);
  assert.equal((await plans.get('u1')).paid, false);
  assert.ok(toss.calls.some(c => c.method === 'DELETE'));
});

test('매일 크론: 결제일에만 결제하고, 실패하면 3일 유예 뒤 무료', async () => {
  const toss = fakeToss();
  const { billing, plans, advance } = setup({ mode: 'toss', fetch: toss.fetch });
  const s = await billing.start('u1', 'month');
  await billing.confirm('u1', { authKey: 'a', customerKey: s.customerKey });
  const charges = () => toss.calls.filter(c => c.method === 'POST' && c.path === '/v1/billing/bk_real_123').length;
  advance(10);
  assert.deepEqual(await billing.runDaily(), { charged: 0, failed: 0, ended: 0 });
  advance(21); // 2027-01-01
  assert.equal((await billing.runDaily()).charged, 1);
  assert.equal(charges(), 2);
  assert.equal((await plans.raw('u1')).periodEnd, '2027-02-01T03:00:00.000Z');
  assert.equal((await billing.runDaily()).charged, 0); // 같은 날 두 번 돌아도 한 번만
  advance(31); toss.setFail(true); // 2027-02-01 실패
  assert.equal((await billing.runDaily()).failed, 1);
  assert.equal((await plans.get('u1')).status, 'past_due');
  assert.equal((await plans.get('u1')).paid, true);
  advance(1); await billing.runDaily(); advance(1); await billing.runDaily();
  assert.equal((await plans.get('u1')).paid, true);
  advance(1);
  assert.equal((await billing.runDaily()).ended, 1);
  assert.equal((await plans.get('u1')).paid, false);
  assert.ok(toss.calls.some(c => c.method === 'DELETE'));
});

test('매일 크론: 유예 중 결제가 되면 다시 active', async () => {
  const toss = fakeToss();
  const { billing, plans, advance } = setup({ mode: 'toss', fetch: toss.fetch });
  const s = await billing.start('u1', 'month');
  await billing.confirm('u1', { authKey: 'a', customerKey: s.customerKey });
  advance(31); toss.setFail(true); await billing.runDaily();
  toss.setFail(false); advance(1);
  assert.equal((await billing.runDaily()).charged, 1);
  const raw = await plans.raw('u1');
  assert.equal(raw.status, 'active');
  assert.equal(raw.pastDueSince, undefined);
});

test('해지: 기간 끝까지 쓰고 그 뒤 무료, 기간 안에는 해지 취소 가능', async () => {
  const { billing, plans, advance } = setup();
  await billing.start('u1', 'year');
  assert.equal((await billing.cancel('u1')).status, 'canceled');
  assert.equal((await plans.get('u1')).paid, true);
  assert.equal((await billing.resume('u1')).status, 'active');
  await billing.cancel('u1');
  advance(366);
  assert.equal((await plans.get('u1')).paid, false);
  assert.equal((await billing.runDaily()).ended, 1);
  await assert.rejects(billing.resume('u1'), /새로 구독/);
  // 다시 구독할 수 있다
  assert.equal((await billing.start('u1', 'month')).status, 'active');
});

test('웹훅: 서명이 맞고 5분 안이어야 받고, BILLING_DELETED면 다음 결제를 멈춘다', async () => {
  const toss = fakeToss();
  const { billing, plans, now } = setup({ mode: 'toss', fetch: toss.fetch, webhookSecret: 'whsec' });
  const s = await billing.start('u1', 'month');
  await billing.confirm('u1', { authKey: 'a', customerKey: s.customerKey });
  const raw = JSON.stringify({ eventType: 'BILLING_DELETED', createdAt: '2026-12-01T12:00:00', data: { billingKey: 'bk_real_123', reason: null } });
  const at = new Date(now()).toISOString();
  const sig = createHmac('sha256', 'whsec').update(`${raw}:${at}`).digest('base64');
  const h = (signature, time = at) => ({ 'tosspayments-webhook-signature': signature, 'tosspayments-webhook-transmission-time': time });
  assert.equal((await billing.webhook(raw, h('v1:AAAA'))).status, 401);
  assert.equal((await billing.webhook(raw, h(`v1:${sig}`, new Date(now() - 6 * 60e3).toISOString()))).status, 400);
  assert.equal((await billing.webhook(raw, h(`v1:AAAA,v1:${sig}`))).status, 200);
  const rec = await plans.raw('u1');
  assert.equal(rec.status, 'canceled');
  assert.equal(rec.billingKey, undefined);
  assert.equal((await plans.get('u1')).paid, true); // 이번 기간 끝까지는 유료
});
