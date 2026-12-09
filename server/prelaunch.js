// 프리런칭(웹 체험): 링크(/pre/<코드>)로 들어와 참여한 사람에게 결제 없이 유료 기능을 모두 열어 줘요.
// 제이크 요청(2026-12-08): 앱 출시와 함께 종료. 종료해도 가입 정보·일정·사용 이력은 그대로, 결제는 없음.
//
// 저장
//   prelaunch:config        { open, code, seats, aiPerDay, aiBudgetPerDay, openedAt, closedAt }  운영자 화면(/admin/prelaunch)이 씀
//   prelaunch:count         참여한 사람 수(자리 계산용, 탈퇴해도 줄지 않음)
//   prelaunch:ai:<날짜>      그날 프리런칭 참여자 전체의 똑똑한 마침이 대화 수(운영자 API 키 비용 상한)
//   user:<id>:prelaunch     { joinedAt, code }  참여 기록. 종료해도 지우지 않아요(탈퇴 때만 지움).
// 스위치
//   운영자 화면의 [프리런칭 끝내기] 한 번이면 모든 참여자의 유료 권한이 바로 거둬져요(plans.get이 매번 open을 봐요).
//   저장된 설정이 없을 때만 env TTEMACHIM_PRELAUNCH_CODE로 열린 상태로 시작해요.
//   env TTEMACHIM_PRELAUNCH=off는 저장된 설정과 상관없이 닫아요(비상용).
// 진짜 결제(플레이 구독·이용권)가 있는 사람은 그 플랜이 우선이에요. 추천 보상(플레이 결제 친구 수)에는 세지 않아요.
import { randomBytes } from 'node:crypto';

export const PRELAUNCH_DEFAULTS = { seats: 300, aiPerDay: 20, aiBudgetPerDay: 1000 };
const ALPHA = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // 헷갈리는 0·O·1·I·L 빼기
export const PRE_CODE_RE = /^[2-9A-HJKMNP-Z]{8}$/;
export const newPreCode = () => [...randomBytes(8)].map(b => ALPHA[b % ALPHA.length]).join('');
const CFG = 'prelaunch:config', COUNT = 'prelaunch:count';
const clampInt = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

export function createPrelaunch({ store, users, today, now = () => Date.now(), envCode = null, forceOff = false }) {
  const iso = () => new Date(now()).toISOString();
  async function config() {
    const saved = await store.get(CFG);
    const base = saved ?? (envCode && PRE_CODE_RE.test(envCode) ? { open: true, code: envCode, from: 'env' } : { open: false, code: null });
    const cfg = { ...PRELAUNCH_DEFAULTS, ...base };
    if (forceOff) cfg.open = false;
    return cfg;
  }
  const memberRec = uid => users.read(uid, 'prelaunch');
  async function addIndex(k, uid) { const l = (await store.get(k)) ?? []; if (!l.includes(uid)) { l.push(uid); await store.set(k, l.slice(-5000)); } }
  return {
    config,
    async count() { return Number(await store.get(COUNT)) || 0; },
    memberRec,
    /** 지금 프리런칭 유료 권한이 있는지: 열려 있고 참여 기록이 있을 때만 */
    async active(uid) {
      const cfg = await config();
      if (!cfg.open) return false;
      return !!(await memberRec(uid));
    },
    /** 링크 코드 확인: { ok } 또는 { reason: 'closed'|'code'|'full' } */
    async check(code) {
      const cfg = await config();
      if (!cfg.open) return { reason: 'closed', cfg };
      if (!cfg.code || String(code ?? '').toUpperCase() !== cfg.code) return { reason: 'code', cfg };
      if ((await this.count()) >= cfg.seats) return { reason: 'full', cfg };
      return { ok: true, cfg };
    },
    /** 참여. 이미 참여했으면 그대로(자리 다시 안 셈). */
    async join(uid, code) {
      if (await memberRec(uid)) return { ok: true, already: true };
      const c = await this.check(code);
      if (!c.ok) return c;
      // 동시에 여러 명이 눌러도 자리 수를 넘지 않게 먼저 세요(넘친 수는 되돌리지 않아요: 이미 꽉 찬 상태라 차이 없음).
      const n = await store.incr(COUNT, 400 * 86400);
      if (n > c.cfg.seats) return { reason: 'full', cfg: c.cfg };
      await users.write(uid, 'prelaunch', { joinedAt: iso(), code: c.cfg.code });
      return { ok: true };
    },
    /** 오늘 프리런칭 전체 대화 예산을 하나 씀. 넘으면 false(그 말은 기본 마침이가 받음). */
    async spendAi() {
      const cfg = await config();
      const used = await store.incr(`prelaunch:ai:${today()}`, 3 * 86400);
      return used <= cfg.aiBudgetPerDay;
    },
    async aiUsedToday() { return Number(await store.get(`prelaunch:ai:${today()}`)) || 0; },
    // 의견·내부 테스트 신청(프리런칭 다음 단계). 내용은 사람별 키(탈퇴하면 같이 지워짐), 목록 키에는 계정 번호만.
    async addFeedback(uid, text) {
      const list = (await users.read(uid, 'feedback')) ?? [];
      if (list.filter(f => Date.parse(f.at) > now() - 86400e3).length >= 10) return { reason: 'many' };
      list.push({ text, at: iso() });
      await users.write(uid, 'feedback', list.slice(-30));
      await addIndex('prelaunch:fb-uids', uid);
      return { ok: true };
    },
    async setTester(uid, email) {
      await users.write(uid, 'tester', { email, at: iso() });
      await addIndex('prelaunch:tester-uids', uid);
    },
    async dropTester(uid) { await store.del(users.key(uid, 'tester')); },
    tester: uid => users.read(uid, 'tester'),
    /** 운영자 화면용: 신청 이메일과 최근 의견(탈퇴한 사람은 빠짐) */
    async inbox() {
      const testers = [], feedback = [];
      for (const uid of (await store.get('prelaunch:tester-uids')) ?? []) { const t = await users.read(uid, 'tester'); if (t) testers.push({ uid, ...t }); }
      for (const uid of (await store.get('prelaunch:fb-uids')) ?? []) for (const f of (await users.read(uid, 'feedback')) ?? []) feedback.push({ uid, ...f });
      feedback.sort((a, b) => b.at.localeCompare(a.at));
      testers.sort((a, b) => a.at.localeCompare(b.at));
      return { testers, feedback };
    },
    /** 운영자 화면에서 바꾸기 */
    async update(action, form = {}) {
      const cfg = await config();
      const next = { open: cfg.open, code: cfg.code, seats: cfg.seats, aiPerDay: cfg.aiPerDay, aiBudgetPerDay: cfg.aiBudgetPerDay, openedAt: cfg.openedAt ?? null, closedAt: cfg.closedAt ?? null };
      if (action === 'open') { next.open = true; next.code ??= newPreCode(); next.openedAt = iso(); next.closedAt = null; }
      else if (action === 'close') { next.open = false; next.closedAt = iso(); }
      else if (action === 'newcode') next.code = newPreCode();
      else if (action === 'limits') {
        next.seats = clampInt(form.seats, 1, 100000, cfg.seats);
        next.aiPerDay = clampInt(form.aiPerDay, 0, 50, cfg.aiPerDay);
        next.aiBudgetPerDay = clampInt(form.aiBudgetPerDay, 0, 100000, cfg.aiBudgetPerDay);
      } else throw new Error('알 수 없는 동작');
      await store.set(CFG, next);
      return config();
    }
  };
}
