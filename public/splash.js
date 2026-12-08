// 때마침 앱(안드로이드) 안 스플래시. 시스템 스플래시(딥 틸 원 + 마침이 얼굴)가 사라진 바로 그 자리에서
// 아이콘이 위로 커지며 흐려지고, 그 자리에 Codex로 만든 3D 마침이 그림(splash-art.webp)이 떠오릅니다.
// 이어서 아래쪽 빈 곳에 '때마침.' 글자(Lottie)와 한 줄 소개가 올라오고, 앱 화면이 준비되면 걷힙니다(약 1.4초).
// - native.js가 앱에서만 부릅니다(웹 브라우저에서는 안 씀). 앱을 켤 때 한 번(sessionStorage).
// - 움직임 줄이기 설정이면 마지막 장면만 잠깐 보여 줍니다. 어떤 경우에도 4초를 넘기지 않습니다.
// - 그림: assets/brand/splash.json(scripts/build-splash-lottie.mjs), 재생기: vendor/lottie-light.min.js(MIT)
(() => {
  try { if (sessionStorage.getItem('ttm:splash')) return; sessionStorage.setItem('ttm:splash', '1'); } catch {}
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.id = 'ttm-splash';
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#F3F6F3;transition:opacity .24s ease;pointer-events:none;overflow:hidden';
  // 앱 style.css의 전역 'svg { stroke: currentColor }'가 Lottie 그림에 테두리를 그리지 않게 막습니다.
  const css = document.createElement('style');
  css.textContent = '#ttm-splash svg{stroke:none}'
    + '#ttm-splash .art{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:0;transform:scale(1.04);transition:opacity .34s ease .13s,transform .6s cubic-bezier(.2,.8,.2,1) .13s}'
    + '#ttm-splash.on .art{opacity:1;transform:none}'
    + '#ttm-splash .ttm-tag{margin:0;padding:0;background:none;border:0;position:absolute;left:0;right:0;top:calc(50% + 214px);text-align:center;font:500 15px/1.4 Pretendard,"Pretendard Variable",system-ui,sans-serif;color:#4A5F63;letter-spacing:-.01em;opacity:0;transform:translateY(6px);transition:opacity .3s ease .62s,transform .3s ease .62s}'
    + '#ttm-splash.on .ttm-tag{opacity:1;transform:none}'
    + '#ttm-splash.still .art,#ttm-splash.still .ttm-tag{transition:none}';
  el.appendChild(css);
  const art = new Image();
  art.className = 'art';
  art.src = '/assets/brand/splash-art.webp';
  art.alt = '';
  el.appendChild(art);
  const box = document.createElement('div');
  // 360×640(dp) 판을 화면 한가운데에: 시스템 스플래시 아이콘도 화면 한가운데라 자리가 맞습니다.
  box.style.cssText = 'position:absolute;left:50%;top:50%;width:360px;height:640px;transform:translate(-50%,-50%)';
  const still = new Image(360, 640);
  still.src = '/assets/brand/splash-frame0.svg';
  still.alt = '';
  still.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  box.appendChild(still);
  el.appendChild(box);
  const tag = document.createElement('p');
  tag.className = 'ttm-tag';
  tag.textContent = '사주로 미팅과 하루를 챙기는 비서';
  el.appendChild(tag);
  document.documentElement.appendChild(el);

  let animDone = false, appReady = false, gone = false;
  const close = () => {
    if (gone) return; gone = true;
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 280);
  };
  const check = () => { if (animDone && appReady) close(); };
  const finish = () => { animDone = true; check(); };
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

  // 그림과 한 줄 소개는 Lottie와 같은 순간에 시작(CSS 지연 0.13초·0.62초).
  const start = () => { if (reduce) el.classList.add('still'); requestAnimationFrame(() => el.classList.add('on')); };
  const s = document.createElement('script');
  s.src = '/vendor/lottie-light.min.js';
  s.onerror = () => { still.remove(); start(); setTimeout(finish, 900); };
  s.onload = () => {
    try {
      const a = window.lottie.loadAnimation({ container: box, renderer: 'svg', loop: false, autoplay: !reduce, path: '/assets/brand/splash.json' });
      a.addEventListener('DOMLoaded', () => {
        still.remove();
        start();
        if (reduce) { a.goToAndStop(a.totalFrames - 1, true); setTimeout(finish, 700); }
      });
      a.addEventListener('complete', finish);
      a.addEventListener('data_failed', () => { still.remove(); start(); setTimeout(finish, 900); });
    } catch { still.remove(); start(); setTimeout(finish, 900); }
  };
  document.head.appendChild(s);
})();
