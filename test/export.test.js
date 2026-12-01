import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { buildFeed, fold, icsText } from '../server/export.js';
import { parseIcs } from '../src/calendar/ics.js';
import { createApp } from '../server/app.js';

const birth = { date: '1990-05-15', time: '09:30', gender: 'male' };
const events = [
  { id: 'ev_1', title: '투자사 미팅, 2차; 최종', start: '2026-12-02T01:00:00Z', end: '2026-12-02T02:00:00Z', kind: 'negotiation' },
  { id: 'ext_1', title: 'A사 미팅', start: '2026-12-02T05:00:00Z', end: '2026-12-02T06:00:00Z', source: { feed: 'cal_1', name: '구글 캘린더' } },
  { id: 'ev_old', title: '지난달 일정', start: '2026-10-01T01:00:00Z', end: '2026-10-01T02:00:00Z' }
];

test('내보내기 본문: 표준 파서로 다시 읽히고, 가져온 일정은 다시 넣지 않고, 하루 조언 14일', () => {
  const text = buildFeed({ events, birth, today: '2026-12-01', now: Date.parse('2026-12-01T00:00:00Z') });
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.ok(text.endsWith('\r\n'));
  const r = parseIcs(text, { from: '2026-11-30T00:00:00Z', to: '2027-02-01T00:00:00Z' });
  assert.equal(r.name, '때마침');
  const mine = r.events.find(e => e.title === '투자사 미팅, 2차; 최종'); // 쉼표·세미콜론 이스케이프
  assert.ok(mine);
  assert.deepEqual([mine.start, mine.end, mine.busy], ['2026-12-02T01:00:00.000Z', '2026-12-02T02:00:00.000Z', true]);
  assert.ok(!r.events.some(e => e.title === 'A사 미팅'));
  assert.ok(!r.events.some(e => e.title === '지난달 일정'));
  const days = r.events.filter(e => e.title.startsWith('때마침 · 오늘의 색'));
  assert.equal(days.length, 14);
  assert.ok(days.every(d => d.allDay && d.busy === false));
  // 하루 조언 설명란에 그날 미팅(가져온 일정 포함) 한 줄
  assert.match(text.replace(/\r\n /g, ''), /DESCRIPTION:.*14:00 A사 미팅: /);
  // 생년월일이 없으면 하루 조언 없이 일정만
  const plain = parseIcs(buildFeed({ events, birth: null, today: '2026-12-01', now: 0 }), { from: '2026-11-30T00:00:00Z', to: '2027-02-01T00:00:00Z' });
  assert.deepEqual(plain.events.map(e => e.title), ['투자사 미팅, 2차; 최종']);
  assert.equal(icsText('a\\b;c,d\ne'), 'a\\\\b\\;c\\,d\\ne');
  assert.equal(fold('가'.repeat(40)).split('\r\n ').map(Buffer.byteLength).join(), '75,45');
});

test('내보내기 API: 동의 후 주소, 로그인 없이 구독, 다시 만들면 예전 주소 막힘, 끄기', async () => {
  const app = await createApp({ today: () => '2026-12-01', secret: 'z'.repeat(32) });
  await app.users.write('local', 'schedule', { events: [{ id: 'ev_1', title: '팀 점심', start: '2026-12-02T03:00:00Z', end: '2026-12-02T04:00:00Z' }], proposals: [] });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    assert.equal((await (await fetch(base + '/api/export')).json()).url, null);
    assert.equal((await post('/api/export', {})).status, 400); // 동의 없음
    const made = (await post('/api/export', { consent: true })).body;
    assert.match(made.url, /^http:\/\/127\.0\.0\.1:\d+\/cal\/[A-Za-z0-9_-]{43}\.ics$/);
    assert.equal((await post('/api/export', { consent: true })).body.url, made.url); // 두 번 눌러도 같은 주소
    const path = new URL(made.url).pathname;
    const feed = await fetch(base + path);
    assert.equal(feed.status, 200);
    assert.match(feed.headers.get('content-type'), /^text\/calendar/);
    assert.match(feed.headers.get('x-robots-tag'), /noindex/);
    assert.match(await feed.text(), /SUMMARY:팀 점심/);
    // 토큰은 저장소에 그대로 남지 않음
    assert.doesNotMatch(JSON.stringify(await app.users.read('local', 'export')), new RegExp(path.slice(5, 48)));
    assert.equal((await fetch(base + '/cal/' + 'A'.repeat(43) + '.ics')).status, 404);
    assert.equal((await fetch(base + '/cal/short.ics')).status, 404);
    const again = (await post('/api/export/reset', {})).body;
    assert.notEqual(again.url, made.url);
    assert.equal((await fetch(base + path)).status, 404);
    assert.equal((await fetch(base + new URL(again.url).pathname)).status, 200);
    assert.equal((await post('/api/export/delete', {})).body.url, null);
    assert.equal((await fetch(base + new URL(again.url).pathname)).status, 404);
  } finally { srv.close(); }
});
