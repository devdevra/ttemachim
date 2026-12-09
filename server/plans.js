// 유료 플랜 상태. 결제사와 상관없이 "지금 이 사람이 유료인가"만 답합니다.
// 열쇠: user:<id>:plan = { status, period: 'month'|'year', periodEnd, pastDueSince?, ... }
//   free      기본
//   active    결제됨. periodEnd(다음 결제일)까지 유료, 그날 크론이 다시 결제
//   canceled  해지 신청. periodEnd까지 유료, 그 뒤 free
//   voucher   1달 무료이용권. periodEnd까지 유료, 그 뒤 free(자동 결제 없음)
//   prelaunch 저장되는 값은 아님. 프리런칭 참여자가 열린 동안 get()이 돌려주는 상태(prelaunch.js)
//   past_due  결제 실패. 실패한 때부터 GRACE_DAYS 동안 유료, 그 뒤 free
// 근거: 5단계 설계 문서(때마침 5단계 설계: 유료·MCP 연동).

export const GRACE_DAYS = 3;
export const AI_LIMITS = { free: 10, paid: 50 };
export const MCP_PER_MINUTE = 60;
export const PRICES = { month: 5900, year: 59000 };
// review: 구글 플레이 심사 전용 계정(심사자는 구독을 살 수 없어서 유료를 켜 둠)
export const ALWAYS_PAID = new Set(['owner', 'local', 'review']);
// 무료·유료 한도(제이크 12/8 확정). 유료 캘린더 '제한 없음'은 운영 안전용 내부 상한 20.
export const LIMITS = {
  free: { people: 3, feeds: 1, timesPerWeek: 1 },
  paid: { people: 50, feeds: 20, timesPerWeek: Infinity }
};
export const limitsOf = paid => (paid ? LIMITS.paid : LIMITS.free);
const DAY = 86400e3;

/** 저장된 기록을 지금 시각 기준으로 읽어 { status, paid, until } */
export function effectivePlan(rec, nowMs = Date.now()) {
  const status = rec?.status ?? 'free';
  const end = rec?.periodEnd ? Date.parse(rec.periodEnd) : NaN;
  if (status === 'active') return { status, paid: true, until: rec.periodEnd ?? null };
  if (status === 'canceled' && end > nowMs) return { status, paid: true, until: rec.periodEnd };
  // 1달 무료이용권(referrals.js): 끝나는 날까지 유료, 자동 결제 없음
  if (status === 'voucher' && end > nowMs) return { status, paid: true, until: rec.periodEnd };
  if (status === 'past_due') {
    const graceEnd = Date.parse(rec.pastDueSince) + GRACE_DAYS * DAY;
    if (graceEnd > nowMs) return { status, paid: true, until: new Date(graceEnd).toISOString() };
  }
  return { status: 'free', paid: false, until: null };
}

export function createPlans(store, users, { now = () => Date.now(), prelaunch = null } = {}) {
  const key = uid => users.key(uid, 'plan');
  return {
    key,
    async raw(uid) { return (await store.get(key(uid))) ?? { status: 'free' }; },
    async get(uid) {
      if (ALWAYS_PAID.has(uid)) return { status: 'active', paid: true, until: null, always: true };
      const p = effectivePlan(await store.get(key(uid)), now());
      // 프리런칭 참여자(prelaunch.js): 진짜 유료가 아니고 프리런칭이 열려 있는 동안만 유료. 닫으면 바로 무료.
      if (!p.paid && prelaunch && (await prelaunch.active(uid))) return { status: 'prelaunch', paid: true, until: null, prelaunch: true };
      return p;
    },
    async isPaid(uid) { return (await this.get(uid)).paid; },
    async set(uid, rec) { await store.set(key(uid), { ...rec, updatedAt: new Date(now()).toISOString() }); },
    async aiLimit(uid, limits = AI_LIMITS) {
      const p = await this.get(uid);
      if (p.prelaunch) return Math.min(limits.paid, (await prelaunch.config()).aiPerDay);
      return p.paid ? limits.paid : limits.free;
    }
  };
}

/** 결제 주기 끝 날짜: 같은 날짜의 다음 달(또는 다음 해). 31일처럼 없는 날은 그달 마지막 날. */
export function addPeriod(iso, period) {
  const d = new Date(iso);
  const y = d.getUTCFullYear() + (period === 'year' ? 1 : 0), m = d.getUTCMonth() + (period === 'year' ? 0 : 1);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds())).toISOString();
}
