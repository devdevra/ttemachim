import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { REACTIONS, resolve, moodImage, moodLabel, can3D, MOOD_KO, ELEMENTS, GENTLE_MOTIONS, TAP_MOTIONS } from '../public/mascot.js';

const core = readFileSync(new URL('../client/machimi-core.cjs', import.meta.url), 'utf8');
const listed = name => new Set([...core.match(new RegExp(`var ${name} = \\{([\\s\\S]*?)\\n  \\};`))[1].matchAll(/^\s{4}(\w+):/gm)].map(m => m[1]));

test('마침이: 표정·모션 이름이 3D 캐릭터 코드와 같다', () => {
  assert.deepEqual(new Set(Object.keys(MOOD_KO)), listed('MOODS'));
  const motions = listed('MOTIONS');
  for (const [name, r] of Object.entries(REACTIONS)) {
    if (r.motion && r.motion !== 'tap') assert.ok(motions.has(r.motion), `${name}: ${r.motion}`);
    if (r.mood) assert.ok(MOOD_KO[r.mood], `${name}: ${r.mood}`);
  }
  for (const m of TAP_MOTIONS) assert.ok(motions.has(m));
  // 움직임 줄이기에서 남기는 모션은 3D 코드의 기준과 같다
  assert.match(core, /name !== 'wave' && name !== 'nod' && name !== 'tilt'/);
  assert.deepEqual([...GENTLE_MOTIONS].sort(), ['nod', 'tilt', 'wave']);
});

test('마침이: 화면 상태별 표정과 모션(설계 문서 표)', () => {
  const r = name => { const x = resolve(name, { base: 'caution', pick: l => l.at(-1) }); return [x.mood, x.motion]; };
  assert.deepEqual(r('greet'), ['caution', 'wave']);
  assert.deepEqual(r('tap'), ['caution', 'jump']);
  assert.deepEqual(r('tarotFlip'), ['surprised', 'jump']);
  assert.deepEqual(r('tarotUp'), ['happy', null]);
  assert.deepEqual(r('tarotReversed'), ['thinking', null]);
  assert.deepEqual(r('profileSaved'), ['happy', 'bow']);
  assert.deepEqual(r('chatWait'), ['thinking', null]);
  assert.deepEqual(r('chatReply'), ['caution', 'nod']);
  assert.deepEqual(r('chatProposal'), ['wink', 'nod']);
  assert.deepEqual(r('approved'), ['happy', 'cheer']);
  assert.deepEqual(r('declined'), ['caution', 'tilt']);
  assert.deepEqual(r('error'), ['sad', 'shake']);
  assert.deepEqual(r('limit'), ['sleepy', null]);
  // 잠깐 바뀐 표정은 4초 뒤 기본으로, 기다림·한도는 다음 반응까지
  assert.equal(resolve('approved').hold, 4000);
  assert.equal(resolve('chatWait').hold, 0);
  assert.throws(() => resolve('nope'), /모르는 반응/);
});

test('마침이: 움직임 줄이기면 큰 모션을 빼고 표정만 바꾼다', () => {
  const reduce = true;
  assert.deepEqual(resolve('approved', { reduce }), { mood: 'happy', motion: null, hold: 4000 });
  assert.equal(resolve('error', { reduce }).motion, null);
  assert.equal(resolve('greet', { reduce }).motion, 'wave');
  for (let i = 0; i < 30; i++) assert.ok(GENTLE_MOTIONS.has(resolve('tap', { reduce }).motion));
});

test('마침이: 표정 8 × 넥타이 5 그림이 모두 있고, 모르는 값은 기본 그림', () => {
  for (const m of Object.keys(MOOD_KO)) for (const e of ELEMENTS) {
    assert.ok(existsSync(new URL(`../public${moodImage(m, e)}`, import.meta.url)), `${m}-${e}`);
  }
  assert.equal(moodImage('angry', 'gold'), '/assets/moods/machimi-calm-water.webp');
  assert.equal(moodLabel('thinking'), '마침이, 생각하는 표정');
});

test('마침이: 3D는 WebGL이 있고 데이터 절약·저메모리가 아닐 때만', () => {
  const doc = gl => ({ createElement: () => ({ getContext: k => (gl.includes(k) ? {} : null) }) });
  assert.equal(can3D({}, doc(['webgl2'])), true);
  assert.equal(can3D({}, doc(['webgl'])), true);
  assert.equal(can3D({}, doc([])), false);
  assert.equal(can3D({ connection: { saveData: true } }, doc(['webgl2'])), false);
  assert.equal(can3D({ deviceMemory: 2 }, doc(['webgl2'])), false);
  assert.equal(can3D({ deviceMemory: 4 }, doc(['webgl2'])), true);
  assert.equal(can3D({}, doc(['webgl2']), '?mascot=2d'), false);
});

test('마침이: 3D 묶음 파일이 만들어져 있고 three.js 라이선스 표시가 있다', () => {
  const b = readFileSync(new URL('../public/vendor/machimi-3d.js', import.meta.url), 'utf8');
  assert.match(b.slice(0, 300), /three\.js r128 \(The MIT License/);
  assert.match(b, /export\s*\{/);
  assert.ok(b.length < 600_000);
});
