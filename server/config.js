// 환경 변수 -> createApp 설정. 내 컴퓨터(server/index.js)와 Vercel(api/index.js)이 함께 씁니다.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { storeFromEnv } from './store.js';
import { SERVICE_MODEL } from '../src/ai/claude.js';

export function configFromEnv(env = process.env, { defaultUrl, vercel = false } = {}) {
  const store = storeFromEnv(env);
  // 공개 주소. Vercel은 프로덕션 도메인을 VERCEL_PROJECT_PRODUCTION_URL(프로토콜 없음)로 알려 주지만, 커넥터 주소가 바뀌지 않게 직접 정하는 것을 권합니다.
  const publicUrl = (env.TTEMACHIM_PUBLIC_URL ?? (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : defaultUrl))?.replace(/\/+$/, '');
  return {
    store,
    publicUrl,
    dataFile: store.persistent ? undefined : (env.TTEMACHIM_DATA ?? join(dirname(fileURLToPath(import.meta.url)), '..', '.data', 'state.json')),
    ownerPassword: env.TTEMACHIM_OWNER_PASSWORD || undefined,
    secret: env.TTEMACHIM_SECRET,
    mcpToken: env.TTEMACHIM_MCP_TOKEN || undefined,
    // 소셜 로그인. 구글: Google Cloud 콘솔 OAuth 클라이언트(웹 애플리케이션), 카카오: 카카오디벨로퍼스 REST API 키.
    // 돌아올 주소로 <공개 주소>/auth/google/callback, <공개 주소>/auth/kakao/callback 을 등록합니다.
    social: {
      ...(env.GOOGLE_CLIENT_ID ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } } : {}),
      ...(env.KAKAO_REST_API_KEY ? { kakao: { clientId: env.KAKAO_REST_API_KEY, clientSecret: env.KAKAO_CLIENT_SECRET || undefined, adminKey: env.KAKAO_ADMIN_KEY || undefined } } : {})
    },
    aiDailyLimit: env.TTEMACHIM_AI_DAILY_LIMIT ? Number(env.TTEMACHIM_AI_DAILY_LIMIT) : 30,
    trustProxy: vercel,
    // 서비스 AI: 운영자 키(ANTHROPIC_API_KEY)가 있으면 Claude Haiku 5.5, 없으면 체험 모드. 키는 SDK가 환경 변수에서 직접 읽습니다.
    ai: env.ANTHROPIC_API_KEY ? { kind: 'claude', model: env.TTEMACHIM_AI_MODEL || SERVICE_MODEL, effort: env.TTEMACHIM_AI_EFFORT || 'medium' } : { kind: 'demo' },
    ...(env.TTEMACHIM_TODAY ? { today: () => env.TTEMACHIM_TODAY } : {})
  };
}
