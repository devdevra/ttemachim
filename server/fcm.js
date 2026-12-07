// 안드로이드 앱 알림: Firebase Cloud Messaging HTTP v1.
// 앱(Capacitor)은 웹 푸시를 받지 못하므로(웹뷰에는 서비스 워커 푸시가 없음) 기기 FCM 토큰으로 보냅니다.
// 열쇠: FCM_SERVICE_ACCOUNT_JSON(Firebase 프로젝트의 서비스 계정 키 JSON 또는 base64). project_id는 키 안의 값을 씁니다.
// 문서(2026-12-07 확인): firebase.google.com/docs/cloud-messaging/send/v1-api
import { createSign } from 'node:crypto';
import { parseServiceAccount } from './billing.js';

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const FCM_TOKEN = /^[\w:.-]{20,4096}$/;

export class FcmError extends Error {
  constructor(message, { status = 502, gone = false } = {}) { super(message); this.statusCode = status; this.gone = gone; }
}

/** 서비스 계정으로 구글 접근 토큰을 받는 함수(한 시간 재사용). */
export function googleAccess({ serviceAccount: sa, scope, fetch: f = globalThis.fetch, now = () => Date.now() }) {
  let cached = null;
  return async () => {
    if (cached && cached.exp > now() + 60e3) return cached.token;
    const iat = Math.floor(now() / 1000), aud = sa.token_uri ?? 'https://oauth2.googleapis.com/token';
    const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iss: sa.client_email, scope, aud, iat, exp: iat + 3600 })}`;
    const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
    const r = await f(aud, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }).toString(), signal: AbortSignal.timeout(20_000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.access_token) throw new FcmError('구글 인증 실패');
    cached = { token: d.access_token, exp: now() + (d.expires_in ?? 3600) * 1000 };
    return cached.token;
  };
}

/** FCM_SERVICE_ACCOUNT_JSON이 없으면 null(앱 알림 꺼짐). 있으면 send(token, msg, { ttl, urgency }) */
export function createFcm({ raw, fetch: f = globalThis.fetch, now } = {}) {
  const sa = parseServiceAccount(raw);
  if (!sa?.project_id) return null;
  const access = googleAccess({ serviceAccount: sa, scope: SCOPE, fetch: f, now });
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
  return {
    projectId: sa.project_id,
    async send(token, msg, { ttl = 3600, urgency = 'normal' } = {}) {
      const message = {
        token,
        notification: { title: msg.title, body: msg.body },
        data: { url: String(msg.url ?? '/'), tag: String(msg.tag ?? '') },
        android: {
          ttl: `${Math.max(60, Math.round(ttl))}s`,
          priority: urgency === 'high' ? 'HIGH' : 'NORMAL',
          notification: { tag: msg.tag || undefined, channel_id: 'ttemachim' }
        }
      };
      const r = await f(url, { method: 'POST', headers: { authorization: `Bearer ${await access()}`, 'content-type': 'application/json' }, body: JSON.stringify({ message }), signal: AbortSignal.timeout(20_000) });
      if (r.ok) return true;
      const d = await r.json().catch(() => ({}));
      const code = d?.error?.details?.find?.(x => x.errorCode)?.errorCode ?? d?.error?.status;
      // 앱을 지웠거나 토큰이 바뀜 → 저장된 토큰을 지웁니다.
      const gone = r.status === 404 || code === 'UNREGISTERED' || (r.status === 400 && code === 'INVALID_ARGUMENT');
      throw new FcmError(`fcm ${r.status} ${code ?? ''}`.trim(), { status: gone ? 410 : r.status, gone });
    }
  };
}
