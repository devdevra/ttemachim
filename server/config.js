// 환경 변수 -> createApp 설정. 내 컴퓨터(server/index.js)와 Vercel(api/index.js)이 함께 씁니다.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { storeFromEnv } from './store.js';
import { SERVICE_MODEL } from '../src/ai/claude.js';
import { parseServiceAccount } from './billing.js';

export function configFromEnv(env = process.env, { defaultUrl, vercel = false } = {}) {
  const store = storeFromEnv(env);
  // 공개 주소. Vercel은 프로덕션 도메인을 VERCEL_PROJECT_PRODUCTION_URL(프로토콜 없음)로 알려 주지만, 커넥터 주소가 바뀌지 않게 직접 정하는 것을 권합니다.
  const publicUrl = (env.TTEMACHIM_PUBLIC_URL ?? (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : defaultUrl))?.replace(/\/+$/, '');
  return {
    store,
    publicUrl,
    dataFile: store.persistent ? undefined : (env.TTEMACHIM_DATA ?? join(dirname(fileURLToPath(import.meta.url)), '..', '.data', 'state.json')),
    ownerPassword: env.TTEMACHIM_OWNER_PASSWORD || undefined,
    // 구글 플레이 심사 전용 비밀번호. 앱의 '운영자 로그인' 칸에 넣으면 심사용 계정('review', 유료 켜짐)으로 들어가요.
    reviewPassword: env.TTEMACHIM_REVIEW_PASSWORD || undefined,
    // 사용 숫자 화면을 볼 수 있는 계정 번호(쉼표로). 비밀번호 로그인 운영자는 늘 볼 수 있어요.
    // 프리런칭(웹 체험): 저장된 설정이 없을 때 이 코드로 열린 상태로 시작. TTEMACHIM_PRELAUNCH=off는 비상 종료.
    prelaunch: { code: (env.TTEMACHIM_PRELAUNCH_CODE ?? '').trim().toUpperCase() || null, off: env.TTEMACHIM_PRELAUNCH === 'off', url: (env.TTEMACHIM_PRELAUNCH_URL ?? '').trim().replace(/\/+$/, '') || null },
    adminUids: (env.TTEMACHIM_ADMIN_UIDS ?? '').split(',').map(s => s.trim()).filter(Boolean),
    secret: env.TTEMACHIM_SECRET,
    mcpToken: env.TTEMACHIM_MCP_TOKEN || undefined,
    // 소셜 로그인. 구글: Google Cloud 콘솔 OAuth 클라이언트(웹 애플리케이션), 카카오: 카카오디벨로퍼스 REST API 키.
    // 돌아올 주소로 <공개 주소>/auth/google/callback, <공개 주소>/auth/kakao/callback 을 등록합니다.
    // KAKAO_APP_ID(카카오디벨로퍼스 앱 ID 숫자)가 있으면 안드로이드 앱의 '카카오톡으로 로그인'(네이티브 SDK)도 켜집니다.
    social: {
      ...(env.GOOGLE_CLIENT_ID ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } } : {}),
      ...(env.KAKAO_REST_API_KEY ? { kakao: { clientId: env.KAKAO_REST_API_KEY, clientSecret: env.KAKAO_CLIENT_SECRET || undefined, adminKey: env.KAKAO_ADMIN_KEY || undefined, appId: (env.KAKAO_APP_ID ?? '').trim() || undefined } } : {})
    },
    ...(env.TTEMACHIM_AI_DAILY_LIMIT ? { aiDailyLimit: Number(env.TTEMACHIM_AI_DAILY_LIMIT) } : {}),
    aiLimits: { free: Number(env.TTEMACHIM_AI_FREE_LIMIT || 10), paid: Number(env.TTEMACHIM_AI_PAID_LIMIT || 50) },
    // 결제: 안드로이드 앱 안 구글 플레이 결제만(제이크 결정 2026-12-07). 패키지 이름과 서비스 계정 키가 있으면 켜지고, 없으면 꺼짐.
    // TTEMACHIM_BILLING_FAKE=1은 운영 배포가 아닐 때만 가짜 결제.
    billing: {
      play: {
        packageName: env.PLAY_PACKAGE_NAME || env.ANDROID_PACKAGE_NAME || env.TWA_PACKAGE_NAME || undefined,
        serviceAccount: parseServiceAccount(env.PLAY_SERVICE_ACCOUNT_JSON),
        products: { ...(env.PLAY_PRODUCT_MONTH ? { month: env.PLAY_PRODUCT_MONTH } : {}), ...(env.PLAY_PRODUCT_YEAR ? { year: env.PLAY_PRODUCT_YEAR } : {}) },
        ...(env.PLAY_TRIAL_OFFER ? { trialOffer: env.PLAY_TRIAL_OFFER } : {}),
        basePlans: { ...(env.PLAY_PLAN_MONTH ? { month: env.PLAY_PLAN_MONTH } : {}), ...(env.PLAY_PLAN_YEAR ? { year: env.PLAY_PLAN_YEAR } : {}) },
        rtdnToken: env.PLAY_RTDN_TOKEN || undefined
      },
      fake: env.TTEMACHIM_BILLING_FAKE === '1',
      // Vercel의 미리보기도 운영과 같은 Redis를 쓰므로 Vercel 위에서는 가짜 결제를 막습니다.
      production: !!env.VERCEL || vercel
    },
    cronSecret: env.CRON_SECRET || undefined,
    // 안드로이드 앱 연결(/.well-known/assetlinks.json): 패키지 이름과 플레이 콘솔 '앱 서명 키'의 SHA-256 지문(여러 개면 쉼표로). 업로드 키 지문도 넣으면 내부 테스트 설치본도 주소창 없이 열립니다.
    // 안드로이드 앱 알림(FCM HTTP v1): Firebase 서비스 계정 키 JSON(또는 base64). 없으면 앱 알림 꺼짐.
    fcmKey: env.FCM_SERVICE_ACCOUNT_JSON || undefined,
    twa: { packageName: env.ANDROID_PACKAGE_NAME || env.TWA_PACKAGE_NAME || undefined, fingerprints: (env.ANDROID_SHA256_FINGERPRINTS ?? env.TWA_SHA256_FINGERPRINTS ?? '').split(',').map(s => s.trim().toUpperCase()).filter(s => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s)) },
    // 날씨: 공공데이터포털 '기상청_단기예보 조회서비스' 인증키. 없으면 날씨 기능이 꺼집니다.
    kmaKey: env.KMA_SERVICE_KEY || undefined,
    ...(env.KMA_ENDPOINT ? { kmaEndpoint: env.KMA_ENDPOINT } : {}),
    trustProxy: vercel,
    // 서비스 AI: 운영자 키(ANTHROPIC_API_KEY)가 있으면 Claude Haiku 5.5, 없으면 체험 모드. 키는 SDK가 환경 변수에서 직접 읽습니다.
    ai: env.ANTHROPIC_API_KEY ? { kind: 'claude', model: env.TTEMACHIM_AI_MODEL || SERVICE_MODEL, effort: env.TTEMACHIM_AI_EFFORT || 'medium' } : { kind: 'demo' },
    ...(env.TTEMACHIM_TODAY ? { today: () => env.TTEMACHIM_TODAY } : {})
  };
}
