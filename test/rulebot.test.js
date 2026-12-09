// 기본 마침이(무료, 모델 없음): 한국어 문장에서 의도·날짜·시각·길이·제목을 읽고, 바꾸는 일은 확인 카드로만.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, ruleTurn, findTime, findDuration } from '../src/assistant/rulebot.js';
import { createSchedule } from '../src/assistant/proposals.js';
import { eventsBlock } from '../src/assistant/blocks.js';

const today = '2026-12-08'; // 화요일
const now = Date.parse('2026-12-08T09:00:00+09:00');

test('의도·날짜·시각·길이·제목 읽기', () => {
  const cases = [
    ['오늘 일정', { intent: 'list' }],
    ['이번 주 일정 보여줘', { intent: 'list' }],
    ['다음 일정', { intent: 'next' }],
    ['내일 오후 3시 김대표 미팅 추가해줘', { intent: 'create', title: '김대표 미팅', date: '2026-12-09', time: 900, duration: 60 }],
    ['금요일 10시 반 치과 30분', { intent: 'create', title: '치과', date: '2026-12-11', time: 630, duration: 30 }],
    ['12/12 14:00 팀 회의 2시간 추가', { intent: 'create', title: '팀 회의', date: '2026-12-12', time: 840, duration: 120 }],
    ['다음 주 수요일 오전 10시 30분 치과 30분 동안 잡아줘', { intent: 'create', title: '치과', date: '2026-12-16', time: 630, duration: 30 }],
    ['내일 3시에 치과 예약 잡아줘', { intent: 'create', title: '치과 예약', time: 900 }],
    ['점심 약속 추가', { intent: 'create', title: '점심 약속', time: null }],
    ['세 시 반 미팅 넣어줘', { intent: 'create', title: '미팅', time: 930 }],
    ['1시간 30분 운동 내일 7시 추가', { intent: 'create', title: '운동', time: 1140, duration: 90 }],
    ['김대표 미팅 4시로 옮겨줘', { intent: 'move', query: '김대표 미팅', time: 960, date: null }],
    ['치과 모레로 미뤄줘', { intent: 'move', query: '치과', date: '2026-12-10', time: null }],
    ['내일 치과 모레 2시로 옮겨', { intent: 'move', query: '치과', date: '2026-12-10', time: 840 }],
    ['치과 1시간으로 바꿔줘', { intent: 'move', query: '치과', duration: 60 }],
    ['팀 회의 제목 주간 회의로 바꿔줘', { intent: 'update', query: '팀 회의', title: '주간 회의' }],
    ['치과 일정 지워줘', { intent: 'delete', query: '치과' }],
    ['내일 팀 회의 취소', { intent: 'delete', query: '팀 회의' }],
    ['마침이는 뭐 할 수 있어?', { intent: 'help' }],
    ['다음 미팅 뭐 입고 가지?', { intent: 'smart' }],
    ['안녕', { intent: 'unknown' }],
    ['요즘 죽고 싶어', { intent: 'crisis' }]
  ];
  for (const [text, want] of cases) {
    const got = parse(text, { today });
    for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, `${text} → ${k}`);
  }
});

test('시각: 오전·오후 없는 1~7시는 오후, "1시간"은 시각이 아님', () => {
  assert.equal(findTime('3시').minutes, 900);
  assert.equal(findTime('9시').minutes, 540);
  assert.equal(findTime('오전 12시').minutes, 0);
  assert.equal(findTime('저녁 7시 반').minutes, 1170);
  assert.equal(findTime('1시간 회의'), null);
  assert.equal(findDuration('2시간 반').minutes, 150);
});

test('넣기: 확인 카드만 만들고 일정은 바꾸지 않음, 겹침 표시, 시각이 없으면 묻고 다음 말로 이어감', () => {
  const s = createSchedule({ events: [{ id: 'e1', title: '팀 회의', start: '2026-12-09T06:00:00.000Z', end: '2026-12-09T07:00:00.000Z' }] });
  const r = ruleTurn({ text: '내일 오후 3시 김대표 미팅 추가', schedule: s, today, now, eventsBlock });
  assert.equal(r.draft.action, 'create');
  assert.deepEqual(r.draft.options[0].conflicts, ['팀 회의']);
  assert.equal(s.snapshot().events.length, 1, '확인 전에는 그대로');
  const q = ruleTurn({ text: '점심 약속 추가', schedule: s, today, now });
  assert.equal(q.ask.need, 'time');
  const a = ruleTurn({ text: '오후 1시', schedule: s, today, now, ask: q.ask });
  assert.equal(a.draft.title, '점심 약속');
  assert.equal(a.draft.start, '2026-12-08T04:00:00.000Z');
});

test('옮기기·지우기: 제목 낱말로 찾고, 여러 개면 고르게, 가져온 일정은 안내만', () => {
  const s = createSchedule({ events: [
    { id: 'a', title: '치과', start: '2026-12-09T01:00:00.000Z', end: '2026-12-09T02:00:00.000Z' },
    { id: 'b', title: '치과 검진', start: '2026-12-15T01:00:00.000Z', end: '2026-12-15T01:30:00.000Z' },
    { id: 'c', title: '구글 회의', start: '2026-12-10T01:00:00.000Z', end: '2026-12-10T02:00:00.000Z', source: { feed: 'f', name: '구글 캘린더' } }
  ] });
  const mv = ruleTurn({ text: '내일 치과 4시로 옮겨줘', schedule: s, today, now });
  assert.equal(mv.draft.options.length, 1);
  assert.equal(mv.draft.options[0].to.start, '2026-12-09T07:00:00.000Z');
  assert.equal(mv.draft.options[0].durationMinutes, 60);
  const del = ruleTurn({ text: '치과 지워줘', schedule: s, today, now });
  assert.deepEqual(del.draft.options.map(o => o.id), ['a', 'b']);
  const imp = ruleTurn({ text: '구글 회의 지워줘', schedule: s, today, now });
  assert.equal(imp.draft, undefined);
  assert.match(imp.reply, /구글 캘린더에서 가져온/);
  const none = ruleTurn({ text: '헬스 지워줘', schedule: s, today, now });
  assert.match(none.reply, /찾지 못했어요/);
});

test('보기: 기간 카드, 위기 신호는 109, 모르는 말은 예시 버튼', () => {
  const s = createSchedule({ events: [{ id: 'a', title: '치과', start: '2026-12-09T01:00:00.000Z', end: '2026-12-09T02:00:00.000Z' }] });
  const l = ruleTurn({ text: '내일 일정', schedule: s, today, now, eventsBlock });
  assert.equal(l.blocks[0].type, 'events');
  assert.equal(l.blocks[0].count, 1);
  assert.equal(ruleTurn({ text: '죽고 싶어', schedule: s, today, now }).call, '109');
  const u = ruleTurn({ text: '로또 번호 알려줘', schedule: s, today, now });
  assert.ok(u.chips.length >= 3);
});
