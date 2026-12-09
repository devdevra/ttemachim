// 마침이 표정·모션. 처음에는 미리 렌더한 그림(표정 8 × 넥타이 5)을 보여 주고,
// 기기가 버틸 수 있으면 쉬는 시간에 3D(/vendor/machimi-3d.js)를 불러와 그 자리에 바꿔 끼웁니다.
// 표정과 모션은 글을 대신하지 않아요. 같은 내용은 화면 글로도 보여 줍니다.

export const MOOD_KO = { calm: '평온한', happy: '기쁜', wink: '윙크하는', surprised: '놀란', caution: '조심하는', thinking: '생각하는', sad: '아쉬운', sleepy: '졸린' };
export const ELEMENTS = ['wood', 'fire', 'earth', 'metal', 'water'];
/** 움직임 줄이기 설정에서도 남기는 작은 모션(3D 코드와 같은 기준) */
export const GENTLE_MOTIONS = new Set(['wave', 'nod', 'tilt']);
export const TAP_MOTIONS = ['wave', 'nod', 'tilt', 'jump'];

/**
 * 화면 상태 → 표정·모션. mood가 null이면 오늘의 결(기본 표정)을 그대로 둡니다.
 * hold: 그 표정을 몇 ms 뒤 기본으로 되돌릴지(0이면 다음 반응까지 유지).
 */
export const REACTIONS = {
  greet:        { mood: null,        motion: 'wave',  hold: 0 },
  tap:          { mood: null,        motion: 'tap',   hold: 0 },
  tarotFlip:    { mood: 'surprised', motion: 'jump',  hold: 0 },
  tarotUp:      { mood: 'happy',     motion: null,    hold: 4000 },
  tarotReversed:{ mood: 'thinking',  motion: null,    hold: 4000 },
  profileSaved: { mood: 'happy',     motion: 'bow',   hold: 4000 },
  chatWait:     { mood: 'thinking',  motion: null,    hold: 0 },
  chatReply:    { mood: null,        motion: 'nod',   hold: 0 },
  chatProposal: { mood: 'wink',      motion: 'nod',   hold: 4000 },
  approved:     { mood: 'happy',     motion: 'cheer', hold: 4000 },
  declined:     { mood: null,        motion: 'tilt',  hold: 0 },
  error:        { mood: 'sad',       motion: 'shake', hold: 4000 },
  limit:        { mood: 'sleepy',    motion: null,    hold: 0 },
  flowAligned:  { mood: 'thinking',  motion: 'nod',   hold: 4000 }, // 오늘을 만든 네 겹이 같은 방향
  flowCrossed:  { mood: 'caution',   motion: 'tilt',  hold: 4000 }  // 네 겹이 엇갈림
};

/** 반응 하나를 실제 표정·모션으로. 움직임 줄이기면 큰 모션을 뺍니다. pick은 탭 모션 고르기(테스트용으로 바꿀 수 있음). */
export function resolve(name, { base = 'calm', reduce = false, pick = list => list[Math.floor(Math.random() * list.length)] } = {}) {
  const r = REACTIONS[name];
  if (!r) throw new Error(`모르는 반응: ${name}`);
  let motion = r.motion === 'tap' ? pick(reduce ? TAP_MOTIONS.filter(m => GENTLE_MOTIONS.has(m)) : TAP_MOTIONS) : r.motion;
  if (reduce && motion && !GENTLE_MOTIONS.has(motion)) motion = null;
  return { mood: r.mood ?? base, motion, hold: r.mood ? r.hold : 0 };
}

export const moodImage = (mood, element) => `/assets/moods/machimi-${MOOD_KO[mood] ? mood : 'calm'}-${ELEMENTS.includes(element) ? element : 'water'}.webp`;
export const moodLabel = mood => `마침이, ${MOOD_KO[mood] ?? MOOD_KO.calm} 표정`;

/** 3D를 써도 되는 기기인지. 데이터 절약, 메모리 2GB 이하, WebGL 없음이면 그림만 씁니다. ?mascot=2d는 그림만, ?mascot=3d는 느려도 3D 유지(확인용). */
export function can3D(nav = globalThis.navigator, doc = globalThis.document, search = globalThis.location?.search ?? '') {
  const q = new URLSearchParams(search).get('mascot');
  if (q === '2d') return false;
  if (nav?.connection?.saveData) return false;
  if (nav?.deviceMemory != null && nav.deviceMemory <= 2) return false;
  try { const c = doc.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

/**
 * slots: { name: 감싸는 요소(.mascot, 안에 img) }. 3D는 지금 보이는 자리 하나에만 붙습니다.
 */
export function createMascot(slots) {
  const mq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduce = () => !!mq?.matches;
  let base = 'calm', element = 'water', mood = 'calm', active = Object.keys(slots)[0], stage = null, timer = 0, cssTimer = 0;

  const paint = () => {
    const label = moodLabel(mood);
    for (const box of Object.values(slots)) {
      const img = box.querySelector('img');
      const src = moodImage(mood, element);
      if (img.getAttribute('src') !== src) img.src = src;
      box.setAttribute('aria-label', `${label}. 누르면 반응해요`);
    }
    if (stage) { stage.setMood(mood); stage.setTie(element); }
  };
  const cssMotion = motion => {
    const box = slots[active]; if (!box || stage) return;
    clearTimeout(cssTimer);
    box.classList.remove(...[...box.classList].filter(c => c.startsWith('mm-')));
    void box.offsetWidth; // 같은 모션을 연달아 해도 다시 시작하게
    box.classList.add(`mm-${motion}`);
    cssTimer = setTimeout(() => box.classList.remove(`mm-${motion}`), 1800);
  };

  const api = {
    get mood() { return mood; },
    get is3D() { return !!stage; },
    /** 오늘의 결(기본 표정)과 넥타이 색 */
    setBase(m, el) { base = MOOD_KO[m] ? m : 'calm'; if (ELEMENTS.includes(el)) element = el; if (!timer) mood = base; paint(); },
    react(name) {
      const r = resolve(name, { base, reduce: reduce() });
      clearTimeout(timer); timer = 0;
      mood = r.mood; paint();
      if (r.motion) { if (stage) stage.play(r.motion); else cssMotion(r.motion); }
      if (r.hold) timer = setTimeout(() => { timer = 0; mood = base; paint(); }, r.hold);
      return r;
    },
    /** 화면이 바뀌면 3D를 그 자리로 옮깁니다. */
    show(name) {
      if (!slots[name]) return;
      active = name;
      if (stage) { for (const [n, box] of Object.entries(slots)) box.classList.toggle('is-3d', n === name); stage.mount(slots[name]); }
    },
    /** 쉬는 시간에 3D를 불러옵니다. 실패하면 그림으로 계속 갑니다. */
    async upgrade(load = () => import('/vendor/machimi-3d.js')) {
      if (stage || !can3D()) return false;
      try {
        const mod = await load();
        // 기기가 버거워하거나 WebGL을 잃으면 그림으로 돌아갑니다(이번 방문 동안).
        const fallback = () => { if (!stage) return; for (const box of Object.values(slots)) box.classList.remove('is-3d'); stage.dispose(); stage = null; };
        const force = new URLSearchParams(globalThis.location?.search ?? '').get('mascot') === '3d';
        stage = mod.createStage({ reducedMotion: reduce(), onSlow: force ? null : fallback });
        stage.canvas.addEventListener('webglcontextlost', fallback);
        paint(); api.show(active);
        return true;
      } catch { stage = null; return false; }
    }
  };
  for (const box of Object.values(slots)) {
    box.addEventListener('click', () => {
      const c = box.querySelector('canvas');
      if (c?.dataset.dragged) { delete c.dataset.dragged; return; }
      api.react('tap');
    });
  }
  return api;
}
