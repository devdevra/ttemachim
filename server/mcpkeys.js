// 개인 MCP 주소: 유료 사용자마다 비밀 열쇠가 든 주소(/mcp/k/<열쇠>)를 하나씩 줍니다.
// OAuth 창 없이 주소만 붙여 넣으면 연결되고, 주소 안의 열쇠가 곧 비밀번호예요(누구나 쓰는 공용 주소가 아님).
// 헤더를 넣을 수 있는 앱은 /mcp 에 Authorization: Bearer tmk_<열쇠> 로도 붙어요(로그에 덜 남아 더 안전).
//
// 저장(내보내기 구독 주소 export.js와 같은 방식):
//   user:<id>:mcpkey   { token: 암호화한 열쇠, hash, createdAt, lastUsedAt? }
//   mcpkey:<해시>       → 사용자 아이디
//   mcpkey:rl:<해시>:<분> 분당 요청 수
// 근거: 기획서 "때마침 유료·무료 권한 기획"(2026-12-07).
import { createHash, randomBytes } from 'node:crypto';
import { sealer } from './calendars.js';

export const KEY_RE = /^[A-Za-z0-9_-]{43}$/;
export const HEADER_PREFIX = 'tmk_';
export const KEY_PER_MINUTE = 60;
const USED_EVERY = 10 * 60e3; // 마지막 사용 시각은 10분에 한 번만 적어요.

export class McpKeyError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}


/**
 * @param {object} o
 * @param {object} o.store
 * @param {object} o.users
 * @param {object} o.plans
 * @param {string} [o.secret]
 * @param {()=>number} [o.now]
 * @param {string} [o.kind] 저장 이름. 'mcpkey'(개인 MCP 주소) 또는 'agentkey'(피클처럼 MCP가 없는 AI가 여는 전용 주소)
 * @param {string} [o.path] 주소 경로 앞부분
 */
export function createMcpKeys({ store, users, plans, secret, now = () => Date.now(), kind = 'mcpkey', path = '/mcp/k/' }) {
  const box = sealer(`${kind}:${secret ?? 'local-only'}`);
  const hashOf = token => createHash('sha256').update(`ttemachim:${kind}:${token}`).digest('hex').slice(0, 40);
  const read = uid => users.read(uid, kind);
  const urlOf = (base, token) => `${base}${path}${token}`;
  const view = (base, token, doc) => (doc
    ? { url: urlOf(base, token), header: `Bearer ${HEADER_PREFIX}${token}`, endpoint: `${base}/mcp`, createdAt: doc.createdAt, lastUsedAt: doc.lastUsedAt ?? null }
    : { url: null });

  async function issue(uid) {
    const token = randomBytes(32).toString('base64url');
    const hash = hashOf(token);
    await store.set(`${kind}:${hash}`, uid);
    const doc = { token: box.seal(token), hash, createdAt: new Date(now()).toISOString() };
    await users.write(uid, kind, doc);
    return { token, doc };
  }
  async function needPaid(uid) {
    if (!(await plans.isPaid(uid))) throw new McpKeyError(kind === 'mcpkey' ? '개인 MCP 주소는 유료 플랜에서 만들 수 있어요.' : '피클 전용 주소는 유료 플랜에서 만들 수 있어요.', 403);
  }

  return {
    async status(uid, base) {
      const d = await read(uid);
      const paid = await plans.isPaid(uid);
      return { ...view(base, d ? box.open(d.token) : null, d), paid };
    },
    async create(uid, base, consent) {
      await needPaid(uid);
      if (consent !== true) throw new McpKeyError('안내를 확인하고 체크해 주세요.');
      const d = await read(uid);
      if (d) return { ...view(base, box.open(d.token), d), paid: true };
      const { token, doc } = await issue(uid);
      return { ...view(base, token, doc), paid: true };
    },
    /** 새 열쇠로 바꾸고 예전 주소는 바로 막아요. */
    async reset(uid, base) {
      await needPaid(uid);
      const d = await read(uid);
      if (!d) throw new McpKeyError('아직 만든 주소가 없어요.', 404);
      await store.del(`${kind}:${d.hash}`);
      const { token, doc } = await issue(uid);
      return { ...view(base, token, doc), paid: true };
    },
    /** 끄기: 주소를 지우면 바로 막혀요. 무료여도 지울 수는 있어요. */
    async remove(uid) {
      const d = await read(uid);
      if (d) await store.del(`${kind}:${d.hash}`);
      await store.del(users.key(uid, kind));
      return { url: null, paid: await plans.isPaid(uid) };
    },
    /**
     * 열쇠의 주인 찾기. 없는 열쇠면 { uid: null }.
     * 주인이 무료면 { uid, blocked } 로 돌려 MCP 처리 쪽이 403으로 막게 해요(열쇠는 남겨 두어 다시 구독하면 이어짐).
     */
    async resolve(token) {
      if (!KEY_RE.test(token ?? '')) return { uid: null };
      const hash = hashOf(token);
      const uid = await store.get(`${kind}:${hash}`);
      if (!uid || !(await users.get(uid))) return { uid: null };
      const d = await read(uid);
      if (d?.hash !== hash) return { uid: null };
      if ((await store.incr(`${kind}:rl:${hash}:${Math.floor(now() / 60e3)}`, 120)) > KEY_PER_MINUTE) return { uid, limited: true };
      if (!(await plans.isPaid(uid))) return { uid, blocked: true };
      if (!d.lastUsedAt || now() - Date.parse(d.lastUsedAt) > USED_EVERY) await users.write(uid, kind, { ...d, lastUsedAt: new Date(now()).toISOString() });
      return { uid };
    }
  };
}
