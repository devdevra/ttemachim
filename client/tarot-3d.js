// 나전 타로 3D 보기 묶음의 입구. scripts/build-tarot3d.mjs가 three.js r128(GLTFLoader 포함)과 함께
// public/vendor/tarot-3d.js로 묶습니다. 카드를 눌러 크게 볼 때만 불러옵니다.
// 카드 모델: public/assets/tarot/3d/<카드 id>.glb (Blender에서 만든 70×120mm 카드, 앞면·공통 뒷면 내장).
import {
  AmbientLight, Box3, Group, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer, sRGBEncoding
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * host 안에 캔버스를 만들고 카드를 뒷면에서 앞면으로 뒤집어 보여 줍니다.
 * reversed면 앞면이 거꾸로(180도) 섭니다. 끌면 좌우로 기울여 볼 수 있어요.
 * 반환: { ready: Promise, dispose() }
 */
export function showCard(host, url, { reversed = false, reducedMotion = false } = {}) {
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

  let card = null, raf = 0, start = 0, yaw = 0, target = 0, drag = null, disposed = false;
  const FLIP = reducedMotion ? 0 : 900;
  const fit = () => {
    const w = host.clientWidth || 300, h = host.clientHeight || 400;
    renderer.setSize(w, h, false); cam.aspect = w / h;
    // 카드(0.07 × 0.12 m)가 화면 높이의 약 86%를 채우도록
    const t = Math.tan(12 * Math.PI / 180), need = Math.max(0.12 / 0.86 / 2 / t, 0.07 / 0.86 / 2 / (t * cam.aspect));
    cam.position.set(0, 0, need); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(() => { fit(); draw(); }); ro.observe(host);
  const draw = () => { if (!raf && !disposed) raf = requestAnimationFrame(frame); };
  const ease = x => 1 - Math.pow(1 - x, 3);
  const frame = ts => {
    raf = 0; if (!card || disposed) return;
    if (!start) start = ts;
    const p = FLIP ? Math.min(1, (ts - start) / FLIP) : 1;
    // 뒷면(π)에서 앞면(0)으로, 살짝 들어 올렸다 내려놓기
    const flipY = Math.PI * (1 - ease(p));
    yaw += (target - yaw) * 0.18;
    card.rotation.set(-0.08 + Math.sin(p * Math.PI) * 0.18, flipY + yaw, reversed ? Math.PI : 0);
    card.position.z = Math.sin(p * Math.PI) * 0.02;
    renderer.render(scene, cam);
    if (p < 1 || Math.abs(target - yaw) > 0.001 || drag) raf = requestAnimationFrame(frame);
  };

  el.addEventListener('pointerdown', e => { drag = { x: e.clientX, t: target }; el.setPointerCapture?.(e.pointerId); draw(); });
  el.addEventListener('pointermove', e => { if (!drag) return; target = Math.max(-0.9, Math.min(0.9, drag.t + (e.clientX - drag.x) * 0.008)); draw(); });
  const end = () => { if (!drag) return; drag = null; target = 0; draw(); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);

  const ready = new Promise((resolve, reject) => {
    new GLTFLoader().load(url, gltf => {
      if (disposed) return resolve(false);
      const root = gltf.scene;
      // 모델 가운데를 원점으로, 카드 면이 카메라(+Z)를 보게
      const box = new Box3().setFromObject(root), c = box.getCenter(new Vector3()), size = box.getSize(new Vector3());
      root.position.sub(c);
      // Blender 내보내기는 Y-up이라 카드가 바닥에 누워(앞면 +Y) 있습니다. 세워서 앞면이 +Z(카메라)를 보게.
      const upright = new Group(); upright.add(root);
      if (size.y < size.z) upright.rotation.x = Math.PI / 2;
      const holder = new Group(); holder.add(upright);
      card = holder; scene.add(card); fit(); draw(); resolve(true);
    }, undefined, reject);
  });
  el.addEventListener('webglcontextlost', e => { e.preventDefault(); host.dataset.lost = '1'; });

  return {
    ready,
    dispose() { disposed = true; cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); renderer.forceContextLoss?.(); el.remove(); }
  };
}
