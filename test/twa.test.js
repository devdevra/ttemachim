// 안드로이드 앱(TWA) 연결 파일 /.well-known/assetlinks.json 과 환경 변수 읽기.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../server/app.js';
import { memoryStore } from '../server/store.js';
import { configFromEnv } from '../server/config.js';

const FP = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase()).join(':');

async function start(opts) {
  const app = await createApp({ store: memoryStore(), today: () => '2026-12-07', ...opts });
  const server = createServer((req, res) => app.handle(req, res));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(r => server.close(r)) };
}

test('앱 연결 정보가 없으면 assetlinks는 404', async () => {
  const s = await start({});
  try { assert.equal((await fetch(`${s.base}/.well-known/assetlinks.json`)).status, 404); } finally { await s.close(); }
});

test('패키지 이름과 지문이 있으면 Digital Asset Links 형식으로 준다', async () => {
  const s = await start({ twa: { packageName: 'com.ttemachim.app', fingerprints: [FP] } });
  try {
    const r = await fetch(`${s.base}/.well-known/assetlinks.json`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await r.json(), [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.ttemachim.app', sha256_cert_fingerprints: [FP] } }]);
  } finally { await s.close(); }
});

test('환경 변수: 지문은 대문자로 맞추고 모양이 틀린 값은 버린다', () => {
  const c = configFromEnv({ TWA_PACKAGE_NAME: 'com.ttemachim.app', TWA_SHA256_FINGERPRINTS: `${FP.toLowerCase()}, 잘못된값` }, { defaultUrl: 'http://127.0.0.1:8787' });
  assert.equal(c.twa.packageName, 'com.ttemachim.app');
  assert.deepEqual(c.twa.fingerprints, [FP]);
});
