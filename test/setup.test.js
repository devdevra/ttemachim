import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';

test('처음 쓰는 사람 안내: /api/state의 setup이 생일·캘린더·알림 단계를 알려 줌', async () => {
  const app = await createApp({ today: () => '2026-12-01' });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const setup = async () => (await (await fetch(`${base}/api/state`)).json()).setup;
  try {
    assert.deepEqual(await setup(), { birth: false, calendar: false, push: false });
    await app.users.write('local', 'profile', { date: '1990-05-15', time: null, gender: null, dayRollover: 'midnight', consentAt: '2026-12-01T00:00:00Z', calendar: 'solar', clock: 'civil' });
    await app.users.write('local', 'calendars', { feeds: [{ id: 'cal_1' }] });
    await app.users.write('local', 'push', { settings: {}, subs: [{ id: 'd1' }] });
    assert.deepEqual(await setup(), { birth: true, calendar: true, push: true });
  } finally { srv.close(); }
});
