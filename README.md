# 때마침 (ttemachim)

사주 흐름을 참고해 일정을 돕는 AI 비서 '마침이'의 서비스 코드입니다.

## 지금 들어 있는 것

| 위치 | 내용 |
|---|---|
| `server/` | 웹 서버(의존성 없음). 대화, 승인, AI 연결 설정 API와 화면 제공. |
| `server/mcp.js` | MCP 서버(`/mcp`, Streamable HTTP). Claude 같은 AI 앱에서 때마침 일정을 다룹니다. |
| `public/` | 화면: 오늘, 마침이 대화와 승인 카드, AI 연결. |
| `src/engine/` | 계산 엔진 v4. 연주·월주·일주·시주, 1900-02-05부터 2100-12-31까지. |
| `src/ai/` | 모델 연결. 체험 모드(키 없음), Claude(공식 SDK), OpenAI 호환 주소(OpenAI, Gemini, OpenRouter, 직접 추가). |
| `src/assistant/` | 비서 루프와 제안 → 승인 → 적용 규칙. |
| `scripts/gen-terms.mjs` | 절입 시각 표 생성기(astronomy-engine). |
| `test/` | 엔진 교차 검증과 비서·어댑터 테스트. |

아직 없는 것: 로그인과 여러 사용자, DB, 외부 캘린더 연동, 원격 MCP용 OAuth, 결제, 배포 설정. 지금 서버는 한 사람이 내 컴퓨터에서 쓰는 개발용입니다.

## 실행

```bash
npm install
npm test
npm start          # http://127.0.0.1:8787
```

처음에는 체험 모드로 켜집니다. "다음 주에 김 대표님이랑 미팅 잡아 줘"처럼 말하면 승인 카드가 뜨고, 고른 시간만 일정에 들어갑니다. AI 연결 화면에서 Claude나 다른 모델의 API 키를 넣으면 자유롭게 대화할 수 있습니다.

- 일정과 제안은 `.data/state.json`에 저장됩니다(`TTEMACHIM_DATA`로 위치 변경). API 키는 메모리에만 두고 파일에 쓰지 않습니다.
- `TTEMACHIM_TODAY=2026-11-29`로 날짜를 고정할 수 있습니다(시연·테스트용).
- 기본으로 `127.0.0.1`에만 열립니다. 로그인이 없으니 `HOST`를 바꿔 외부에 열지 마세요.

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
- claude.ai나 ChatGPT의 원격 커넥터로 붙이려면 서버를 공개 주소에 배포하고 MCP 권한 부여 규격(OAuth 2.1)을 갖춰야 합니다. 아직 하지 않았습니다.

## 비서의 규칙

모델이 쓸 수 있는 도구는 `list_events`, `get_day_pillars`, `propose_event` 세 가지뿐입니다. 일정 추가는 사용자가 승인 카드에서 고를 때만 일어나고(`schedule.approve`), 이 동작은 모델에게 열려 있지 않습니다.

## 모델 연결

`createProvider({ kind, apiKey, model, effort, baseUrl })`. 키는 서버에서만 다루고, 화면에는 끝 4자리만 보여 줍니다(`maskKey`).

| 연결 | 로그인 | 기본 모델 | 생각 깊이(effort) 기본값 |
|---|---|---|---|
| `claude` | API 키 | `claude-sonnet-5-5` | `medium` |
| `openai` (Responses API) | API 키 | `gpt-6.1-terra` | `medium` |
| `openrouter` | **OAuth(PKCE)** 또는 API 키 | `openai/gpt-6.1-terra` | `medium` |
| `gemini`, `custom` | API 키 | 직접 입력 | 없음 |

OAuth 로그인 현황(2026-11-30 확인):

- **OpenRouter**: 공식 OAuth PKCE로 사용자 소유 키를 받습니다. `/oauth/openrouter/start`에서 시작하고, 배포할 때는 `TTEMACHIM_PUBLIC_URL`에 공개 주소를 넣어야 합니다. 근거: openrouter.ai/docs/guides/overview/auth/oauth
- **ChatGPT 계정(Sign in with ChatGPT)**: OpenAI가 승인한 파트너만 쓸 수 있고 Plus·Pro 요금제만 사용량을 나눠 줍니다. 상용 서비스는 관심 신청서로 신청해야 합니다. 근거: help.openai.com/en/articles/20001542
- **Claude 계정**: 제3자 앱에서 Claude.ai 로그인을 제공하거나 구독 자격으로 요청을 대신 보내는 것이 금지돼 있습니다. API 키를 써야 합니다. 근거: code.claude.com/docs/en/legal-and-compliance

## 라이선스 주의

OpenMinis(GPL-3.0)와 openbot(PolyForm Noncommercial)은 아이디어만 참고했고 코드는 가져오지 않았습니다.
