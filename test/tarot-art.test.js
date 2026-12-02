// 나전 타로 그림·3D 모델이 앱 덱 78장과 빠짐없이 맞는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { DECK } from '../src/content/tarot.js';

const root = new URL('../public/assets/tarot/', import.meta.url);

test('78장 모두 앞면 그림(webp)과 3D 모델(glb)이 있다', () => {
  assert.equal(DECK.length, 78);
  for (const c of DECK) {
    assert.ok(existsSync(new URL(`${c.id}.webp`, root)), `${c.id}.webp`);
    const glb = new URL(`3d/${c.id}.glb`, root);
    assert.ok(existsSync(glb), `${c.id}.glb`);
    assert.equal(readFileSync(glb).subarray(0, 4).toString(), 'glTF', `${c.id}.glb 머리`);
    assert.ok(statSync(glb).size < 1.2e6, `${c.id}.glb 크기`);
  }
  assert.ok(existsSync(new URL('back.webp', root)));
});

test('3D 모델의 내장 그림을 불러올 수 있게 CSP가 blob:을 허용한다', () => {
  const v = readFileSync(new URL('../vercel.json', import.meta.url), 'utf8');
  assert.match(v, /connect-src 'self' blob:/);
  assert.match(v, /img-src 'self' data: blob:/);
});
