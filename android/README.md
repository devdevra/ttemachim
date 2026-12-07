# 때마침 안드로이드 앱 (Capacitor)

화면 파일(`public/`)을 앱 안에 담고, 서버 API(`https://ttemachim.vercel.app/api/...`)만 인터넷으로 부릅니다.

- 앱 ID(패키지 이름): `app.ttemachim.android` — 플레이 콘솔에 처음 올린 뒤에는 바꿀 수 없어요. 바꾸려면 첫 업로드 전에 `capacitor.config.json`의 `appId`와 `android/app/build.gradle`의 `namespace`·`applicationId`를 함께 고칩니다.
- 로그인: 시스템 브라우저(맞춤 탭)에서 구글·카카오 로그인 → `ttemachim://auth?code=…`로 앱 복귀 → 앱 토큰.
- 결제: 구글 플레이 결제(`@capgo/native-purchases`), 서버가 구매를 구글에 확인하고 승인.
- 알림: Firebase Cloud Messaging(`@capacitor/push-notifications`). `android/app/google-services.json`이 있어야 켜집니다(저장소에는 넣지 않음).

## 빌드

GitHub Actions의 **Android app** 워크플로가 만듭니다(이 환경과 대부분의 PC에 안드로이드 SDK가 없어도 됨).
- PR마다: 시험용 APK(디버그 서명) → 실행 화면 Artifacts에서 내려받아 휴대폰에 설치.
- 손으로 실행 + release: 플레이 스토어용 AAB(업로드 키 서명). 업로드 키와 Firebase 설정은 저장소 Secrets에 넣습니다(워크플로 파일 맨 위 설명).

내 컴퓨터에서 만들 때(Node 24, JDK 21, Android Studio):

```
npm ci
npx cap sync android
npx cap open android   # Android Studio에서 실행
```

화면 파일을 고친 뒤에는 `npx cap sync android`를 다시 실행해야 앱에 반영됩니다.

## 서버 환경 변수(Vercel)

| 이름 | 용도 |
|---|---|
| `ANDROID_PACKAGE_NAME` | `app.ttemachim.android` (결제 확인, assetlinks) |
| `PLAY_SERVICE_ACCOUNT_JSON` | 플레이 콘솔 API 권한을 준 서비스 계정 키 |
| `PLAY_RTDN_TOKEN` | 실시간 개발자 알림(Pub/Sub 푸시) 주소의 `?token=` 비밀값 |
| `FCM_SERVICE_ACCOUNT_JSON` | Firebase 프로젝트 서비스 계정 키(앱 알림 보내기) |
| `PLAY_PRODUCT_MONTH` / `PLAY_PRODUCT_YEAR` | 구독 상품 ID(기본 `ttemachim_month` / `ttemachim_year`) |
| `PLAY_PLAN_MONTH` / `PLAY_PLAN_YEAR` | 각 상품의 기본 요금제 ID(기본 `monthly` / `yearly`) |
