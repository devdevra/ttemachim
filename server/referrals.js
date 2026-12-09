// 추천인 제도와 1달 무료이용권(제이크 결정 2026-12-08).
// - 모든 사람은 추천 코드(6자)와 추천 링크(/r/<코드>)를 가져요.
// - 새로 가입한 사람이 14일 안에 추천인을 한 번 정해요(코드 입력, 또는 추천 링크·미팅 안내 링크·선물 링크로 들어와 가입하면 자동).
//   정하면 추천한 사람의 "내가 추천한 친구" 목록에 들어가요. 남을 동의 없이 친구로 넣는 길은 없어요.
// - 내 친구 중 구글 플레이로 결제 중인 사람이 2명 이상이면 한국 달력으로 한 달에 1장 이용권을 받아요(매일 크론이 확인).
//   이용권으로 유료인 친구는 세지 않아요(돌려가며 늘리는 것 막기). 이용권은 받은 날부터 1년.
// - 쓰기: 플레이 구독 중이면 구글 결제일 미루기(subscriptionsv2.defer)로 다음 결제를 한 달 미뤄 그달 0원.
//         구독하지 않았으면 서버가 오늘부터 한 달 유료(자동 결제 없음). 이미 이용권으로 유료면 끝나는 날에 한 달을 더해요.
// - 선물: 받은 이용권(직접 번 것)만 링크(/g/<코드>, 30일)로 선물. 받기 전엔 취소 가능, 선물받은 건 다시 선물 못 해요.
// 저장
//   user:<id>:ref   { code, by, byAt, via, friends: [uid], vouchers: [...], lastGrant: 'YYYY-MM' }
//   refcode:<코드>   → uid
//   gift:<코드>      → { from, voucherId, exp }
//   ref:referrers   친구가 한 명 이상 있는 사람 목록(크론이 돌아요)
import { randomBytes } from 'node:crypto';
import { addPeriod, effectivePlan } from './plans.js';

export const PAID_FRIENDS_NEEDED = 2;
export const SET_WINDOW_DAYS = 14;
export const VOUCHER_DAYS = 365;
export const GIFT_DAYS = 30;
const ALPHA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 헷갈리는 0·O·1·I 뺌
const DAY = 864e5;
export const CODE_RE = /^[2-9A-HJ-NP-Z]{6}$/;
export const GIFT_RE = /^[A-Za-z0-9_-]{16}$/;
const REFERRERS = 'ref:referrers';

export class RefError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

const randomCode = () => [...randomBytes(6)].map(b => ALPHA[b % ALPHA.length]).join('');
const kstMonth = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 7);

export function createReferrals({ store, users, plans, billing, now = () => Date.now() }) {
  const read = async uid => (await users.read(uid, 'ref')) ?? { code: null, by: null, friends: [], vouchers: [] };
  const write = (uid, doc) => users.write(uid, 'ref', doc);
  const iso = ms => new Date(ms).toISOString();

  async function ensureCode(uid, doc) {
    if (doc.code) return doc.code;
    for (let i = 0; i < 8; i++) {
      const c = randomCode();
      if (await store.get(`refcode:${c}`)) continue;
      await store.set(`refcode:${c}`, uid);
      doc.code = c; await write(uid, doc);
      return c;
    }
    throw new RefError('추천 코드를 만들지 못했어요. 잠시 뒤에 다시 시도해 주세요.', 503);
  }
  const normalize = code => String(code ?? '').trim().toUpperCase().replace(/[^0-9A-Z]/g, '');
  const ownerOfCode = async code => { const c = normalize(code); return CODE_RE.test(c) ? store.get(`refcode:${c}`) : null; };

  /** 친구가 구글 플레이로 결제 중인지(이용권 유료는 세지 않음) */
  async function payingByPlay(uid) {
    if (!(await users.get(uid))) return false;
    const rec = await plans.raw(uid);
    return rec.source === 'play' && !rec.trial && effectivePlan(rec, now()).paid; // 무료 체험 중은 아직 결제 전
  }
  const liveVouchers = doc => doc.vouchers.filter(v => v.status === 'new' || v.status === 'gifting').filter(v => Date.parse(v.exp) > now());

  async function canSet(uid, doc) {
    if (doc.by) return false;
    const acct = await users.get(uid);
    const born = Date.parse(acct?.createdAt ?? '');
    return Number.isFinite(born) && now() - born <= SET_WINDOW_DAYS * DAY;
  }

  async function setReferrer(uid, code, via = 'code') {
    const doc = await read(uid);
    if (doc.by) throw new RefError('추천인은 한 번만 정할 수 있어요.', 409);
    if (!(await canSet(uid, doc))) throw new RefError(`추천인은 가입하고 ${SET_WINDOW_DAYS}일 안에만 정할 수 있어요.`, 403);
    const by = await ownerOfCode(code);
    if (!by || !(await users.get(by))) throw new RefError('없는 추천 코드예요. 다시 확인해 주세요.', 404);
    if (by === uid) throw new RefError('내 코드는 넣을 수 없어요.');
    const other = await read(by);
    if (other.by === uid) throw new RefError('나를 추천인으로 정한 사람은 내 추천인이 될 수 없어요.');
    doc.by = by; doc.byAt = iso(now()); doc.via = via;
    await write(uid, doc);
    if (!other.friends.includes(uid)) { other.friends.push(uid); await write(by, other); }
    const all = (await store.get(REFERRERS)) ?? [];
    if (!all.includes(by)) await store.set(REFERRERS, [...all, by]);
    return { by };
  }

  return {
    RefError,
    codeOf: async uid => ensureCode(uid, await read(uid)),
    ownerOfCode,
    setReferrer,
    /** 가입·로그인 직후 링크 쿠키로 자동 지정. 안 되면 조용히 넘어가요. */
    async trySet(uid, code, via) { try { await setReferrer(uid, code, via); return true; } catch { return false; } },

    async view(uid, base) {
      const doc = await read(uid);
      const code = await ensureCode(uid, doc);
      const friends = [];
      for (const f of doc.friends) { const a = await users.get(f); if (a) friends.push({ name: a.name ?? '때마침 친구', paid: await payingByPlay(f) }); }
      const byAcct = doc.by ? await users.get(doc.by) : null;
      return {
        code, link: `${base}/r/${code}`,
        by: doc.by ? { name: byAcct?.name ?? '탈퇴한 사람', at: doc.byAt, via: doc.via ?? 'code' } : null,
        canSet: await canSet(uid, doc), setUntil: null,
        friends, paidFriends: friends.filter(f => f.paid).length, need: PAID_FRIENDS_NEEDED,
        thisMonth: doc.lastGrant === kstMonth(now()),
        vouchers: liveVouchers(doc).map(v => ({ id: v.id, from: v.from, exp: v.exp, status: v.status, giftable: v.from === 'earned', ...(v.giftCode ? { giftUrl: `${base}/g/${v.giftCode}` } : {}) })),
        used: doc.vouchers.filter(v => v.status === 'used').map(v => ({ id: v.id, usedAt: v.usedAt, how: v.how }))
      };
    },

    /** 매일 크론: 친구 중 플레이 결제 2명 이상이면 그달 1장. */
    async grantMonthly() {
      const month = kstMonth(now()), out = { checked: 0, granted: 0 };
      for (const uid of (await store.get(REFERRERS)) ?? []) {
        if (!(await users.get(uid))) continue;
        const doc = await read(uid);
        if (doc.lastGrant === month) continue;
        out.checked++;
        let n = 0;
        for (const f of doc.friends) { if (await payingByPlay(f)) n++; if (n >= PAID_FRIENDS_NEEDED) break; }
        if (n < PAID_FRIENDS_NEEDED) continue;
        doc.vouchers.push({ id: `v_${randomBytes(6).toString('hex')}`, from: 'earned', month, at: iso(now()), exp: iso(now() + VOUCHER_DAYS * DAY), status: 'new' });
        doc.lastGrant = month;
        await write(uid, doc);
        out.granted++;
      }
      return out;
    },

    async use(uid, id) {
      const doc = await read(uid);
      const v = liveVouchers(doc).find(x => x.id === id);
      if (!v) throw new RefError('쓸 수 있는 이용권이 아니에요.', 404);
      if (v.status === 'gifting') throw new RefError('선물 중인 이용권이에요. 선물을 취소하면 쓸 수 있어요.', 409);
      const rec = await plans.raw(uid);
      const p = effectivePlan(rec, now());
      let how, until;
      if (rec.source === 'play' && rec.status === 'active' && rec.autoRenew !== false) {
        // 구글 결제일 미루기: 실패하면 이용권은 그대로 남아요(아래에서 표시를 바꾸기 전이라).
        const r = await billing.defer(uid);
        how = 'defer'; until = r.periodEnd;
      } else if (rec.source === 'play' && p.paid) {
        throw new RefError('구독이 해지 예약 상태라 지금은 쓸 수 없어요. 구독 기간이 끝난 뒤 쓰면 그날부터 한 달 유료가 열려요.', 409);
      } else {
        const start = rec.source === 'voucher' && p.paid ? Date.parse(rec.periodEnd) : now();
        until = addPeriod(iso(start), 'month');
        await plans.set(uid, { ...rec, status: 'voucher', source: 'voucher', period: 'month', periodEnd: until, autoRenew: false, token: rec.token });
        how = 'pass';
      }
      v.status = 'used'; v.usedAt = iso(now()); v.how = how;
      await write(uid, doc);
      return { how, until };
    },

    async gift(uid, id, base) {
      const doc = await read(uid);
      const v = liveVouchers(doc).find(x => x.id === id);
      if (!v) throw new RefError('선물할 수 있는 이용권이 아니에요.', 404);
      if (v.from !== 'earned') throw new RefError('선물받은 이용권은 다시 선물할 수 없어요.');
      if (v.status === 'gifting') return { url: `${base}/g/${v.giftCode}`, exp: v.giftExp };
      const code = randomBytes(12).toString('base64url');
      const exp = iso(Math.min(now() + GIFT_DAYS * DAY, Date.parse(v.exp)));
      await store.set(`gift:${code}`, { from: uid, voucherId: v.id, exp }, Math.ceil((Date.parse(exp) - now()) / 1000));
      v.status = 'gifting'; v.giftCode = code; v.giftExp = exp;
      await write(uid, doc);
      return { url: `${base}/g/${code}`, exp };
    },

    async cancelGift(uid, id) {
      const doc = await read(uid);
      const v = doc.vouchers.find(x => x.id === id && x.status === 'gifting');
      if (!v) throw new RefError('선물 중인 이용권이 아니에요.', 404);
      await store.del(`gift:${v.giftCode}`);
      v.status = 'new'; delete v.giftCode; delete v.giftExp;
      await write(uid, doc);
      return { ok: true };
    },

    /** 선물 링크 미리 보기(받기 전): 보낸 사람 별명과 기한 */
    async peekGift(code) {
      if (!GIFT_RE.test(code ?? '')) return null;
      const g = await store.get(`gift:${code}`);
      if (!g || Date.parse(g.exp) <= now()) return null;
      const a = await users.get(g.from);
      return a ? { fromName: a.name ?? '때마침 친구', exp: g.exp, from: g.from } : null;
    },

    async claimGift(uid, code) {
      const g = GIFT_RE.test(code ?? '') ? await store.get(`gift:${code}`) : null;
      if (!g || Date.parse(g.exp) <= now()) throw new RefError('받을 수 없는 선물 링크예요. 기간이 지났거나 이미 받았어요.', 404);
      if (g.from === uid) throw new RefError('내가 보낸 선물은 받을 수 없어요. 친구에게 링크를 보내 주세요.');
      const giver = await read(g.from);
      const v = giver.vouchers.find(x => x.id === g.voucherId && x.status === 'gifting' && x.giftCode === code);
      await store.del(`gift:${code}`);
      if (!v) throw new RefError('받을 수 없는 선물 링크예요. 보낸 분이 취소했어요.', 404);
      v.status = 'gifted'; v.giftedAt = iso(now()); delete v.giftCode;
      await write(g.from, giver);
      const doc = await read(uid);
      const mine = { id: `v_${randomBytes(6).toString('hex')}`, from: 'gift', at: iso(now()), exp: v.exp, status: 'new' };
      doc.vouchers.push(mine);
      await write(uid, doc);
      // 선물 링크로 들어온 새 사람은 보낸 사람이 추천인
      const giverCode = await ensureCode(g.from, giver);
      await this.trySet(uid, giverCode, 'gift');
      return { voucher: { id: mine.id, exp: mine.exp } };
    },

    /** 탈퇴: 코드·선물 링크를 지우고 추천인 목록에서 빠져요. */
    async forget(uid) {
      const doc = await read(uid);
      if (doc.code) await store.del(`refcode:${doc.code}`);
      for (const v of doc.vouchers) if (v.status === 'gifting' && v.giftCode) await store.del(`gift:${v.giftCode}`);
      if (doc.by) { const o = await read(doc.by); if (o.friends.includes(uid)) { o.friends = o.friends.filter(x => x !== uid); await write(doc.by, o); } }
      const all = (await store.get(REFERRERS)) ?? [];
      if (all.includes(uid)) await store.set(REFERRERS, all.filter(x => x !== uid));
    }
  };
}
