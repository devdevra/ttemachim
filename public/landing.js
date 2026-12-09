// 때마침 소개 랜딩
// 1) 첫 화면이 지나가면 아래쪽 '무료로 시작하기' 막대를 보여요(요금표·마지막 버튼이 보이면 숨김).
// 2) 영상: 화면 가까이 오면 받아 재생하고, 화면 밖이면 멈춰요.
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


  // 3) 머리 막대: 스크롤 진행 표시와 그림자
  const top = document.querySelector('.lp-top');
  if (top) {
    let raf = 0;
    const onScroll = () => { raf = 0; const h = document.documentElement; const p = h.scrollTop / Math.max(1, h.scrollHeight - innerHeight); top.style.setProperty('--p', p.toFixed(4)); top.classList.toggle('scrolled', h.scrollTop > 8); };
    addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(onScroll); }, { passive: true }); onScroll();
  }

  // 4) 하루 보고 카드 넘김 점(휴대폰)
  const track = document.querySelector('.scenes'), dots = document.querySelector('.dots');
  if (track && dots) {
    const cards = [...track.children];
    dots.innerHTML = cards.map(() => '<i></i>').join('');
    const ds = [...dots.children];
    const mark = () => { const w = cards[0].getBoundingClientRect().width + 14; const i = Math.min(cards.length - 1, Math.round(track.scrollLeft / w)); ds.forEach((d, k) => d.classList.toggle('on', k === i)); };
    track.addEventListener('scroll', () => requestAnimationFrame(mark), { passive: true }); mark();
  }

  // 5) 스크롤하면 나타나기(움직임 줄이기면 건너뜀)
  if (document.documentElement.classList.contains('fx') && 'IntersectionObserver' in window) {
    const sel = '.sec .eyebrow, .sec h2, .sec .lead-s, .vslot, .duty-table tbody tr, .scene, .mock.card, .ties li, .slot, .cards3 img, .chips li, .asks li, .plan, .steps li, .rules li, .trust-list li, .faq details, .outro .cta-row, .sec .note';
    const els = [...document.querySelectorAll(sel)].filter(el => !el.closest('.hero-band'));
    els.forEach(el => { el.classList.add('rv'); const sib = [...el.parentElement.children].filter(c => c.matches(sel)); el.style.setProperty('--i', Math.min(6, sib.indexOf(el))); });
    const rio = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { e.target.classList.add('in'); rio.unobserve(e.target); } }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    els.forEach(el => rio.observe(el));
  }

  // 6) 큰 화면: 보고 카드가 마우스를 따라 살짝 기울어요
  const brief = document.querySelector('.brief');
  if (brief && matchMedia('(hover: hover) and (min-width: 900px)').matches && document.documentElement.classList.contains('fx')) {
    brief.addEventListener('pointermove', e => { const r = brief.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; brief.style.transform = `perspective(900px) rotateY(${x * 6}deg) rotateX(${-y * 6}deg)`; });
    brief.addEventListener('pointerleave', () => { brief.style.transform = ''; });
  }

  // 7) 소개 영상: 누르면 그 자리에서 소리와 함께 재생하고, 화면 밖으로 나가면 멈춰요.
  const promo = document.querySelector('.promo-slot');
  promo?.querySelector('.promo-play')?.addEventListener('click', () => {
    const img = promo.querySelector('img');
    const v = document.createElement('video');
    Object.assign(v, { controls: true, playsInline: true, preload: 'auto', poster: img?.currentSrc || '', src: promo.dataset.promo });
    v.setAttribute('playsinline', ''); v.setAttribute('aria-label', '때마침 40초 소개 영상');
    promo.replaceChildren(v);
    v.play().catch(() => {}); v.focus();
    if ('IntersectionObserver' in window) new IntersectionObserver(es => { for (const e of es) if (!e.isIntersecting) v.pause(); }).observe(promo);
  });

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
