// 나전 타로 그림·3D 모델이 앱 덱 78장과 빠짐없이 맞는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { DECK } from '../src/content/tarot.js';

const root = new URL('../public/assets/tarot/', import.meta.url);

test('78장 모두 작은 그림·큰 그림(webp)이 있고, 3D는 공통 카드 모델 하나를 쓴다', () => {
  assert.equal(DECK.length, 78);
  for (const c of DECK) {
    assert.ok(existsSync(new URL(`${c.id}.webp`, root)), `${c.id}.webp`);
    const lg = new URL(`lg/${c.id}.webp`, root);
    assert.ok(existsSync(lg), `lg/${c.id}.webp`);
    assert.ok(statSync(lg).size < 600e3, `lg/${c.id}.webp 크기`);
  }
  assert.ok(existsSync(new URL('back.webp', root)) && existsSync(new URL('lg/back.webp', root)));
  // 남은 파일이 없게: 덱 78장 + 뒷면만
  const ids = new Set([...DECK.map(c => c.id), 'back']);
  for (const f of readdirSync(root)) if (f.endsWith('.webp')) assert.ok(ids.has(f.slice(0, -5)), f);
  assert.ok(!existsSync(new URL('3d/', root)), '카드별 GLB는 더 쓰지 않음');
  // 공통 모델: glTF, 작고, 앞·뒷면 그림 자리 재질 이름이 3D 코드와 맞음
  const glb = readFileSync(new URL('card.glb', root));
  assert.equal(glb.subarray(0, 4).toString(), 'glTF');
  assert.ok(glb.length < 100e3);
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const names = json.materials.map(m => m.name);
  assert.ok(names.includes('M_Art_Front') && names.includes('M_Art_Back'), names.join(','));
});

test('3D 모델의 내장 그림을 불러올 수 있게 CSP가 blob:을 허용한다', () => {
  const v = readFileSync(new URL('../vercel.json', import.meta.url), 'utf8');
  assert.match(v, /connect-src 'self' blob:/);
  assert.match(v, /img-src 'self' data: blob:/);
});

test('오늘 탭은 뒷면 세 장 중에서 고르고, 뽑기 화면이 있다', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/class="tarot-back press"/g) || []).length, 3);
  assert.match(html, /<dialog class="tarot-view" id="tarot-view"/);
  for (const id of ['tv-stage', 'tv-card', 'tv-title', 'tv-kw', 'tv-line']) assert.match(html, new RegExp(`id="${id}"`));
});
