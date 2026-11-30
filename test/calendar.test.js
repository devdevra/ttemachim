import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { parseIcs, zonedToUtc } from '../src/calendar/ics.js';
import { isPrivateIp, normalizeFeedUrl, fetchFeed, sourceLabel } from '../server/calendars.js';
import { createApp } from '../server/app.js';
import { createSchedule } from '../src/assistant/proposals.js';

const fx = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const WIN = { from: '2026-11-30T00:00:00+09:00', to: '2027-01-29T00:00:00+09:00' };

test('ics: 구글 내보내기 모양(VTIMEZONE, 반복+예외+빠진 날, 하루 종일, UTC, 취소, 한가함)', () => {
  const r = parseIcs(fx('google.ics'), WIN);
  assert.equal(r.name, '제이크 업무');
  const weekly = r.events.filter(e => e.extId.startsWith('weekly-1'));
  // 12/1, 12/8(14시로 옮김), 12/15 빠짐, 12/22, 12/29, 1/5 = COUNT 6에서 하나 빠진 5개
  assert.deepEqual(weekly.map(e => e.start), ['2026-12-01T01:00:00.000Z', '2026-12-08T05:00:00.000Z', '2026-12-22T01:00:00.000Z', '2026-12-29T01:00:00.000Z', '2027-01-05T01:00:00.000Z']);
  assert.equal(weekly[1].title, '주간 회의 (오후로 옮김)');
  assert.equal(weekly[1].extId, 'weekly-1@google.com|2026-12-08T01:00:00.000Z'); // 원래 회차 시각으로 묶음
  const xmas = r.events.find(e => e.title === '성탄절');
  assert.deepEqual([xmas.start, xmas.end, xmas.allDay, xmas.busy], ['2026-12-24T15:00:00.000Z', '2026-12-25T15:00:00.000Z', true, false]);
  assert.equal(r.events.find(e => e.title === 'A사 미팅').start, '2026-12-03T01:00:00.000Z');
  assert.equal(r.events.find(e => e.title.startsWith('저녁 운동')).busy, false);
  assert.ok(!r.events.some(e => e.title === '취소된 일정'));
  // 끝없는 매일 반복은 기간 안의 60번만
  assert.equal(r.events.filter(e => e.title === '아침 정리').length, 60);
  // 설명·장소는 남기지 않는다
  assert.doesNotMatch(JSON.stringify(r), /비밀 메모|본사 3층/);
  assert.deepEqual(Object.keys(r.events[0]).sort(), ['allDay', 'busy', 'end', 'extId', 'start', 'title']);
});

test('ics: 시간대 정의가 없으면 IANA 이름으로(서머타임 경계), 시간대가 없으면 한국 시간, DURATION', () => {
  const r = parseIcs(fx('no-vtimezone.ics'), { from: '2027-03-01T00:00:00Z', to: '2027-04-01T00:00:00Z' });
  const ny = r.events.filter(e => e.title === '뉴욕 콜').map(e => e.start);
  assert.deepEqual(ny, ['2027-03-10T14:00:00.000Z', '2027-03-17T13:00:00.000Z', '2027-03-24T13:00:00.000Z']); // 3/14부터 EDT
  assert.equal(r.events.find(e => e.title === '시간대 없는 일정').start, '2027-03-11T06:00:00.000Z');
  const d = r.events.find(e => e.title === '기간으로 적은 일정');
  assert.equal(Date.parse(d.end) - Date.parse(d.start), 90 * 60e3);
  assert.equal(zonedToUtc(2026, 12, 1, 9, 0, 0, 'No/Such_Zone'), Date.parse('2026-12-01T00:00:00Z')); // 모르는 이름은 한국 시간
});

test('ics: 깨진 파일과 개수 제한', () => {
  assert.throws(() => parseIcs('hello', WIN), /iCalendar/);
  assert.throws(() => parseIcs('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:zzz', WIN), /읽지 못했어요/);
  const r = parseIcs(fx('google.ics'), { ...WIN, max: 3 });
  assert.equal(r.events.length, 3);
  assert.equal(r.truncated, true);
});

test('캘린더 주소: https만, 내부망·특수 주소 차단', async () => {
  assert.throws(() => normalizeFeedUrl('https://calendar.google.com/calendar/u/0?cid=bmluYW5v'), /공유 링크/);
  assert.equal(normalizeFeedUrl('https://calendar.google.com/calendar/ical/a%40gmail.com/private-x/basic.ics').hostname, 'calendar.google.com');
  assert.equal(normalizeFeedUrl('webcal://p01-caldav.icloud.com/x').href, 'https://p01-caldav.icloud.com/x');
  for (const bad of ['http://calendar.google.com/x.ics', 'ftp://a/b', 'https://u:p@calendar.google.com/x', 'https://calendar.google.com:8443/x', 'not a url']) assert.throws(() => normalizeFeedUrl(bad), Error, bad);
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', 'nonsense']) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '142.250.196.110', '2404:6800:4004:80c::200e']) assert.equal(isPrivateIp(ip), false, ip);
  const lookup = async host => (host === 'evil.example' ? [{ address: '169.254.169.254' }] : [{ address: '142.250.196.110' }]);
  let calls = 0;
  const fetch = async url => { calls++; if (url.includes('/redirect')) return new Response(null, { status: 302, headers: { location: 'https://evil.example/meta' } }); return new Response('BEGIN:VCALENDAR\nEND:VCALENDAR'); };
  await assert.rejects(fetchFeed('https://evil.example/x', { fetch, lookup }), /연결할 수 없어요/);
  assert.equal(calls, 0); // 내부망이면 요청 자체를 하지 않는다
  await assert.rejects(fetchFeed('https://calendar.google.com/calendar/ical/redirect', { fetch, lookup }), /연결할 수 없어요/); // 리다이렉트도 다시 검사
  await assert.rejects(fetchFeed('https://calendar.google.com/calendar/ical/x', { fetch: async () => new Response('x'.repeat(10), { headers: { 'content-length': String(4e6) } }), lookup }), /3MB/);
  const nf = async () => new Response('Not Found', { status: 404 });
  await assert.rejects(fetchFeed('https://calendar.google.com/calendar/ical/a%40gmail.com/public/basic.ics', { fetch: nf, lookup }), /비공개 주소/); // 공개 주소를 넣은 경우
  await assert.rejects(fetchFeed('https://calendar.google.com/calendar/ical/a%40gmail.com/private-abc/basic.ics', { fetch: nf, lookup }), /열 수 없어요\(404\)/);
  const ok = await fetchFeed('webcal://calendar.google.com/calendar/ical/ok/basic.ics', { fetch, lookup });
  assert.equal(ok.host, 'calendar.google.com');
  assert.equal(sourceLabel(ok.host), '구글 캘린더');
});

test('일정: 가져온 일정은 겹침·빈 시간에서 한가함·하루 종일을 빼고, 고른 자리 성격은 다시 가져와도 남는다', () => {
  const s = createSchedule();
  s.replaceImported('cal_a', '구글 캘린더', [
    { extId: 'x|1', title: '성탄절', start: '2026-12-24T15:00:00.000Z', end: '2026-12-25T15:00:00.000Z', allDay: true, busy: false },
    { extId: 'y|1', title: 'A사 미팅', start: '2026-12-25T01:00:00.000Z', end: '2026-12-25T02:00:00.000Z', allDay: false, busy: true }
  ]);
  const p = s.propose({ title: '새 미팅', durationMinutes: 60, options: [{ start: '2026-12-25T10:30:00+09:00' }] });
  assert.deepEqual(p.options[0].conflicts, ['A사 미팅']);
  const id = s.snapshot().events.find(e => e.extId === 'y|1').id;
  s.setMeta(id, { kind: 'negotiation' }, { kinds: ['negotiation'], dresses: [] });
  s.replaceImported('cal_a', '구글 캘린더', [{ extId: 'y|1', title: 'A사 미팅(장소 변경)', start: '2026-12-25T01:00:00.000Z', end: '2026-12-25T02:00:00.000Z', allDay: false, busy: true }]);
  const e = s.snapshot().events.find(x => x.extId === 'y|1');
  assert.deepEqual([e.id, e.kind, e.title, e.source], [id, 'negotiation', 'A사 미팅(장소 변경)', { feed: 'cal_a', name: '구글 캘린더' }]);
  assert.equal(s.removeImported('cal_a'), 1);
  assert.equal(s.snapshot().events.length, 0);
});

test('캘린더 API: 주소 연결·파일 올리기·다시 가져오기·끊기, 주소는 암호화', async () => {
  let ics = fx('google.ics'), fetched = 0;
  const fakeFetch = async url => { if (url.startsWith('https://93.184.216.34/')) { fetched++; return new Response(ics); } throw new Error('unexpected ' + url); };
  const app = await createApp({ today: () => '2026-12-01', fetch: fakeFetch, secret: 'x'.repeat(32) });
  const srv = createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const SECRET_URL = 'https://93.184.216.34/calendar/ical/private-abc123/basic.ics';
  try {
    assert.equal((await post('/api/calendars', { url: SECRET_URL })).status, 400); // 동의 없음
    assert.equal((await post('/api/calendars', { url: 'https://127.0.0.1/x.ics', consent: true })).status, 400);
    ics = '<html>login</html>';
    const notIcs = await post('/api/calendars', { url: 'https://93.184.216.34/page', consent: true });
    assert.deepEqual([notIcs.status, /iCalendar/.test(notIcs.body.error)], [400, true]); // 500이 아니라 안내 문구
    ics = fx('google.ics'); fetched = 0;
    const add = await post('/api/calendars', { url: SECRET_URL, consent: true });
    assert.equal(add.status, 200);
    assert.equal(add.body.name, '제이크 업무');
    assert.equal(add.body.host, '93.184.216.34');
    assert.ok(add.body.count > 60);
    assert.equal((await post('/api/calendars', { url: SECRET_URL, consent: true })).body.error, '이미 연결한 캘린더예요.');
    // 비공개 주소는 저장소·API 어디에도 그대로 보이지 않는다
    const listed = await (await fetch(base + '/api/calendars')).json();
    assert.doesNotMatch(JSON.stringify(listed), /private-abc123/);
    const ctx = await app.openUser('local');
    assert.doesNotMatch(JSON.stringify(await app.users.read('local', 'calendars')), /private-abc123/);
    // 오늘 화면 상태에 출처와 함께
    const state = await (await fetch(base + '/api/state')).json();
    const ev = state.events.find(e => e.title === 'A사 미팅');
    assert.deepEqual(ev.source, { feed: add.body.id, name: '93.184.216.34' });
    // 10분 안에 다시 가져오기는 막고, 1시간 안에는 자동으로 다시 가져오지 않는다
    assert.equal((await post(`/api/calendars/${add.body.id}/sync`, {})).status, 429);
    assert.equal((await post('/api/calendars/sync-stale', {})).body.synced, 0);
    assert.equal(fetched, 1);
    // 파일 올리기
    const file = await post('/api/calendars/file', { text: fx('no-vtimezone.ics'), name: '팀 일정.ics', consent: true });
    assert.equal(file.status, 200);
    assert.equal(file.body.source, '팀 일정');
    assert.equal((await post('/api/calendars/file', { text: 'nope', name: 'x.ics', consent: true })).status, 400);
    // 끊으면 가져온 일정도 지운다
    assert.equal((await post(`/api/calendars/${add.body.id}/delete`, {})).status, 200);
    const after = await (await fetch(base + '/api/state')).json();
    assert.ok(!after.events.some(e => e.source?.feed === add.body.id));
    assert.equal((await (await fetch(base + '/api/calendars')).json()).feeds.length, 1);
    void ctx;
  } finally { srv.close(); }
});
