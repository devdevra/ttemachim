// 때마침 소개 랜딩 (초안)
// 1) 첫 화면이 지나가면 아래쪽 '무료로 시작하기' 막대를 보여요(요금표·마지막 버튼이 보이면 숨김).
// 2) 영상 자리: data-src 가 생기면(영상 도착 뒤) 화면 가까이에서만 받아 재생하고, 화면 밖이면 멈춰요.
//    움직임 줄이기·데이터 절약이면 영상 없이 그림(poster)만 둬요.
(() => {
  const bar = document.querySelector('.sticky-cta');
  const hero = document.querySelector('.hero');
  const hideAt = [...document.querySelectorAll('#price, #app')];
  if (bar && hero && 'IntersectionObserver' in window) {
    const seen = new Set();
    const set = () => {
      const show = !seen.has(hero) && !hideAt.some(el => seen.has(el));
      bar.classList.toggle('on', show);
      bar.setAttribute('aria-hidden', String(!show));
      bar.querySelector('a').tabIndex = show ? 0 : -1;
    };
    const io = new IntersectionObserver(es => { for (const e of es) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target); set(); });
    [hero, ...hideAt].forEach(el => io.observe(el));
  }

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData;
  if (calm || !('IntersectionObserver' in window)) return;
  const slots = [...document.querySelectorAll('.vslot[data-src]')];
  const vio = new IntersectionObserver(es => {
    for (const e of es) {
      const slot = e.target;
      let v = slot.querySelector('video');
      if (e.isIntersecting) {
        if (!v) {
          const img = slot.querySelector('img');
          v = document.createElement('video');
          Object.assign(v, { muted: true, playsInline: true, loop: slot.hasAttribute('data-loop'), preload: 'none', poster: img?.currentSrc || '' });
          v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
          for (const [type, src] of [['video/webm', slot.dataset.webm], ['video/mp4', slot.dataset.src]]) {
            if (!src) continue;
            const s = document.createElement('source'); s.type = type; s.src = src; v.append(s);
          }
          img?.replaceWith(v);
        }
        v.play().catch(() => {});
      } else if (v) v.pause();
    }
  }, { rootMargin: '200px 0px' });
  slots.forEach(s => vio.observe(s));
})();
