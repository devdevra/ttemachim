# 때마침 (ttemachim)

사주 흐름을 참고해 일정을 돕는 AI 비서 '마침이'의 서비스 코드입니다.

## 지금 들어 있는 것

| 위치 | 내용 |
|---|---|
| `server/` | 웹 서버(의존성 없음). 대화, 승인 API와 화면 제공. |
| `server/mcp.js` | MCP 서버(`/mcp`, Streamable HTTP). Claude 같은 AI 앱에서 때마침 일정을 다룹니다. |
| `server/oauth.js` | MCP용 OAuth 2.1 권한 서버(메타데이터, 동적 등록, PKCE, 토큰 교체). |
| `server/auth.js` | 사용자별 세션 쿠키, 운영자 비밀번호 로그인, 공용 보안 도우미. |
| `server/social.js` | 구글·카카오 로그인(인가 코드 방식, state·nonce·PKCE). |
| `server/users.js` | 계정과 사용자별 저장 공간(`user:<아이디>:*`), 탈퇴. |
| `server/store.js` | 저장소. 내 컴퓨터는 메모리와 파일, 배포는 Upstash Redis. |
| `api/index.js`, `vercel.json` | Vercel 배포 입구. |
| `public/` | 화면: 오늘, 마침이 대화와 승인 카드, 연동(MCP 연결 버튼). |
| `src/engine/` | 계산 엔진 v4. 연주·월주·일주·시주, 1900-02-05부터 2100-12-31까지. |
| `src/ai/` | 모델 연결. 체험 모드(키 없음), Claude(공식 SDK), OpenAI 호환 주소(OpenAI, Gemini, OpenRouter, 직접 추가). |
| `src/assistant/` | 비서 루프와 제안 → 승인 → 적용 규칙. |
| `scripts/gen-terms.mjs` | 절입 시각 표 생성기(astronomy-engine). |
| `test/` | 엔진 교차 검증과 비서·어댑터 테스트. |

아직 없는 것: 여러 사용자(지금은 주인 한 사람, 비밀번호 로그인), 외부 캘린더 연동, 결제.

## 실행

```bash
npm install
npm test
npm start          # http://127.0.0.1:8787
```

처음에는 체험 모드로 켜집니다. "다음 주에 김 대표님이랑 미팅 잡아 줘"처럼 말하면 승인 카드가 뜨고, 고른 시간만 일정에 들어갑니다. 서버에 `ANTHROPIC_API_KEY`를 넣고 켜면 마침이가 Claude Haiku 5.5로 자유롭게 대화합니다.

- 일정과 제안은 `.data/state.json`에 저장됩니다(`TTEMACHIM_DATA`로 위치 변경). AI 키는 환경 변수로만 받고 저장하지 않습니다.
- `TTEMACHIM_TODAY=2026-11-29`로 날짜를 고정할 수 있습니다(시연·테스트용).
- 기본으로 `127.0.0.1`에만 열립니다. `TTEMACHIM_OWNER_PASSWORD`를 설정하지 않았다면 `HOST`를 바꿔 외부에 열지 마세요.

## 계산 엔진의 기준

- 연주와 월주는 절입 시각과 실제 시점을 비교합니다. 절입 표는 astronomy-engine 2.1.19로 만들었습니다.
- 일주는 율리우스 적일로 계산합니다. 기준점은 1900-01-01 甲戌, 2000-01-01 戊午입니다.
- 한국 표준시 변경(+8:30 시기)과 서머타임은 실행 환경의 `Asia/Seoul` tz 데이터를 따릅니다.
- `dayRollover`: `midnight`(자정에 일주가 바뀜, 야자시 구분) 또는 `zi23`(23시에 바뀜). 기본값은 임시로 `midnight`이며 확정 전입니다.
- `clock`: `civil`(벽시계) 또는 `meanSolar`(경도 기준 평균태양시, 균시차 미반영). 기본값은 임시로 `civil`이며 확정 전입니다.
- 검증: lunar-javascript 1.7.8과 1900~2100년 무작위 20,000 시점에서 네 기둥이 모두 일치합니다(절입 2분 이내 시점은 비교에서 제외하고 `nearTermBoundary`로 표시).

## AI 앱에서 쓰기 (MCP)

`npm start` 후 `http://127.0.0.1:8787/mcp`가 MCP 서버입니다. 도구는 `today`, `list_events`, `get_day_pillars`, `propose_event`, `list_pending_proposals` 다섯 가지이고, 승인 도구는 없습니다. AI 앱에서 후보를 올리면 때마침 화면의 대화 탭에 승인 카드가 뜹니다.

- 내 컴퓨터의 Claude Code: `claude mcp add --transport http ttemachim http://127.0.0.1:8787/mcp`
- 토큰 없이 켜면 내 컴퓨터 주소로 온 요청만 받습니다. `TTEMACHIM_MCP_TOKEN`을 설정하면 `Authorization: Bearer <토큰>`이 필요합니다.
- claude.ai, ChatGPT 같은 원격 커넥터는 OAuth 2.1 로그인으로 붙습니다. `TTEMACHIM_OWNER_PASSWORD`를 설정하면 켜집니다. 커넥터 주소는 `<공개 주소>/mcp`이고, 연결할 때 때마침 동의 화면에서 비밀번호를 넣고 허용하면 됩니다.

### OAuth 구현 요약

MCP 인증 규격(modelcontextprotocol.io, 2026-07-28판)과 Claude 커넥터 안내를 따랐습니다.

| 항목 | 내용 |
|---|---|
| 401 응답 | `WWW-Authenticate: Bearer resource_metadata="<공개 주소>/.well-known/oauth-protected-resource/mcp", scope="schedule"` |
| 보호 리소스 메타데이터 (RFC 9728) | `/.well-known/oauth-protected-resource`, `…/mcp`. `resource`는 `<공개 주소>/mcp` |
| 권한 서버 메타데이터 (RFC 8414) | `/.well-known/oauth-authorization-server`. `issuer`는 공개 주소 그대로 |
| 클라이언트 등록 | 동적 등록(RFC 7591)만. CIMD는 서버가 외부 주소를 가져가야 해서(SSRF 위험) 광고하지 않음. claude.ai는 이때 DCR로 넘어감 |
| 돌아갈 주소 | https 또는 localhost만. 정확히 일치, 루프백만 포트 무시(RFC 8252) |
| PKCE | S256 필수 |
| 토큰 | 무작위 문자열, 저장소엔 해시만. 액세스 1시간, 리프레시 30일, 리프레시는 쓸 때마다 교체. 죽은 토큰은 `invalid_grant` |
| 대상 확인 | 토큰은 이 서버의 `/mcp`에만 유효(RFC 8707 `resource`) |
| 동의 화면 | 서명된 요청 꾸러미, 다른 사이트 폼 거절, 프레임 금지, 비밀번호 15분 10회 제한 |

테스트(`test/oauth.test.js`)는 공식 MCP SDK 클라이언트로 401부터 발견, 등록, 동의, 토큰, 도구 호출, 교체, 폐기까지 확인합니다.

## 배포 (Vercel)

화면(`public/`)은 Vercel CDN이 주고, `/api`, `/mcp`, `/oauth`, `/.well-known`, `/login`, `/logout`은 `api/index.js` 함수 하나가 받습니다. 함수는 요청 사이에 메모리를 나누지 않아서 일정, 로그인 코드, 토큰은 Upstash Redis에 둡니다.

1. Vercel에서 이 저장소로 프로젝트를 만듭니다(프레임워크 Other, 빌드 명령 없음).
2. Marketplace에서 Upstash Redis를 프로젝트에 연결합니다. `KV_REST_API_URL`/`KV_REST_API_TOKEN` 또는 `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`이 자동으로 들어옵니다.
3. 환경 변수를 넣습니다.

| 이름 | 값 |
|---|---|
| `TTEMACHIM_OWNER_PASSWORD` | 운영자 비밀번호 로그인. 저장소가 Redis면 이것이나 소셜 로그인 중 하나는 필수 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | 구글 로그인. Google Cloud 콘솔의 OAuth 클라이언트(웹 애플리케이션). 승인된 리디렉션 URI: `<공개 주소>/auth/google/callback` |
| `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET` | 카카오 로그인. 카카오디벨로퍼스 앱의 REST API 키와 클라이언트 시크릿. Redirect URI: `<공개 주소>/auth/kakao/callback` |
| `KAKAO_ADMIN_KEY` | 선택. 있으면 탈퇴할 때 카카오 연결 끊기(unlink)를 함께 함 |
| `TTEMACHIM_AI_DAILY_LIMIT` | 선택. 한 사람의 하루 AI 대화 횟수(기본 30) |
| `TTEMACHIM_SECRET` | 32자 이상 무작위 문자열(`openssl rand -base64 48`). 세션 서명에 씀. 바꾸면 모두 로그아웃됨 |
| `ANTHROPIC_API_KEY` | 서비스 AI(운영자 키). 없으면 체험 모드 |
| `TTEMACHIM_AI_MODEL` | 선택. 기본 `claude-haiku-5-5` |
| `TTEMACHIM_PUBLIC_URL` | 예: `https://ttemachim.vercel.app`. 커넥터 주소의 기준이라 고정 도메인을 쓰세요. 없으면 `VERCEL_PROJECT_PRODUCTION_URL`을 씀 |

4. 배포 후 `<공개 주소>/login`에서 들어가고, 연동 화면에서 쓰는 앱(ChatGPT, Claude, Cursor, VS Code, Claude Code)의 버튼을 누릅니다.

주의: Vercel 배포 보호(Deployment Protection)가 켜진 미리보기 주소는 Claude 서버가 들어올 수 없습니다. 커넥터는 프로덕션 주소로 연결하세요. 지금 구조는 주인 한 사람용이라 두 곳에서 동시에 고치면 나중 저장이 이깁니다.

## 비서의 규칙

모델이 쓸 수 있는 도구는 `list_events`, `get_day_pillars`, `propose_event` 세 가지뿐입니다. 일정 추가는 사용자가 승인 카드에서 고를 때만 일어나고(`schedule.approve`), 이 동작은 모델에게 열려 있지 않습니다.

## 서비스 AI

마침이는 운영자 키로 **Claude Haiku 5.5**(`claude-haiku-5-5`, 생각 깊이 medium)를 씁니다. 사용자가 AI를 따로 연결하지 않습니다. 고정 지시문과 도구 목록은 프롬프트 캐시(`cache_control`)로 다시 쓰고, 날짜처럼 바뀌는 내용은 그 뒤에 붙입니다. Haiku 5.5는 서버 쪽 대체 모델(`fallbacks`)을 지원하지 않아 Sonnet·Opus일 때만 보냅니다. `src/ai/`의 다른 어댑터(OpenAI, OpenAI 호환)는 나중 비교용으로 남겨 두었습니다.

## 연동 (내 AI 앱에서 때마침 쓰기)

| 앱 | 연결 방법 (2026-11-30 공식 문서 기준) |
|---|---|
| ChatGPT | chatgpt.com/plugins > + > Add custom MCP server, 인증 OAuth (help.openai.com/en/articles/12584461) |
| Claude | claude.ai/customize/connectors > + Add > 커스텀 커넥터 (support.claude.com/en/articles/11175166) |
| Cursor | 설치 링크 `cursor://anysphere.cursor-deeplink/mcp/install` (cursor.com/docs/mcp/install-links) |
| VS Code | 설치 링크 `vscode:mcp/install` (code.visualstudio.com/api/extension-guides/ai/mcp) |
| Claude Code | `claude mcp add --transport http ttemachim <주소>` |
| 피클, vooy, Instinct | 바깥 MCP 서버를 직접 넣는 방법이 공식 안내되지 않음. 프롬프트 버튼으로 연결을 요청 |

각 AI 카드의 "프롬프트 복사하고 열기"는 연동 요청 프롬프트(MCP 주소, OAuth, 도구 설명, 직접 못 하면 단계 안내 요청)를 복사하고 그 서비스를 엽니다. Claude는 `claude.ai/new?q=`로 프롬프트를 미리 채웁니다(웹 형식은 비공식, 데스크톱 `claude://claude.ai/new?q=`는 공식). ChatGPT와 Claude는 커넥터 주소를 미리 채우는 링크가 없어서 설정 화면 버튼은 MCP 주소를 복사해 둡니다.

아이콘: Claude, Claude Code, Cursor는 Simple Icons(CC0) 도형을 `public/assets/icons/`에 두었습니다. OpenAI는 로고 사용에 허락이 필요하다고 안내하고(openai.com/brand, partnercomms@openai.com), 나머지는 공식 파일을 받지 못해 글자 배지로 두었습니다. 공식 파일을 `public/assets/icons/<id>.svg`로 넣고 `app.js`의 `icon`을 지정하면 바뀝니다.

## 라이선스 주의

OpenMinis(GPL-3.0)와 openbot(PolyForm Noncommercial)은 아이디어만 참고했고 코드는 가져오지 않았습니다.

## 여러 사용자

- 로그인: 구글·카카오(일반 사용자)와 운영자 비밀번호(`owner`). 이메일은 받지 않고 로그인 계정의 고유 번호만 해시로 연결합니다.
- 저장: 사람마다 `user:<아이디>`, `user:<아이디>:schedule`, `:history`, `:profile`, `:people`로 나뉩니다. 앱 API와 MCP는 로그인한 사람(또는 토큰을 허락한 사람)의 공간만 엽니다.
- MCP: OAuth 토큰에 허락한 사람의 아이디가 담깁니다. 탈퇴하면 계정이 사라져 남은 세션과 토큰도 바로 막힙니다.
- 한도: 대화는 사람별로 잠가 동시에 두 번 보내지 않게 하고, AI 대화는 하루 횟수 제한이 있습니다.
- 예전 데이터: 비밀번호 하나로 쓰던 때의 `state` 문서는 처음 뜰 때 운영자 계정으로 한 번 복사합니다(원본은 되돌리기 대비로 남김).
