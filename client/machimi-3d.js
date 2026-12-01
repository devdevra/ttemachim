// 3D 마침이 묶음의 입구. scripts/build-machimi.mjs가 three.js r128에서 쓰는 부품만 골라
// machimi-core.cjs(공식 웹용 캐릭터 코드, 고치지 않음)와 함께 public/vendor/machimi-3d.js로 묶습니다.
import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
  Float32BufferAttribute, Group, HemisphereLight, LatheGeometry, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  OctahedronGeometry, PerspectiveCamera, PlaneGeometry, Scene, SphereGeometry, TorusGeometry, TubeGeometry,
  Vector2, Vector3, WebGLRenderer, sRGBEncoding
} from 'three';
import './machimi-core.cjs';

const THREE = {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
  Float32BufferAttribute, Group, HemisphereLight, LatheGeometry, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  OctahedronGeometry, PerspectiveCamera, PlaneGeometry, Scene, SphereGeometry, TorusGeometry, TubeGeometry,
  Vector2, Vector3, WebGLRenderer, sRGBEncoding
};

/**
 * 캔버스 하나를 만들어 두고 화면이 바뀌면 다른 자리로 옮겨 씁니다(WebGL 컨텍스트 1개).
 * 화면 밖이거나 탭이 숨으면 그리기를 멈추고, 가만히 있을 때는 초당 30번만 그립니다.
 */
export function createStage({ reducedMotion = false, onSlow = null } = {}) {
  const m = window.createMachimi(THREE, { reducedMotion });
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.outputEncoding = sRGBEncoding; renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const el = renderer.domElement;
  el.className = 'machimi-canvas';
  el.setAttribute('aria-hidden', 'true');

  const scene = new Scene(), cam = new PerspectiveCamera(28, 1, 0.1, 50);
  scene.add(new HemisphereLight(0xffffff, 0xd9ccb8, 0.62));
  const key = new DirectionalLight(0xfff4e6, 0.62); key.position.set(3, 5, 5); scene.add(key);
  const rim = new DirectionalLight(0xbfd0ff, 0.4); rim.position.set(-4, 3, -4); scene.add(rim);
  const fill = new DirectionalLight(0xffffff, 0.12); fill.position.set(-3, 1, 4); scene.add(fill);
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const cx = c.getContext('2d'), gr = cx.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(30,34,52,0.34)'); gr.addColorStop(1, 'rgba(30,34,52,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
  const shadow = new Mesh(new PlaneGeometry(2.6, 2.0), new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.003; scene.add(shadow);
  let yaw = -0.26; m.object.rotation.y = yaw; scene.add(m.object);

  let host = null, seen = true, raf = 0, last = 0, drawn = 0, busyUntil = 0;
  const samples = [];
  const fit = () => {
    if (!host) return;
    const w = host.clientWidth || 120, h = host.clientHeight || 120, asp = w / h, t = Math.tan(14 * Math.PI / 180);
    renderer.setSize(w, h, false); cam.aspect = asp;
    const d = Math.max(1.72 / t, 1.72 / (t * asp)); cam.position.set(0, 1.62, d); cam.lookAt(0, 1.32, 0); cam.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(fit);
  const io = new IntersectionObserver(es => { seen = es.some(e => e.isIntersecting); wake(); });
  const frame = ts => {
    raf = 0;
    if (!host || !seen || document.hidden) { last = 0; return; }
    const dt = last ? Math.min((ts - last) / 1000, 0.1) : 0.016; last = ts;
    m.update(dt); m.object.rotation.y += (yaw - m.object.rotation.y) * 0.2;
    // 움직이는 중(모션·끌기·표정 바뀜 직후)에는 매 프레임, 가만히 있을 때는 초당 30번.
    // 움직이는 동안 프레임 간격을 40번 재서, 중간값이 45ms(초당 22번)보다 느리면 그림으로 돌아가게 알립니다.
    if (onSlow && ts < busyUntil && dt < 0.1 && samples.length < 40) {
      samples.push(dt * 1000);
      if (samples.length === 40) { const s = [...samples].sort((a, b) => a - b); if (s[20] > 45) { console.info(`[마침이] 프레임 ${Math.round(s[20])}ms라 그림으로 바꿔요.`); onSlow(s[20]); return; } }
    }
    if (ts < busyUntil || ts - drawn >= 33) {
      const hgt = m.height || 0; shadow.scale.setScalar(1 - Math.min(0.4, hgt * 0.5)); shadow.material.opacity = 1 - Math.min(0.5, hgt);
      renderer.render(scene, cam); drawn = ts;
    }
    raf = requestAnimationFrame(frame);
  };
  const wake = () => { if (!raf && host && seen && !document.hidden) raf = requestAnimationFrame(frame); };
  const busy = sec => { busyUntil = performance.now() + sec * 1000; wake(); };
  document.addEventListener('visibilitychange', wake);

  let drag = null;
  el.addEventListener('pointerdown', e => { drag = { x: e.clientX, yaw, moved: false }; });
  el.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x; if (Math.abs(dx) > 6) drag.moved = true;
    yaw = Math.max(-1.3, Math.min(1.3, drag.yaw + dx * 0.01)); busy(0.5);
  });
  const end = () => { if (drag?.moved) el.dataset.dragged = '1'; drag = null; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);

  return {
    canvas: el,
    /** 캔버스를 이 자리로 옮깁니다. */
    mount(target) {
      if (host === target) return;
      if (host) { ro.unobserve(host); io.unobserve(host); }
      host = target; target.append(el); ro.observe(target); io.observe(target); fit(); busy(0.3);
    },
    setMood(name) { m.setMood(name); busy(0.6); },
    play(name) { m.play(name); busy((m.motions[name]?.dur ?? 1) + 0.2); },
    setTie(t) { m.setTie(t); busy(0.1); },
    dispose() { host = null; cancelAnimationFrame(raf); raf = 0; ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', wake); renderer.dispose(); el.remove(); }
  };
}
