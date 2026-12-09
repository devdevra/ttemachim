// 사용 숫자: 개수만 세고, 하루 한 번 세기·재방문·비율·운영자만 보기.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';
import { createMetrics, METRICS, CLIENT_METRICS, metricsPage } from '../server/metrics.js';
import { memoryStore } from '../server/store.js';

const D = '2026-12-02';
const at = (hm, date = D) => Date.parse(`${date}T${hm}:00+09:00`);

test('재방문: 지난 방문이 1~7일 전이면 셈, 같은 날 두 번은 한 번, 8일 뒤는 안 셈', async () => {
  const store = memoryStore();
  let day = '2026-12-01';
  const m = createMetrics({ store, today: () => day });
  await m.visit('a'); await m.visit('a');
  day = '2026-12-03'; await m.visit('a');
  day = '2026-12-11'; await m.visit('a');
  const t = await m.table(11);
  const row = d => t.rows.find(r => r.date === d);
  assert.equal(row('2026-12-01').active, 1);
  assert.equal(row('2026-12-03').return7, 1);
  assert.equal(row('2026-12-11').active, 1);
  assert.equal(row('2026-12-11').return7, 0);
  assert.equal(t.rates.find(r => r.label === '7일 안 재방문').pct, 33);
});

test('하루 한 번 세기는 사람·태그마다, 저장되는 건 개수와 표시뿐', async () => {
  const store = memoryStore();
  const m = createMetrics({ store, today: () => D });
  await m.once('a', 'why_open'); await m.once('a', 'why_open'); await m.once('b', 'why_open');
  await m.once('a', 'after_ask', 'e1'); await m.once('a', 'after_ask', 'e1'); await m.once('a', 'after_ask', 'e2');
  await m.bump('not_a_metric');
  const t = await m.table(1);
  assert.equal(t.rows[0].why_open, 2);
  assert.equal(t.rows[0].after_ask, 2);
  assert.deepEqual(Object.keys(t.rows[0]).sort(), ['date', ...Object.keys(METRICS)].sort());
});

test('확인 화면: 비율과 날짜 표, 스크립트 없음', () => {
  const t = { from: '2026-11-19', to: D, rows: [{ date: D, active: 3, return7: 1, why_open: 2 }], rates: [{ label: '7일 안 재방문', num: 1, den: 3, pct: 33 }] };
  const html = metricsPage(t, 14);
  assert.match(html, /사용 숫자/);
  assert.match(html, /33%/);
  assert.match(html, /12\/2/);
  assert.doesNotMatch(html, /<script/);
});

test('API: 오늘 탭·한 가지·미팅 후 기록·화면 숫자를 세고, 운영자만 본다', async () => {
  let now = at('08:00');
  const app = await createApp({ today: () => D, clock: () => now });
  const ctx = await app.openUser('local');
  ctx.schedule.approve(ctx.schedule.propose({ title: '단가 협상', durationMinutes: 60, options: [{ start: `${D}T14:00:00+09:00`, reason: 't' }] }).id, 0);
  await ctx.persist();
  const evId = ctx.schedule.snapshot().events.at(-1).id;
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const get = async p => (await fetch(base + p)).json();
  try {
    await post('/api/profile', { date: '1990-05-15', time: '10:30', gender: 'male', consent: true });
    await get('/api/story'); await get('/api/story'); // 같은 날 두 번 열어도 active 1
    await post('/api/acts', { date: D, answer: 'skip' });
    await post('/api/acts', { date: D, answer: 'done' }); // 고쳐 답해도 응답은 1, 했어요 1
    now = at('15:30'); // 미팅 후 장면
    await get('/api/story'); await get('/api/story');
    await post(`/api/events/${evId}/notes`, { after: '단가는 다음 주에 다시' });
    await post(`/api/events/${evId}/notes`, { after: '고쳐 씀' }); // 이미 있던 기록을 고친 건 안 셈
    assert.equal((await post('/api/metric', { name: 'why_open' })).status, 200);
    await post('/api/metric', { name: 'why_open' });
    await post('/api/metric', { name: 'next_click' });
    assert.equal((await post('/api/metric', { name: 'active' })).status, 400); // 화면에서 보낼 수 없는 이름
    const t = await get('/api/admin/metrics?days=1');
    assert.deepEqual(
      { active: t.rows[0].active, act_shown: t.rows[0].act_shown, act_answer: t.rows[0].act_answer, act_done: t.rows[0].act_done, after_ask: t.rows[0].after_ask, after_saved: t.rows[0].after_saved, why_open: t.rows[0].why_open, next_click: t.rows[0].next_click },
      { active: 1, act_shown: 1, act_answer: 1, act_done: 1, after_ask: 1, after_saved: 1, why_open: 1, next_click: 1 }
    );
    const page = await fetch(`${base}/admin/metrics`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /한 가지 응답률/);
  } finally { await new Promise(r => srv.close(r)); }
});

test('운영자가 아니면 숫자 화면과 API는 없는 주소', async () => {
  const app = await createApp({ publicUrl: 'http://127.0.0.1', ownerPassword: 'pw-test-1234', secret: 's'.repeat(32), social: {}, today: () => D, clock: () => at('08:00') });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const r = await fetch(`${base}/admin/metrics`, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.match(r.headers.get('location'), /\/login\?next=\/admin\/metrics/);
    assert.equal((await fetch(`${base}/api/admin/metrics`)).status, 401);
  } finally { await new Promise(r => srv.close(r)); }
  assert.ok(CLIENT_METRICS.has('why_open') && !CLIENT_METRICS.has('active'));
});
