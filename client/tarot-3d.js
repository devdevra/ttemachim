// 나전 타로 3D 보기 묶음의 입구. scripts/build-tarot3d.mjs가 three.js r128(GLTFLoader 포함)과 함께
// public/vendor/tarot-3d.js로 묶습니다. 카드를 뽑거나 크게 볼 때만 불러옵니다.
// 카드 모델은 78장이 모두 같은 모양이라 하나(public/assets/tarot/card.glb, 70×120×0.8mm, 그림 자리만 있음)만 받고,
// 앞면 그림(lg/<카드 id>.webp)과 공통 뒷면(lg/back.webp)을 불러와 끼웁니다. 같은 파일은 브라우저가 한 번만 받아요.
import {
  AdditiveBlending, AmbientLight, Box3, BufferGeometry, CanvasTexture, DirectionalLight, Float32BufferAttribute, Group,
  HemisphereLight, PerspectiveCamera, TextureLoader, Points, PointsMaterial, Scene, Vector3, WebGLRenderer, sRGBEncoding
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// 가운데가 밝은 둥근 빛 그림(후광, 금가루 알갱이에 함께 씀)
function glowTexture(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, inner); r.addColorStop(0.35, outer); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c); t.encoding = sRGBEncoding; return t;
}

const clamp01 = x => Math.max(0, Math.min(1, x));
const ease = x => 1 - Math.pow(1 - x, 3);
const easeInOut = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;

/**
 * host 안에 캔버스를 만들고 카드를 보여 줍니다.
 * mode 'draw': 아래에서 뒷면으로 떠올라 빛과 금가루가 터지며 앞면으로 뒤집힘(약 2초).
 * mode 'view': 뒷면에서 앞면으로 바로 뒤집기(0.9초).
 * reversed면 앞면이 거꾸로(180도) 섭니다. 끌면 좌우로 기울여 볼 수 있어요.
 * 반환: { ready: Promise<boolean> (모델이 뜨면), done: Promise (앞면이 다 보이면), dispose() }
 */
export function showCard(host, { model, front, back }, { reversed = false, reducedMotion = false, mode = 'view' } = {}) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.outputEncoding = sRGBEncoding; renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.physicallyCorrectLights = true;
  const el = renderer.domElement; el.className = 'tarot-3d-canvas'; el.setAttribute('aria-hidden', 'true');
  host.append(el);

  const scene = new Scene(), cam = new PerspectiveCamera(24, 1, 0.01, 10);
  scene.add(new HemisphereLight(0xfff6e8, 0x1b2747, 1.4));
  scene.add(new AmbientLight(0xffffff, 0.35));
  const key = new DirectionalLight(0xfff1dc, 2.6); key.position.set(0.6, 0.9, 1.2); scene.add(key);
  const rim = new DirectionalLight(0xc7d6ff, 1.2); rim.position.set(-1, 0.4, -0.6); scene.add(rim);

  const draw = mode === 'draw' && !reducedMotion;
  // 카드 뒤 후광은 캔버스 뒤 CSS(.tv-glow)가 맡아요(캔버스는 투명).
  // 금가루: 뒤집히는 순간 카드 둘레에서 터져 위로 흩어짐
  const N = draw ? 160 : 0, pos = new Float32Array(N * 3), vel = new Float32Array(N * 3);
  let dust = null;
  if (N) {
    for (let i = 0; i < N; i++) {
      // 카드 테두리 바로 바깥, 카드보다 앞쪽에서 출발해 바깥으로 퍼짐
      const a = Math.random() * Math.PI * 2, s = 0.05 + Math.random() * 0.11, r = 0.9 + Math.random() * 0.25;
      pos[i * 3] = Math.cos(a) * 0.04 * r; pos[i * 3 + 1] = Math.sin(a) * 0.066 * r; pos[i * 3 + 2] = 0.008 + Math.random() * 0.025;
      vel[i * 3] = Math.cos(a) * s; vel[i * 3 + 1] = Math.sin(a) * s * 1.1 + 0.015; vel[i * 3 + 2] = Math.random() * 0.03;
    }
    const geo = new BufferGeometry(); geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    dust = new Points(geo, new PointsMaterial({ map: glowTexture('rgba(255,250,230,1)', 'rgba(240,200,110,.6)'), size: 0.0075, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, sizeAttenuation: true }));
    scene.add(dust);
  }

  // 시간표(ms). draw: 0~700 떠오름, 700~1700 뒤집기, 1150 빛 터짐. view: 0~900 뒤집기
  const RISE = draw ? 700 : 0, FLIP = reducedMotion ? 0 : (draw ? 1000 : 900), BURST = RISE + FLIP * 0.45, END = RISE + FLIP;
  const TAIL = draw ? 2600 : 0; // 터진 뒤 금가루가 사라지는 시간
  let card = null, raf = 0, start = 0, last = 0, yaw = 0, target = 0, drag = null, disposed = false, finished = false;
  let resolveDone; const done = new Promise(r => { resolveDone = r; });

  const fit = () => {
    const w = host.clientWidth || 300, h = host.clientHeight || 400;
    renderer.setSize(w, h, false); cam.aspect = w / h;
    // 카드(0.07 × 0.12 m)가 화면 높이의 약 84%를 채우도록
    const t = Math.tan(12 * Math.PI / 180), need = Math.max(0.12 / 0.84 / 2 / t, 0.07 / 0.84 / 2 / (t * cam.aspect));
    cam.position.set(0, 0, need); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(() => { fit(); kick(); }); ro.observe(host);
  const kick = () => { if (!raf && !disposed) raf = requestAnimationFrame(frame); };

  const frame = ts => {
    raf = 0; if (!card || disposed) return;
    if (!start) start = last = ts;
    const t = ts - start, dt = Math.min(0.05, (ts - last) / 1000); last = ts;
    const pr = RISE ? clamp01(t / RISE) : 1, pf = FLIP ? clamp01((t - RISE) / FLIP) : 1;
    // 떠오르기: 아래에서 뒷면으로, 살짝 흔들리며
    const rise = ease(pr);
    card.position.y = (1 - rise) * -0.055;
    card.position.z = (1 - rise) * -0.09 + Math.sin(pf * Math.PI) * 0.022;
    // 뒤집기: 뒷면(π)에서 앞면(0)으로
    const flip = draw ? easeInOut(pf) : ease(pf);
    yaw += (target - yaw) * 0.18;
    const sway = draw ? Math.sin(pr * Math.PI) * 0.25 : 0;
    card.rotation.set(-0.08 + Math.sin(pf * Math.PI) * 0.18, Math.PI * (1 - flip) + yaw + sway, reversed ? Math.PI : 0);
    // 빛이 카드 위를 쓸고 지나가 자개가 반짝이도록
    key.position.x = draw ? 0.6 - Math.sin(pf * Math.PI) * 1.4 : 0.6;
    if (draw) {
      const b = (t - BURST) / 1000; // 터진 뒤 지난 초
      if (dust && t >= BURST) {
        const p = dust.geometry.attributes.position;
        for (let i = 0; i < N * 3; i += 3) {
          pos[i] += vel[i] * dt; pos[i + 1] += vel[i + 1] * dt; pos[i + 2] += vel[i + 2] * dt;
          vel[i] *= 0.985; vel[i + 1] = vel[i + 1] * 0.985 + 0.012 * dt; vel[i + 2] *= 0.985;
        }
        p.needsUpdate = true;
        dust.material.opacity = b < 0.15 ? b / 0.15 : clamp01(1 - (b * 1000 - 150) / (TAIL - 150));
      }
    }
    renderer.render(scene, cam);
    if (!finished && t >= END) { finished = true; resolveDone(); }
    if (t < END + TAIL || Math.abs(target - yaw) > 0.001 || drag) raf = requestAnimationFrame(frame);
  };

  el.addEventListener('pointerdown', e => { drag = { x: e.clientX, t: target }; el.setPointerCapture?.(e.pointerId); kick(); });
  el.addEventListener('pointermove', e => { if (!drag) return; target = Math.max(-0.9, Math.min(0.9, drag.t + (e.clientX - drag.x) * 0.008)); kick(); });
  const end = () => { if (!drag) return; drag = null; target = 0; kick(); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);

  // 그림 한 장 불러오기. glTF 그림 좌표에 맞게 뒤집지 않고 sRGB로
  const tex = url => new Promise((res, rej) => new TextureLoader().load(url, t => {
    t.flipY = false; t.encoding = sRGBEncoding; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); res(t);
  }, undefined, rej));
  const textures = [];
  const ready = Promise.all([
    new Promise((res, rej) => new GLTFLoader().load(model, res, undefined, rej)), tex(front), tex(back)
  ]).then(([gltf, ft, bt]) => {
    textures.push(ft, bt);
    if (disposed) return false;
    const root = gltf.scene;
    // 그림 자리(M_Art_Front / M_Art_Back, 빛을 받지 않는 발광 재질)에 이 카드의 그림을 끼움
    root.traverse(o => {
      for (const m of [].concat(o.material || [])) {
        const t = m.name === 'M_Art_Front' ? ft : m.name === 'M_Art_Back' ? bt : null;
        if (!t) continue;
        m.emissiveMap?.dispose(); m.emissiveMap = t; m.needsUpdate = true;
      }
    });
    // 모델 가운데를 원점으로, 카드 면이 카메라(+Z)를 보게
    const box = new Box3().setFromObject(root), c = box.getCenter(new Vector3()), size = box.getSize(new Vector3());
    root.position.sub(c);
    // Blender 내보내기는 Y-up이라 카드가 바닥에 누워(앞면 +Y) 있습니다. 세워서 앞면이 +Z(카메라)를 보게.
    const upright = new Group(); upright.add(root);
    if (size.y < size.z) upright.rotation.x = Math.PI / 2;
    const holder = new Group(); holder.add(upright);
    card = holder; scene.add(card); fit(); kick(); return true;
  });
  el.addEventListener('webglcontextlost', e => { e.preventDefault(); host.dataset.lost = '1'; resolveDone(); });

  return {
    ready, done,
    dispose() {
      disposed = true; cancelAnimationFrame(raf); ro.disconnect(); resolveDone();
      textures.forEach(t => t.dispose());
      if (dust) { dust.geometry.dispose(); dust.material.map.dispose(); dust.material.dispose(); }
      renderer.dispose(); renderer.forceContextLoss?.(); el.remove();
    }
  };
}
