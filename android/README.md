# 때마침 안드로이드 앱(TWA)

때마침 웹앱을 크롬 기반 TWA(Trusted Web Activity)로 감싼 APK·AAB를 만듭니다. 화면과 기능은 모두 https://ttemachim.vercel.app 에서 오므로, 웹을 배포하면 앱도 바로 바뀝니다.

## 왜 TWA인가
- 구글은 앱 속 일반 웹뷰(WebView)에서 구글 로그인을 막습니다(403 disallowed_useragent). TWA는 휴대폰의 크롬이 그대로 여는 방식이라 지금 웹 로그인(구글·카카오)이 그대로 됩니다.
- `fallbackType`은 반드시 `customtabs`로 둡니다. `webview`로 바꾸면 크롬이 없는 휴대폰에서 구글 로그인이 막힙니다.
- 앱은 `https://ttemachim.vercel.app` 주소 전체를 앱 링크(autoVerify)로 받습니다. 카카오톡에서 로그인 확인 뒤 `/auth/kakao/callback`으로 돌아올 때 앱으로 돌아오게 하는 장치입니다(기기 시험으로 확인할 것).

## 만들기
1. JDK 17, Node 20 이상, `npm i -g @bubblewrap/cli`
2. 이 폴더에서 `bubblewrap build` (처음이면 서명 키 `android.keystore`를 만들라고 묻습니다. 이 파일과 비밀번호는 저장소에 올리지 마세요.)
3. 나온 `app-release-bundle.aab`를 플레이 콘솔 내부 테스트 트랙에 올립니다.
4. 플레이 콘솔 > 설정 > 앱 무결성 > 앱 서명에서 'SHA-256 인증서 지문'을 복사해 Vercel 환경 변수에 넣습니다.
   - `TWA_PACKAGE_NAME` = `app.vercel.ttemachim.twa` (아래 packageId와 같게)
   - `TWA_SHA256_FINGERPRINTS` = 앱 서명 키 지문, 업로드 키 지문 (쉼표로)
   - 그러면 https://ttemachim.vercel.app/.well-known/assetlinks.json 이 열리고 앱 위 주소창이 사라집니다.

## 정할 것
- `packageId`는 플레이에 한 번 올리면 바꿀 수 없습니다. 지금 값은 Bubblewrap 기본 모양이고, 회사 도메인이 생기면 그에 맞춰 바꾸세요.
- 주소를 자체 도메인으로 옮기면 `host`, `iconUrl`, `webManifestUrl`, `fullScopeUrl`을 함께 바꾸고 다시 빌드합니다.

## 구글 플레이 결제(유료 플랜)
때마침 유료 플랜은 이 앱 안 구글 플레이 결제로만 받습니다(2026-12-07 결정, 토스 제거). `features.playBilling`이 켜져 있어 웹 화면이 Digital Goods API로 구글 결제창을 엽니다.

1. 플레이 콘솔 > 수익 창출 > 구독에서 구독 두 개를 만듭니다. 각 구독에 자동 갱신 기본 요금제 하나씩.
   - `ttemachim_month`: 1개월, 5,900원
   - `ttemachim_year`: 1년, 59,000원
   (다른 ID를 쓰면 Vercel에 `PLAY_PRODUCT_MONTH`, `PLAY_PRODUCT_YEAR`로 알려 주세요.)
2. Google Cloud 콘솔에서 'Google Play Android Developer API'를 켜고 서비스 계정을 만들어 JSON 키를 받습니다. 플레이 콘솔 > 사용자 및 권한에서 그 서비스 계정 이메일을 초대하고 '재무 데이터 보기', '주문 및 구독 관리' 권한을 줍니다.
   - Vercel `PLAY_SERVICE_ACCOUNT_JSON` = 받은 JSON 내용 그대로(또는 base64)
   - Vercel `PLAY_PACKAGE_NAME` = packageId (없으면 `TWA_PACKAGE_NAME`을 씀)
3. 실시간 개발자 알림: Google Cloud Pub/Sub에 주제를 만들고 `google-play-developer-notifications@system.gserviceaccount.com`에 게시 권한을 줍니다. 푸시 구독의 엔드포인트를 `https://ttemachim.vercel.app/api/billing/play/rtdn?token=<임의의 긴 값>`으로 하고, 같은 값을 Vercel `PLAY_RTDN_TOKEN`에 넣습니다. 플레이 콘솔 > 수익 창출 설정에 그 주제 이름을 넣고 '테스트 알림 보내기'로 확인합니다.
4. 플레이 콘솔 > 설정 > 라이선스 테스트에 시험할 구글 계정을 넣으면 실제 돈이 나가지 않습니다.
