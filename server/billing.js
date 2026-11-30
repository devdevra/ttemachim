// 정기결제. 결제사와 이야기하는 곳은 이 파일뿐입니다.
// 모드
//   toss  토스페이먼츠 자동결제(빌링). TOSS_SECRET_KEY가 있을 때.
//   fake  키 없이 흐름을 시험하는 가짜 결제. TTEMACHIM_BILLING_FAKE=1이고 운영 배포가 아닐 때만(누구나 공짜로 유료가 되면 안 되므로).
//   off   둘 다 아니면 구독 버튼이 '준비 중'으로 보입니다.
// 토스는 매달 알아서 청구하지 않으므로, 하루 한 번 크론(runDaily)이 결제일이 된 사람을 결제합니다.
// 근거: 5단계 설계 문서, docs.tosspayments.com/guides/v2/billing, /reference(자동결제 승인, 빌링키 발급·삭제), /reference/using-api/webhook-events.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { addPeriod, effectivePlan, GRACE_DAYS, PRICES } from './plans.js';
import { randomToken } from './auth.js';

const TOSS_API = 'https://api.tosspayments.com';
const SUBS = 'billing:subs';
const ORDER_NAME = { month: '때마침 유료 플랜 1개월', year: '때마침 유료 플랜 1년' };

export function billingMode({ toss, fake, production }) {
  if (toss?.secretKey && toss?.clientKey) return 'toss';
  if (fake && !production) return 'fake';
  return 'off';
}

// 빌링키는 카드 결제 권한이라 저장소에 그대로 두지 않습니다(AES-256-GCM, 키는 운영 비밀값에서 유도).
function sealer(secret) {
  const key = createHash('sha256').update(`ttemachim:billing:${secret}`).digest();
  return {
    seal(text) { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]); return [iv, c.getAuthTag(), enc].map(b => b.toString('base64url')).join('.'); },
    open(box) { const [iv, tag, enc] = box.split('.').map(s => Buffer.from(s, 'base64url')); const d = createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag); return Buffer.concat([d.update(enc), d.final()]).toString('utf8'); }
  };
}

export function createBilling({ store, plans, mode, toss = {}, secret, fetch: f = globalThis.fetch, now = () => Date.now(), log = console }) {
  const box = sealer(secret ?? 'local');
  const auth = toss.secretKey ? `Basic ${Buffer.from(`${toss.secretKey}:`).toString('base64')}` : null;
  const iso = () => new Date(now()).toISOString();

  async function tossCall(method, path, body) {
    const res = await f(`${TOSS_API}${path}`, { method, headers: { authorization: auth, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(65_000) });
    const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.message ?? `토스페이먼츠 오류 ${res.status}`); e.code = data.code ?? 'toss_error'; e.status = res.status; throw e; }
    return data;
  }
  const subs = async () => (await store.get(SUBS)) ?? [];
  const addSub = async uid => { const l = await subs(); if (!l.includes(uid)) await store.set(SUBS, [...l, uid]); };
  const dropSub = async uid => { const l = await subs(); if (l.includes(uid)) await store.set(SUBS, l.filter(x => x !== uid)); };

  /** 한 번 결제. 같은 사람·같은 결제일이면 orderId가 같아 두 번 청구되지 않습니다. */
  async function chargeOnce(uid, rec, dueIso) {
    const amount = PRICES[rec.period];
    const orderId = `tm-${uid}-${dueIso.slice(0, 10)}`.slice(0, 64);
    if (mode === 'fake') return { orderId, amount, approvedAt: iso(), method: 'fake' };
    const r = await tossCall('POST', `/v1/billing/${encodeURIComponent(box.open(rec.billingKey))}`, { amount, customerKey: rec.customerKey, orderId, orderName: ORDER_NAME[rec.period] });
    return { orderId, amount, approvedAt: r.approvedAt ?? iso(), paymentKey: r.paymentKey ?? null, method: 'toss' };
  }
  async function removeKey(rec) {
    if (mode !== 'toss' || !rec?.billingKey) return;
    try { await tossCall('DELETE', `/v1/billing/${encodeURIComponent(box.open(rec.billingKey))}`); } catch (e) { log.error('[billing] 빌링키 삭제 실패', e.code ?? e.message); }
  }
  const pushHistory = (rec, item) => [...(rec.history ?? []), item].slice(-24);

  return {
    mode,
    /** 화면에 보여 줄 구독 정보(빌링키와 고객 키는 빼고). */
    async view(uid) {
      const p = await plans.get(uid), rec = await plans.raw(uid);
      return { mode, prices: PRICES, status: p.status, paid: p.paid, always: !!p.always, period: rec.period ?? null, until: p.until, periodEnd: rec.periodEnd ?? null, card: rec.card ?? null, graceDays: GRACE_DAYS };
    },
    /** 구독 시작. toss면 카드 등록 창을 열 값을, fake면 바로 결제 완료. */
    async start(uid, period) {
      if (!PRICES[period]) throw Object.assign(new Error('기간은 month나 year예요.'), { status: 400 });
      if (mode === 'off') throw Object.assign(new Error('결제가 아직 준비되지 않았어요.'), { status: 503 });
      const cur = await plans.get(uid);
      if (cur.paid && cur.status !== 'canceled') throw Object.assign(new Error('이미 유료 플랜을 쓰고 있어요.'), { status: 409 });
      const rec = await plans.raw(uid);
      const customerKey = rec.customerKey ?? `tmc_${randomToken(24)}`;
      await plans.set(uid, { ...rec, customerKey, pendingPeriod: period });
      if (mode === 'fake') return this.confirm(uid, { authKey: 'fake', customerKey });
      return { mode, clientKey: toss.clientKey, customerKey, amount: PRICES[period], orderName: ORDER_NAME[period] };
    },
    /** 카드 등록 창에서 돌아온 authKey로 빌링키를 받고 첫 결제. */
    async confirm(uid, { authKey, customerKey }) {
      const rec = await plans.raw(uid);
      if (!rec.pendingPeriod || !customerKey || customerKey !== rec.customerKey) throw Object.assign(new Error('구독 요청을 찾지 못했어요. 처음부터 다시 해 주세요.'), { status: 400 });
      let billingKey, card = null;
      if (mode === 'toss') {
        const b = await tossCall('POST', '/v1/billing/authorizations/issue', { authKey, customerKey });
        billingKey = box.seal(b.billingKey);
        // 2024-06-01 버전부터 card.issuerCode, card.number(일부 가림)만 옵니다.
        card = b.card ? { issuerCode: b.card.issuerCode ?? null, last4: /\d{4}$/.exec(String(b.card.number ?? ''))?.[0] ?? null, type: b.card.cardType ?? null } : null;
      } else billingKey = box.seal('fake');
      const start = iso(), period = rec.pendingPeriod;
      const next = { ...rec, billingKey, card, period, pendingPeriod: undefined };
      try {
        const pay = await chargeOnce(uid, next, start);
        await plans.set(uid, { ...next, status: 'active', periodStart: start, periodEnd: addPeriod(start, period), consentAt: start, history: pushHistory(rec, { ...pay, ok: true }) });
      } catch (e) {
        await removeKey(next);
        await plans.set(uid, { ...rec, pendingPeriod: undefined });
        throw Object.assign(new Error(`첫 결제가 되지 않았어요. ${e.message}`), { status: 402 });
      }
      await addSub(uid);
      return this.view(uid);
    },
    /** 해지: 이번 기간 끝까지는 쓰고 다음 결제는 하지 않음. 확인은 화면에서 한 번만. */
    async cancel(uid) {
      const rec = await plans.raw(uid);
      if (!['active', 'past_due'].includes(rec.status)) throw Object.assign(new Error('해지할 구독이 없어요.'), { status: 409 });
      await plans.set(uid, { ...rec, status: rec.status === 'past_due' ? 'free' : 'canceled', canceledAt: iso() });
      if (rec.status === 'past_due') { await removeKey(rec); await dropSub(uid); }
      return this.view(uid);
    },
    /** 해지 취소(기간이 남아 있을 때). */
    async resume(uid) {
      const rec = await plans.raw(uid);
      if (rec.status !== 'canceled' || !(Date.parse(rec.periodEnd) > now())) throw Object.assign(new Error('다시 이어 갈 구독이 없어요. 새로 구독해 주세요.'), { status: 409 });
      await plans.set(uid, { ...rec, status: 'active', canceledAt: undefined });
      return this.view(uid);
    },
    /** 탈퇴: 빌링키를 지우고 목록에서 뺌(플랜 기록은 users.remove가 지움). */
    async forget(uid) { await removeKey(await plans.raw(uid)); await dropSub(uid); },
    /** 하루 한 번: 결제일이 된 구독 결제, 실패 재시도, 끝난 구독 정리. */
    async runDaily() {
      const out = { charged: 0, failed: 0, ended: 0 };
      for (const uid of await subs()) {
        const rec = await plans.raw(uid);
        const due = Date.parse(rec.periodEnd) <= now();
        try {
          if (rec.status === 'canceled' && due) { await removeKey(rec); await plans.set(uid, { ...rec, status: 'free', billingKey: undefined }); await dropSub(uid); out.ended++; continue; }
          if (rec.status === 'free') { await dropSub(uid); continue; }
          if (!(rec.status === 'past_due' || (rec.status === 'active' && due))) continue;
          try {
            const pay = await chargeOnce(uid, rec, rec.periodEnd);
            await plans.set(uid, { ...rec, status: 'active', pastDueSince: undefined, periodStart: rec.periodEnd, periodEnd: addPeriod(rec.periodEnd, rec.period), history: pushHistory(rec, { ...pay, ok: true }) });
            out.charged++;
          } catch (e) {
            out.failed++;
            const since = rec.pastDueSince ?? iso();
            const fail = { ok: false, at: iso(), code: e.code ?? 'error' };
            if (!effectivePlan({ status: 'past_due', pastDueSince: since }, now()).paid) {
              await removeKey(rec); await plans.set(uid, { ...rec, status: 'free', billingKey: undefined, history: pushHistory(rec, fail) }); await dropSub(uid); out.ended++;
            } else await plans.set(uid, { ...rec, status: 'past_due', pastDueSince: since, history: pushHistory(rec, fail) });
          }
        } catch (e) { log.error('[billing] 처리 실패', uid, e.message); }
      }
      return out;
    },
    /** 웹훅: BILLING_DELETED만 처리. 서명(HMAC SHA-256)과 5분 시각 차이를 확인합니다. */
    async webhook(raw, headers) {
      if (!toss.webhookSecret) return { ok: false, status: 404 };
      const sigHeader = headers['tosspayments-webhook-signature'] ?? '', at = headers['tosspayments-webhook-transmission-time'] ?? '';
      if (!at || Math.abs(now() - Date.parse(at)) > 5 * 60e3) return { ok: false, status: 400 };
      // 문서: `{본문}:{전송 시각}`을 보안 키로 HMAC SHA-256, 헤더의 v1: 뒤 값(쉼표로 여러 개)을 base64로 풀어 하나라도 같으면 정상.
      const expected = createHmac('sha256', toss.webhookSecret).update(`${raw}:${at}`).digest();
      const sigs = sigHeader.split(',').map(s => s.trim()).filter(s => s.startsWith('v1:')).map(s => Buffer.from(s.slice(3), 'base64'));
      if (!sigs.some(b => b.length === expected.length && timingSafeEqual(b, expected))) return { ok: false, status: 401 };
      const evt = JSON.parse(raw);
      if (evt.eventType !== 'BILLING_DELETED') return { ok: true, status: 200 };
      for (const uid of await subs()) {
        const rec = await plans.raw(uid);
        if (rec.billingKey && box.open(rec.billingKey) === evt.data?.billingKey) {
          // 카드사·고객이 빌링키를 지움: 이번 기간 끝까지 쓰고 다음 결제 없음.
          await plans.set(uid, { ...rec, status: rec.status === 'active' ? 'canceled' : rec.status, billingKey: undefined, canceledAt: iso() });
        }
      }
      return { ok: true, status: 200 };
    }
  };
}
