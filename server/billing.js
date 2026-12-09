// 정기결제: 안드로이드 앱(Capacitor) 안 구글 플레이 결제 하나만 씁니다(제이크 결정 2026-12-07, 토스 제거).
// 결제사와 이야기하는 곳은 이 파일뿐입니다.
// 모드
//   play  플레이 결제. PLAY_PACKAGE_NAME(또는 ANDROID_PACKAGE_NAME)과 PLAY_SERVICE_ACCOUNT_JSON이 있을 때.
//   fake  키 없이 흐름을 시험하는 가짜 플레이. TTEMACHIM_BILLING_FAKE=1이고 운영 배포가 아닐 때만.
//   off   둘 다 아니면 구독 버튼 대신 '준비 중'.
// 상품: 구독 상품 2개(월·연), 각각 기본 요금제 1개. 앱 플러그인은 상품 ID와 기본 요금제 ID를 함께 넘겨야 합니다.
// 흐름(2026-12-07 공식 문서 기준)
//   1. 앱의 네이티브 결제 플러그인(@capgo/native-purchases, Play Billing Library)이 구글 결제창을 띄움 → purchaseToken.
//      플러그인의 자동 승인은 끄고(autoAcknowledgePurchases:false) 서버가 확인한 뒤 승인합니다.
//   2. 서버가 토큰을 구글에 직접 물어 상태를 확인(purchases.subscriptionsv2.get)하고, 3일 안에 승인(purchases.subscriptions.acknowledge).
//      승인하지 않으면 구글이 환불하고 구독을 거둡니다.
//   3. 갱신·해지·만료·환불은 실시간 개발자 알림(RTDN, Pub/Sub 푸시)으로 오고, 알림은 "바뀌었다"는 신호일 뿐이라 매번 구글에 다시 물어 상태를 고칩니다.
//      developer.android.com/google/play/billing/rtdn-reference
//   4. 하루 한 번 크론이 기간이 지난 구독을 다시 물어(알림을 놓쳤을 때 대비) 정리합니다.
// 해지는 구글 플레이 구독 관리에서 사용자가 합니다. 탈퇴할 때만 서버가 다음 결제를 멈춥니다(subscriptionsv2.cancel).
import { createCipheriv, createDecipheriv, createHash, createHmac, createSign, randomBytes } from 'node:crypto';
import { PRICES, addPeriod } from './plans.js';
import { safeEqual } from './auth.js';

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const SUBS = 'billing:subs';
const DAY = 864e5;
export const DEFAULT_PRODUCTS = { month: 'ttemachim_month', year: 'ttemachim_year' };
export const DEFAULT_BASE_PLANS = { month: 'monthly', year: 'yearly' };
// 7일 무료 체험: 플레이 콘솔에서 월 구독 기본 요금제(monthly)에 만드는 혜택 ID. 자격(처음 구독하는 사람만)은 구글이 판단해요.
export const DEFAULT_TRIAL_OFFER = 'free-trial-7d';
export const TRIAL_DAYS = 7;

export function billingMode({ play, fake, production }) {
  if (play?.packageName && play?.serviceAccount?.client_email && play?.serviceAccount?.private_key) return 'play';
  if (fake && !production) return 'fake';
  return 'off';
}

/** PLAY_SERVICE_ACCOUNT_JSON: 서비스 계정 키 JSON 그대로이거나 base64. 틀리면 null. */
export function parseServiceAccount(raw) {
  if (!raw) return null;
  for (const text of [raw, (() => { try { return Buffer.from(raw, 'base64').toString('utf8'); } catch { return ''; } })()]) {
    try { const j = JSON.parse(text); if (j?.client_email && j?.private_key) return j; } catch {}
  }
  return null;
}

// 구매 토큰은 그 구독을 조회·해지할 수 있는 값이라 저장소에 그대로 두지 않습니다(AES-256-GCM).
function sealer(secret) {
  const key = createHash('sha256').update(`ttemachim:billing:${secret}`).digest();
  return {
    seal(text) { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]); return [iv, c.getAuthTag(), enc].map(b => b.toString('base64url')).join('.'); },
    open(box) { const [iv, tag, enc] = box.split('.').map(s => Buffer.from(s, 'base64url')); const d = createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag); return Buffer.concat([d.update(enc), d.final()]).toString('utf8'); }
  };
}

const err = (status, message, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

/** 플레이 구독 상태 → 우리 플랜 상태. 유예 기간(IN_GRACE_PERIOD)은 구글이 이용을 허락하므로 유료로 둡니다. */
export function planFromPlay(sub) {
  const line = sub.lineItems?.[0] ?? {};
  const s = sub.subscriptionState;
  const status = s === 'SUBSCRIPTION_STATE_ACTIVE' || s === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' ? 'active'
    : s === 'SUBSCRIPTION_STATE_CANCELED' ? 'canceled'
    : 'free'; // PENDING, PAUSED, ON_HOLD, EXPIRED, PENDING_PURCHASE_CANCELED
  // 무료 체험 중이면 offerPhase.freeTrial이 옴(subscriptionsv2, 2026-12 문서)
  const trial = !!line.offerPhase?.freeTrial;
  return { status, trial, offerId: line.offerDetails?.offerId ?? null, productId: line.productId ?? null, periodEnd: line.expiryTime ?? null, autoRenew: !!line.autoRenewingPlan?.autoRenewEnabled, state: s ?? null, grace: s === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', pending: s === 'SUBSCRIPTION_STATE_PENDING', test: !!sub.testPurchase };
}

export function createBilling({ store, plans, mode, play = {}, secret, fetch: f = globalThis.fetch, now = () => Date.now(), log = console }) {
  const box = sealer(secret ?? 'local');
  const products = { ...DEFAULT_PRODUCTS, ...(play.products ?? {}) };
  const basePlans = { ...DEFAULT_BASE_PLANS, ...(play.basePlans ?? {}) };
  const trialOffer = play.trialOffer ?? DEFAULT_TRIAL_OFFER;
  const periodOf = id => Object.keys(products).find(k => products[k] === id) ?? null;
  const tokKey = token => `play:tok:${createHash('sha256').update(String(token)).digest('hex')}`;
  // 구글에 넘기는 계정 표시(64자 이하). 우리 사용자 번호를 그대로 보내지 않습니다.
  const accountTag = uid => createHmac('sha256', `ttemachim:play:${secret ?? 'local'}`).update(uid).digest('hex').slice(0, 40);
  const fakeSubs = new Map(); // fake 모드: 토큰 → 구독(시험용)

  let access = null;
  async function accessToken() {
    if (access && access.exp > now() + 60e3) return access.token;
    const sa = play.serviceAccount, iat = Math.floor(now() / 1000);
    const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iss: sa.client_email, scope: SCOPE, aud: sa.token_uri ?? 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })}`;
    const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
    const r = await f(sa.token_uri ?? 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }).toString(), signal: AbortSignal.timeout(20_000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.access_token) throw err(502, '구글 결제 서버에 연결하지 못했어요.', 'play_auth');
    access = { token: d.access_token, exp: now() + (d.expires_in ?? 3600) * 1000 };
    return access.token;
  }
  async function playCall(method, path, body) {
    const r = await f(`${API}/${encodeURIComponent(play.packageName)}${path}`, { method, headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30_000) });
    const d = r.status === 204 ? {} : await r.json().catch(() => ({}));
    if (!r.ok) throw err(r.status === 404 || r.status === 400 || r.status === 410 ? 400 : 502, r.status === 404 || r.status === 410 ? '구글 플레이에서 이 구매를 찾지 못했어요.' : '구글 결제 서버에서 답이 오지 않았어요. 잠시 뒤에 다시 시도해 주세요.', `play_${r.status}`);
    return d;
  }
  const getSub = token => mode === 'fake' ? (fakeSubs.get(token) ?? Promise.reject(err(400, '구글 플레이에서 이 구매를 찾지 못했어요.'))) : playCall('GET', `/purchases/subscriptionsv2/tokens/${encodeURIComponent(token)}`);
  async function acknowledge(token, productId, uid) {
    if (mode === 'fake') { const s = fakeSubs.get(token); if (s) s.acknowledgementState = 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED'; return; }
    await playCall('POST', `/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(token)}:acknowledge`, { externalAccountIds: { obfuscatedAccountId: accountTag(uid) } });
  }

  const subs = async () => (await store.get(SUBS)) ?? [];
  const addSub = async uid => { const l = await subs(); if (!l.includes(uid)) await store.set(SUBS, [...l, uid]); };
  const dropSub = async uid => { const l = await subs(); if (l.includes(uid)) await store.set(SUBS, l.filter(x => x !== uid)); };

  /** 구글에서 받은 구독으로 그 사람의 플랜을 고칩니다. 승인이 안 됐으면 여기서 승인합니다. */
  async function apply(uid, token, sub) {
    const p = planFromPlay(sub);
    const period = periodOf(p.productId);
    if (!period) throw err(400, '때마침 구독 상품이 아니에요.');
    if (sub.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING' && p.status !== 'free') await acknowledge(token, p.productId, uid);
    const rec = await plans.raw(uid);
    const history = [...(rec.history ?? []), { at: new Date(now()).toISOString(), state: p.state, orderId: sub.lineItems?.[0]?.latestSuccessfulOrderId ?? null, test: p.test || undefined }].slice(-24);
    await plans.set(uid, { status: p.status, source: 'play', trial: p.trial || undefined, trialUsed: rec.trialUsed || p.trial || undefined, period, productId: p.productId, periodEnd: p.periodEnd, autoRenew: p.autoRenew, grace: p.grace || undefined, pending: p.pending || undefined, token: box.seal(token), consentAt: rec.consentAt ?? new Date(now()).toISOString(), history });
    await store.set(tokKey(token), uid);
    if (p.status === 'free') await dropSub(uid); else await addSub(uid);
    return p;
  }
  /** 토큰의 주인 찾기. 새 토큰이면 업그레이드·재구독 때 구글이 알려 주는 예전 토큰(linkedPurchaseToken)으로 찾습니다. */
  async function ownerOf(token, sub) {
    const direct = await store.get(tokKey(token));
    if (direct) return direct;
    return sub?.linkedPurchaseToken ? (await store.get(tokKey(sub.linkedPurchaseToken))) ?? null : null;
  }
  async function refresh(token) {
    const sub = await getSub(token);
    const uid = await ownerOf(token, sub);
    if (!uid) return null; // 아직 앱이 확인 요청을 보내지 않은 구매. 앱이 보내면 그때 묶습니다.
    return apply(uid, token, sub);
  }

  return {
    mode,
    products,
    basePlans,
    /** 화면에 보여 줄 구독 정보(토큰은 빼고). */
    async view(uid) {
      const p = await plans.get(uid), rec = await plans.raw(uid);
      // 체험 자격: 앱에서는 구글이 자격 있는 사람에게만 체험 혜택을 돌려줘요. 서버는 이 계정이 구독한 적이 없을 때만 안내해요.
      const trialEligible = !rec.productId && !rec.trialUsed && !p.paid;
      return { mode, prices: PRICES, products, basePlans, trialOffer, trialDays: TRIAL_DAYS, trialEligible, trial: !!rec.trial && p.paid, packageName: play.packageName ?? null, status: p.status, paid: p.paid, always: !!p.always, period: rec.period ?? null, until: p.until, periodEnd: rec.periodEnd ?? null, autoRenew: rec.autoRenew ?? null, grace: !!rec.grace, pending: !!rec.pending, source: rec.source ?? null };
    },
    /** 앱에서 결제를 마치거나 예전 구매를 되살릴 때: 토큰을 구글에 확인하고 이 사람에게 묶습니다. */
    async verify(uid, { purchaseToken, productId }) {
      if (mode === 'off') throw err(503, '결제가 아직 준비되지 않았어요.');
      const token = String(purchaseToken ?? '');
      if (!token || token.length > 4096) throw err(400, '구매 정보가 없어요.');
      if (productId && !periodOf(String(productId))) throw err(400, '때마침 구독 상품이 아니에요.');
      const sub = await getSub(token);
      const owner = await ownerOf(token, sub);
      // 한 구글 계정의 구독을 다른 때마침 계정이 가져가지 못하게 합니다.
      if (owner && owner !== uid) throw err(409, '이 구독은 다른 때마침 계정에 연결돼 있어요. 처음 구독한 계정으로 로그인해 주세요.');
      await apply(uid, token, sub);
      return this.view(uid);
    },
    /** 탈퇴: 다음 결제를 멈추고(사용자 요청 해지와 달리 되살릴 수 없음) 연결을 지웁니다. 실패해도 탈퇴는 진행합니다. */
    async forget(uid) {
      const rec = await plans.raw(uid);
      if (rec.token) {
        let token = null;
        try { token = box.open(rec.token); } catch {}
        if (token) {
          if (mode === 'play' && ['active', 'canceled'].includes(rec.status) && rec.autoRenew !== false) {
            try { await playCall('POST', `/purchases/subscriptionsv2/tokens/${encodeURIComponent(token)}:cancel`, { cancellationContext: { cancellationType: 'DEVELOPER_REQUESTED_STOP_PAYMENTS' } }); }
            catch (e) { log.error('[billing] 탈퇴 해지 실패', e.code ?? e.message); }
          }
          await store.del?.(tokKey(token));
        }
      }
      await dropSub(uid);
    },
    /**
     * 1달 무료이용권: 구글 결제일 미루기(purchases.subscriptionsv2.defer). 다음 결제일이 한 달 뒤로 밀려 그달 결제가 0원.
     * 구글 문서: 미루는 동안 구독은 유지되고 요금은 청구되지 않음, 한 번에 하루~1년. etag는 방금 읽은 구독 값.
     * developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2/defer
     */
    async defer(uid) {
      if (mode === 'off') throw err(503, '결제가 아직 준비되지 않았어요.');
      const rec = await plans.raw(uid);
      if (rec.source !== 'play' || !rec.token) throw err(400, '구글 플레이 구독이 없어요.');
      const token = box.open(rec.token);
      const sub = await getSub(token);
      const line = sub.lineItems?.[0] ?? {};
      if (sub.subscriptionState !== 'SUBSCRIPTION_STATE_ACTIVE' || !line.autoRenewingPlan?.autoRenewEnabled) throw err(409, '자동 결제 중인 구독에서만 결제일을 미룰 수 있어요.');
      const to = addPeriod(line.expiryTime, 'month');
      const seconds = Math.round((Date.parse(to) - Date.parse(line.expiryTime)) / 1000);
      if (mode === 'fake') { line.expiryTime = to; }
      else await playCall('POST', `/purchases/subscriptionsv2/tokens/${encodeURIComponent(token)}:defer`, { deferralContext: { etag: sub.etag, deferDuration: `${seconds}s` } });
      const p = await apply(uid, token, await getSub(token));
      return { periodEnd: p.periodEnd };
    },
    /** 하루 한 번: 기간이 지난 구독을 구글에 다시 물어 갱신·만료를 반영합니다. */
    async runDaily() {
      const out = { checked: 0, ended: 0, failed: 0 };
      for (const uid of await subs()) {
        const rec = await plans.raw(uid);
        if (!rec.token || !(Date.parse(rec.periodEnd) <= now())) continue;
        try {
          out.checked++;
          const p = await apply(uid, box.open(rec.token), await getSub(box.open(rec.token)));
          if (p.status === 'free') out.ended++;
        } catch (e) { out.failed++; log.error('[billing] 다시 확인 실패', uid, e.code ?? e.message); }
      }
      return out;
    },
    /**
     * 실시간 개발자 알림(Pub/Sub 푸시). 주소의 ?token=이 PLAY_RTDN_TOKEN과 같아야 받습니다.
     * 알림 내용은 믿지 않고 토큰만 꺼내 구글에 다시 물어보므로, 가짜 알림이 와도 유료가 되지는 않습니다.
     * 처리하지 못하면 5xx를 돌려 Pub/Sub이 다시 보내게 합니다.
     */
    async rtdn(raw, queryToken) {
      if (!play.rtdnToken || !safeEqual(String(queryToken ?? ''), play.rtdnToken)) return { status: 401 };
      let msg, n;
      try { msg = JSON.parse(raw).message; n = JSON.parse(Buffer.from(msg.data, 'base64').toString('utf8')); } catch { return { status: 400 }; }
      if (n.packageName && play.packageName && n.packageName !== play.packageName) return { status: 200 };
      if (msg.messageId && await store.get(`play:msg:${msg.messageId}`)) return { status: 200 };
      const token = n.subscriptionNotification?.purchaseToken ?? (n.voidedPurchaseNotification?.productType === 1 ? n.voidedPurchaseNotification.purchaseToken : null);
      if (token) {
        try { await refresh(token); }
        catch (e) { if (e.status === 400) log.error('[billing] 알림 토큰 확인 실패', e.code ?? e.message); else return { status: 503 }; }
      }
      if (msg.messageId) await store.set(`play:msg:${msg.messageId}`, 1, 7 * DAY / 1000);
      return { status: 200 };
    },
    /** fake 모드 전용: 시험에서 구글 쪽 구독을 만들고 바꿉니다. */
    _fake: mode === 'fake' ? {
      buy(token, productId, { state = 'SUBSCRIPTION_STATE_ACTIVE', trial = false, expiry = new Date(now() + (trial ? TRIAL_DAYS : 30) * DAY).toISOString(), linked } = {}) {
        fakeSubs.set(token, { subscriptionState: state, acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING', linkedPurchaseToken: linked, testPurchase: {}, lineItems: [{ productId, expiryTime: expiry, offerPhase: trial ? { freeTrial: {} } : { basePrice: {} }, offerDetails: { basePlanId: 'monthly', ...(trial ? { offerId: trialOffer } : {}) }, autoRenewingPlan: { autoRenewEnabled: state === 'SUBSCRIPTION_STATE_ACTIVE' }, latestSuccessfulOrderId: `GPA.fake-${fakeSubs.size}` }] });
      },
      set(token, patch) { const s = fakeSubs.get(token); Object.assign(s, patch.top ?? {}); Object.assign(s.lineItems[0], patch.line ?? {}); },
      get: token => fakeSubs.get(token)
    } : undefined
  };
}
