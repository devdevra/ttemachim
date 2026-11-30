// 키-값 저장소. 내 컴퓨터에서는 메모리, 배포(Vercel)에서는 Upstash Redis REST API를 씁니다.
// Vercel 함수는 요청마다 다른 인스턴스에서 돌 수 있어서, 로그인 코드·토큰·일정은 메모리에 둘 수 없습니다.
// Upstash REST: POST <url> 에 ["SET","k","v","EX","60"] 같은 명령 배열을 JSON으로 보내면 {"result":...}가 옵니다.

/** 메모리 저장소. 만료(초)를 지원합니다. persistent=false라 일정 원본은 파일에 둡니다. */
export function memoryStore() {
  const m = new Map();
  const live = k => { const v = m.get(k); if (v && v.exp && v.exp <= Date.now()) { m.delete(k); return undefined; } return v; };
  return {
    persistent: false,
    async get(k) { return live(k)?.val ?? null; },
    async set(k, val, ttl) { m.set(k, { val, exp: ttl ? Date.now() + ttl * 1000 : 0 }); },
    async del(k) { m.delete(k); },
    /** 한 번만 꺼낼 수 있는 값(로그인 코드 등). 읽고 바로 지웁니다. */
    async take(k) { const v = live(k); m.delete(k); return v?.val ?? null; },
    async incr(k, ttl) { const v = live(k); const n = (v?.val ?? 0) + 1; m.set(k, { val: n, exp: v?.exp || Date.now() + ttl * 1000 }); return n; }
  };
}

/** Upstash Redis(REST). 값은 JSON 문자열로 저장합니다. */
export function redisStore({ url, token, fetch: f = globalThis.fetch, prefix = 'tm:' }) {
  if (!url || !token) throw new Error('Redis 주소와 토큰이 필요합니다.');
  const cmd = async (...args) => {
    // 읽기(GET)만 연결이 끊겼을 때 한 번 더 시도합니다. 쓰기는 이미 반영됐을 수 있어 다시 보내지 않습니다.
    let r;
    try { r = await send(args); } catch (err) { if (args[0] !== 'GET') throw err; r = await send(args); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok || data.error) throw new Error(`저장소 오류(${r.status}): ${data.error ?? '응답 없음'}`);
    return data.result;
  };
  const send = args => f(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  const parse = s => (s == null ? null : JSON.parse(s));
  return {
    persistent: true,
    async get(k) { return parse(await cmd('GET', prefix + k)); },
    async set(k, val, ttl) { await cmd('SET', prefix + k, JSON.stringify(val), ...(ttl ? ['EX', String(ttl)] : [])); },
    async del(k) { await cmd('DEL', prefix + k); },
    async take(k) { return parse(await cmd('GETDEL', prefix + k)); },
    async incr(k, ttl) { const n = await cmd('INCR', prefix + k); if (n === 1) await cmd('EXPIRE', prefix + k, String(ttl)); return n; }
  };
}

/** 환경 변수로 저장소를 고릅니다. Vercel 마켓플레이스 Upstash 연동은 KV_REST_API_* 또는 UPSTASH_REDIS_REST_* 이름을 씁니다. */
export function storeFromEnv(env = process.env) {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? redisStore({ url, token }) : memoryStore();
}
