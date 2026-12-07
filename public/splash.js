// 때마침 앱(안드로이드) 안 스플래시: 시스템 스플래시가 사라진 바로 그 자리에서 마침이가 모자를 들어 인사하고
// '때마침.' 글자가 올라오는 Lottie(약 1.7초)를 한 번 틀고, 앱 화면이 준비되면 걷힙니다.
// - native.js가 앱에서만 부릅니다(웹 브라우저에서는 안 씀). 앱을 켤 때 한 번(sessionStorage).
// - 움직임 줄이기 설정이면 첫 장면만 잠깐 보여 줍니다. 어떤 경우에도 4초를 넘기지 않습니다.
// - 그림: assets/brand/splash.json(scripts/build-splash-lottie.mjs), 재생기: vendor/lottie-light.min.js(MIT)
(() => {
  try { if (sessionStorage.getItem('ttm:splash')) return; sessionStorage.setItem('ttm:splash', '1'); } catch {}
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.id = 'ttm-splash';
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#F5F7F4;transition:opacity .24s ease;pointer-events:none';
  const box = document.createElement('div');
  // 360×640(dp) 판을 화면 한가운데에: 시스템 스플래시 아이콘도 화면 한가운데라 자리가 맞습니다.
  box.style.cssText = 'position:absolute;left:50%;top:50%;width:360px;height:640px;transform:translate(-50%,-50%)';
  const still = new Image(360, 640);
  still.src = '/assets/brand/splash-frame0.svg';
  still.alt = '';
  still.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  box.appendChild(still);
  // 앱 style.css의 전역 'svg { stroke: currentColor }'가 Lottie 그림에 테두리를 그리지 않게 막습니다.
  const css = document.createElement('style');
  css.textContent = '#ttm-splash svg{stroke:none}';
  el.appendChild(css);
  el.appendChild(box);
  document.documentElement.appendChild(el);

  let animDone = false, appReady = false, gone = false;
  const close = () => {
    if (gone) return; gone = true;
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 280);
  };
  const check = () => { if (animDone && appReady) close(); };
  setTimeout(close, 4000);

  // 앱 화면 준비: 메인은 body.booting이 빠질 때(app.js reveal), 다른 화면은 DOMContentLoaded.
  const watchReady = () => {
    const b = document.body;
    if (!b.classList.contains('booting')) { appReady = true; check(); return; }
    new MutationObserver((_, mo) => {
      if (!b.classList.contains('booting')) { mo.disconnect(); appReady = true; check(); }
    }).observe(b, { attributes: true, attributeFilter: ['class'] });
  };
  if (document.body) watchReady(); else document.addEventListener('DOMContentLoaded', watchReady, { once: true });

  if (reduce) { setTimeout(() => { animDone = true; check(); }, 350); return; }
  const s = document.createElement('script');
  s.src = '/vendor/lottie-light.min.js';
  s.onerror = () => { animDone = true; check(); };
  s.onload = () => {
    try {
      const a = window.lottie.loadAnimation({ container: box, renderer: 'svg', loop: false, autoplay: true, path: '/assets/brand/splash.json' });
      a.addEventListener('DOMLoaded', () => still.remove());
      a.addEventListener('complete', () => { animDone = true; check(); });
      a.addEventListener('data_failed', () => { animDone = true; check(); });
    } catch { animDone = true; check(); }
  };
  document.head.appendChild(s);
})();
