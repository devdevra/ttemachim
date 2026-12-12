// 때마침 안드로이드 앱(Capacitor) 연결층. 웹 브라우저에서는 window.ttmNative = null 하나만 남깁니다.
// 앱은 화면 파일을 기기 안에 담고(https://localhost) 서버 API만 인터넷으로 부릅니다.
//   - 로그인: 쿠키 대신 앱 토큰(Authorization: Bearer). 토큰은 앱 안 저장소(localStorage)에만.
//   - 바깥 링크·소셜 로그인·카카오 연결은 시스템 브라우저(Custom Tabs)로 열고 ttemachim:// 주소로 돌아옵니다.
//   - 결제는 네이티브 구글 플레이 결제(@capgo/native-purchases), 알림은 FCM(@capacitor/push-notifications).
// 플러그인은 번들 없이 Capacitor.Plugins.<이름>으로 부릅니다(네이티브가 주입).
(() => {
  const C = window.Capacitor;
  if (!C?.isNativePlatform?.()) { window.ttmNative = null; return; }
  const P = C.Plugins;
  const BASE = (localStorage.getItem('ttm:base') || 'https://ttemachim.vercel.app').replace(/\/$/, '');
  const KEY = 'ttm:token';
  const LOGIN = '/app-login.html';
  let token = localStorage.getItem(KEY);
  const onLogin = location.pathname === LOGIN;
  if (!token && !onLogin) { location.replace(LOGIN); return; }

  // 앱을 켤 때 한 번: 마침이 인사 스플래시(Lottie). 시스템 스플래시 바로 뒤에 같은 자리에서 이어집니다.
  { const s = document.createElement('script'); s.src = '/splash.js'; document.head.appendChild(s); }

  // 서버 API 부르기: '/api/...'만 서버 주소로 보내고 앱 토큰을 붙입니다. 화면 파일(/assets 등)은 기기 안에서.
  const origFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      const headers = new Headers(init.headers || {});
      if (token) headers.set('authorization', `Bearer ${token}`);
      return origFetch(BASE + input, { ...init, headers, credentials: 'omit' });
    }
    return origFetch(input, init);
  };

  const abs = href => new URL(href, BASE + '/').href;
  const open = url => P.Browser.open({ url: abs(url), toolbarColor: '#0F1916' });
  const setToken = t => { token = t || null; if (token) localStorage.setItem(KEY, token); else localStorage.removeItem(KEY); };
  async function logout() {
    try { await window.fetch('/api/app/logout', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ttemachim': '1' }, body: '{}' }); } catch {}
    try { await P.PushNotifications?.unregister?.(); } catch {}
    setToken(null);
    location.replace(LOGIN);
  }

  // 바깥으로 나가는 링크는 시스템 브라우저로. (웹뷰 안에서 열면 뒤로 가기가 꼬이고 구글 로그인이 막힘)
  document.addEventListener('click', e => {
    const a = e.target.closest?.('a[href]');
    if (!a || a.hasAttribute('download')) return;
    const href = a.getAttribute('href');
    if (/^(mailto|tel|sms):/i.test(href)) return;
    const u = new URL(href, location.href);
    if (u.origin === location.origin && a.target !== '_blank') return;
    e.preventDefault();
    if (u.origin === location.origin) open(u.pathname + u.search + u.hash); // 서버 쪽 페이지(약관 등)
    // data-app: 설치된 그 앱(ChatGPT·Claude·피클 등)으로 넘깁니다. 웹뷰가 바깥 주소로 가려 하면 Capacitor가
    // 안드로이드에 ACTION_VIEW로 넘기고(Bridge.launchIntent), 그 주소를 받기로 한 앱이 있으면 그 앱이, 없으면 브라우저가 열려요.
    else if (a.dataset.app && /^https:$/.test(u.protocol)) location.href = u.href;
    else open(u.href);
  }, true);
  // 로그아웃 폼(웹은 쿠키, 앱은 토큰)
  document.addEventListener('submit', e => {
    if (new URL(e.target.action, location.href).pathname === '/logout') { e.preventDefault(); logout(); }
  }, true);
  // 안드로이드 뒤로 가기는 Capacitor 기본 동작(웹뷰 이전 화면, 첫 화면이면 앱 닫기)을 그대로 씁니다.

  const urlListeners = new Set();
  const deliverUrl = raw => { let u; try { u = new URL(raw); } catch { return; } if (u.protocol !== 'ttemachim:') return; P.Browser?.close?.().catch?.(() => {}); for (const fn of urlListeners) fn(u); };
  P.App?.addListener('appUrlOpen', e => deliverUrl(e.url));
  P.App?.getLaunchUrl?.().then(r => { if (r?.url) setTimeout(() => deliverUrl(r.url), 0); }).catch(() => {});

  const NP = P.NativePurchases;
  const KL = P.KakaoLogin; // 앱 안 플러그인(android/.../KakaoLoginPlugin.java). 예전 빌드에는 없어요.
  window.ttmNative = {
    /** 카카오톡으로 로그인(기기의 카카오톡 로그인 그대로). 없거나 못 쓰면 null → 브라우저 카카오 로그인 */
    kakao: KL ? {
      /** 카카오톡으로 로그인할 수 있는지(앱 키가 든 빌드 + 카카오톡 설치) */
      async ready() { try { const r = await KL.available(); return !!(r?.configured && r?.talk); } catch { return false; } },
      /** → accessToken. 취소면 e.code === 'CANCELLED' */
      async login() { const r = await KL.login(); if (!r?.accessToken) throw Object.assign(new Error('카카오톡 로그인에 실패했어요.'), { code: 'FAILED' }); return r.accessToken; }
    } : null,
    base: BASE,
    loginUrl: LOGIN,
    hasToken: () => !!token,
    setToken,
    logout,
    open,
    /** ttemachim://auth, ttemachim://kakaocal 로 돌아올 때 */
    onAppUrl(fn) { urlListeners.add(fn); return () => urlListeners.delete(fn); },
    /** 시스템 브라우저를 닫았을 때(카카오 연결을 끝까지 안 했을 때 등) */
    onBrowserClosed(fn) { P.Browser?.addListener('browserFinished', fn); },
    billing: NP ? {
      /**
       * plans: { month: { productId, basePlanId }, year: {...} } → { month: '₩5,900', ..., trial: { offerToken } | 없음 } (플레이 콘솔 가격)
       * 무료 체험 혜택은 구글이 자격 있는 사람에게만 돌려줘요. 혜택 ID가 trialOffer이거나 첫 단계 가격이 0원인 월 구독 항목을 찾아요.
       */
      async prices(plans, trialOffer) {
        const ids = [...new Set(Object.values(plans).map(p => p.productId))];
        const { products } = await NP.getProducts({ productIdentifiers: ids, productType: 'subs' });
        const out = {};
        for (const [k, p] of Object.entries(plans)) {
          // 안드로이드 구독: identifier = 기본 요금제 ID, planIdentifier = 상품 ID
          // 한 기본 요금제에 혜택마다 항목이 하나씩 와요. 가격 표시와 일반 결제는 혜택 없는(기본 가격) 항목으로 해요.
          const all = products.filter(x => x.identifier === p.basePlanId && (x.planIdentifier ?? p.productId) === p.productId);
          const hit = all.find(x => !x.introductoryPrice && !x.offerId) ?? all[0];
          if (hit?.priceString) out[k] = hit.priceString;
          if (hit?.offerToken) (out.tokens ??= {})[k] = hit.offerToken;
        }
        const m = plans.month;
        const trial = m && products.find(x => x.identifier === m.basePlanId && (x.planIdentifier ?? m.productId) === m.productId && x.offerToken
          && (x.offerId === trialOffer || x.offerIdentifier === trialOffer || x.introductoryPrice?.price === 0));
        if (trial) out.trial = { offerToken: trial.offerToken };
        return out;
      },
      /** 구글 결제창. 자동 승인은 끄고 서버가 구글에 확인한 뒤 승인합니다. → { purchaseToken, productId } */
      async buy({ productId, basePlanId, offerToken }) {
        try {
          // offerToken을 주면 그 혜택(무료 체험)으로, 없으면 체험 없는 기본 요금제 항목을 골라 결제해요.
          const t = await NP.purchaseProduct({ productIdentifier: productId, planIdentifier: basePlanId, productType: 'subs', autoAcknowledgePurchases: false, ...(offerToken ? { offerToken } : {}) });
          return { purchaseToken: t.purchaseToken, productId: t.productIdentifier || productId };
        } catch (e) {
          throw new Error(/cancel/i.test(`${e?.code ?? ''} ${e?.message ?? ''}`) ? '결제를 취소했어요.' : '구글 결제창을 열지 못했어요. 플레이 스토어가 최신인지 확인한 뒤 다시 시도해 주세요.');
        }
      },
      /** 이 구글 계정에 남아 있는 구독(앱을 다시 깔았을 때 되살리기) */
      async owned() { const { purchases } = await NP.getPurchases({ productType: 'subs' }); return purchases.filter(p => p.purchaseToken).map(p => ({ purchaseToken: p.purchaseToken, productId: p.productIdentifier })); },
      manage: () => NP.manageSubscriptions()
    } : null,
    push: P.PushNotifications ? {
      /** 'granted' | 'denied' | 'prompt' */
      async permission() { return (await P.PushNotifications.checkPermissions()).receive; },
      /** 권한을 묻고 FCM 토큰을 받아 돌려줍니다. */
      async register() {
        let perm = (await P.PushNotifications.checkPermissions()).receive;
        if (perm !== 'granted') perm = (await P.PushNotifications.requestPermissions()).receive;
        if (perm !== 'granted') throw new Error('알림을 허용해야 받을 수 있어요.');
        await P.PushNotifications.createChannel?.({ id: 'ttemachim', name: '때마침 알림', description: '아침 브리핑과 미팅 전 알림', importance: 4 }).catch(() => {});
        const got = new Promise((resolve, reject) => {
          P.PushNotifications.addListener('registration', t => resolve(t.value));
          P.PushNotifications.addListener('registrationError', e => reject(new Error(e?.error || '알림 등록에 실패했어요.')));
          setTimeout(() => reject(new Error('알림 등록이 늦어지고 있어요. 잠시 뒤 다시 시도해 주세요.')), 20000);
        });
        await P.PushNotifications.register();
        return got;
      },
      async unregister() { try { await P.PushNotifications.unregister(); } catch {} },
      /** 알림을 눌러 앱이 열렸을 때 주소(/?event=…)를 넘겨줍니다. */
      onOpen(fn) { P.PushNotifications.addListener('pushNotificationActionPerformed', a => { const u = a?.notification?.data?.url; if (typeof u === 'string' && u.startsWith('/')) fn(u); }); }
    } : null
  };
})();
