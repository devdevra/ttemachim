// 사용자 계정과 사용자별 저장 공간.
// 모든 사용자 데이터는 user:<아이디>:<종류> 열쇠 아래에 둡니다(Redis에서는 앞에 tm:가 붙음).
//   user:<id>            계정(로그인 방식, 표시 이름, 만든 날)
//   user:<id>:schedule   일정과 승인 대기 후보
//   user:<id>:history    마침이 대화 기록(최근 6턴)
//   user:<id>:profile    생년월일시·출생지·야자시 선택·동의 기록 (1단계)
//   user:<id>:people     상대 정보(3단계, 동의한 경우만)
//   user:<id>:plan       유료 플랜 상태(5단계, plans.js)
//   user:<id>:push       휴대폰 알림 설정과 기기 구독(push.js)
//   user:<id>:ref        추천 코드·추천인·친구·1달 무료이용권(referrals.js)
//   user:<id>:export     내 캘린더로 내보내기 구독 주소(export.js)
//   user:<id>:usage:ai:<날짜>  하루 AI 사용 횟수(이틀 뒤 저절로 지워짐)
//   idp:<google|kakao>:<sub 해시>  로그인 계정 -> 사용자 아이디
// 이메일은 받지 않습니다. 구글·카카오가 주는 고유 번호(sub, id)를 해시로 연결합니다.
// 카카오 번호만 계정에 그대로 둡니다: 탈퇴할 때 카카오 연결 끊기(unlink)에 필요해서입니다.
import { randomToken, sha256hex } from './auth.js';

export const USER_KINDS = ['schedule', 'history', 'profile', 'people', 'plan', 'calendars', 'push', 'export', 'kakaocal', 'weather', 'prefs', 'acts', 'ref', 'prelaunch', 'tester', 'feedback', 'now'];
const ID = /^[\w-]{1,40}$/;

export function createUsers(store, { now = () => Date.now() } = {}) {
  const key = (uid, kind) => (kind ? `user:${uid}:${kind}` : `user:${uid}`);
  const idpKey = (provider, sub) => `idp:${provider}:${sha256hex(`${provider}|${sub}`).slice(0, 40)}`;
  const check = uid => { if (!ID.test(uid ?? '')) throw new RangeError('잘못된 사용자 아이디'); return uid; };

  return {
    key,
    async get(uid) { return ID.test(uid ?? '') ? store.get(key(uid)) : null; },
    /** 구글·카카오 계정으로 들어온 사람. 처음이면 계정을 만듭니다. */
    async fromIdentity({ provider, sub, name }) {
      if (!/^(google|kakao)$/.test(provider) || !sub) throw new Error('로그인 정보가 없습니다.');
      const k = idpKey(provider, String(sub));
      let uid = await store.get(k);
      if (uid && await store.get(key(uid))) return { uid, created: false };
      uid = randomToken(12);
      await store.set(key(uid), { id: uid, provider, name: typeof name === 'string' ? name.slice(0, 40) : null, createdAt: new Date(now()).toISOString(), idp: k, ...(provider === 'kakao' ? { sub: String(sub) } : {}) });
      await store.set(k, uid);
      return { uid, created: true };
    },
    /** 운영자(비밀번호 로그인). 계정이 없으면 만듭니다. */
    async ensure(uid, provider) {
      check(uid);
      const u = await store.get(key(uid));
      if (u) return u;
      const rec = { id: uid, provider, name: uid === 'owner' ? '운영자' : uid === 'review' ? '심사용 계정' : null, createdAt: new Date().toISOString() };
      await store.set(key(uid), rec);
      return rec;
    },
    async read(uid, kind) { return store.get(key(check(uid), kind)); },
    async write(uid, kind, val) { return store.set(key(check(uid), kind), val); },
    /** 탈퇴: 계정과 모든 데이터, 로그인 연결을 지웁니다. 계정이 없어지면 남은 세션과 MCP 토큰도 더는 통하지 않습니다. */
    async remove(uid) {
      check(uid);
      const u = await store.get(key(uid));
      for (const kind of USER_KINDS) await store.del(key(uid, kind));
      if (u?.idp) await store.del(u.idp);
      await store.del(key(uid));
      return u;
    }
  };
}
