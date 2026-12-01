/* 마침이 (때마침 사주비서) 웹용 3D 캐릭터.
   machimi-3d-v01/build.py 의 치수를 그대로 옮겨 파츠를 분리했고, 표정과 모션을 코드로 구동합니다.
   사용: const m = mountMachimi(THREE, containerEl); m.setMood('happy'); m.play('wave'); m.setTie('#D75D47');
   three.js r128 이상(전역 THREE 또는 모듈)을 인자로 넘깁니다. 좌표: 위 +Y, 앞 +Z. */
(function (global) {
  'use strict';

  var MOODS = {
    calm:      { label: '기본',    eyes: 'open',   mouth: 'smile', armL: 'down', armR: 'wave' },
    happy:     { label: '기쁨',    eyes: 'arc',    mouth: 'open',  armL: 'down', armR: 'wave', fx: 'sparkle' },
    wink:      { label: '윙크',    eyes: 'wink',   mouth: 'smile', armL: 'down', armR: 'wave', tilt: -0.06 },
    surprised: { label: '놀람',    eyes: 'wide',   mouth: 'o',     armL: 'out',  armR: 'out',  fx: 'exclaim' },
    caution:   { label: '주의',    eyes: 'open',   mouth: 'wavy',  armL: 'down', armR: 'wave', brow: true, fx: 'sweat' },
    thinking:  { label: '생각 중', eyes: 'open',   mouth: 'small', armL: 'down', armR: 'chin', look: [0.022, 0.03], fx: 'dots', tilt: 0.07 },
    sad:       { label: '아쉬움',  eyes: 'open',   mouth: 'frown', armL: 'down', armR: 'down', brow: true, look: [0, -0.022] },
    sleepy:    { label: '졸림',    eyes: 'closed', mouth: 'o',     armL: 'down', armR: 'down', fx: 'bubbles', tilt: 0.09, mouthScale: 0.6 }
  };
  var MOTIONS = {
    wave:  { label: '손 인사',  dur: 1.8 },
    nod:   { label: '끄덕',     dur: 1.2 },
    shake: { label: '도리도리', dur: 1.3 },
    jump:  { label: '점프',     dur: 0.9 },
    tilt:  { label: '갸우뚱',   dur: 1.4 },
    spin:  { label: '빙글',     dur: 1.1 },
    bow:   { label: '꾸벅 인사', dur: 1.7 },
    cheer: { label: '만세',     dur: 1.5 }
  };
  var TIES = { wood: '#398477', fire: '#D75D47', earth: '#CC943E', metal: '#D2D6DD', water: '#315B9B' };

  function createMachimi(THREE, opts) {
    opts = opts || {};
    var reduce = !!opts.reducedMotion;
    function v3(x, y, z) { return new THREE.Vector3(x, y, z); }
    function mat(hex, rough, metal, coat, extra) {
      var m = new THREE.MeshPhysicalMaterial({ roughness: rough, metalness: metal || 0, clearcoat: coat || 0, clearcoatRoughness: 0.3 });
      m.color.set(hex).convertSRGBToLinear();
      if (extra) { for (var k in extra) m[k] = extra[k]; }
      return m;
    }
    var M = {
      cream: mat('#FFF1D7', 0.32, 0, 0.45), navy: mat('#253455', 0.30, 0, 0.6), ink: mat('#1A2137', 0.35, 0, 0.2),
      band: mat('#C95440', 0.49), gold: mat('#E5AE5D', 0.35, 0.27), ivory: mat('#FFF0C8', 0.36),
      blush: mat('#FFAF9A', 0.44), shoe: mat('#323F61', 0.44), tie: mat('#315B9B', 0.46, 0, 0.2),
      tongue: mat('#D75D47', 0.5), drop: mat('#8EC5E8', 0.2, 0, 0.6), spark: mat('#E5AE5D', 0.3, 0.3),
      bubble: mat('#DCE9F5', 0.2, 0, 0.6, { transparent: true, opacity: 0.8 })
    };
    M.navy.side = THREE.DoubleSide; M.band.side = THREE.DoubleSide; M.shoe.side = THREE.DoubleSide;
    M.tie.side = THREE.DoubleSide; M.blush.side = THREE.DoubleSide;

    var unitSphere = new THREE.SphereGeometry(1, 40, 28);
    var lowSphere = new THREE.SphereGeometry(1, 18, 12);
    function ell(p, s, m, low) {
      var o = new THREE.Mesh(low ? lowSphere : unitSphere, m);
      o.position.set(p[0], p[1], p[2]); o.scale.set(s[0], s[1], s[2]); return o;
    }
    // 몸통 앞면의 z (build.py front()). 얼굴 파츠를 표면에 붙이는 데 씁니다.
    function front(x, y, gap) {
      return 0.585 * Math.sqrt(Math.max(0.003, 1 - Math.pow(x / 0.79, 2) - Math.pow((y - 1.02) / 0.845, 2))) + (gap || 0);
    }
    function tube(pts2, r, m) {
      var g = new THREE.Group();
      var pts = pts2.map(function (p) { return v3(p[0], p[1], front(p[0], p[1], 0.01)); });
      var curve = new THREE.CatmullRomCurve3(pts);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, r, 8, false), m));
      [pts[0], pts[pts.length - 1]].forEach(function (p) { g.add(ell([p.x, p.y, p.z], [r, r, r], m, true)); });
      return g;
    }
    function lathe(prof, m, dx, dz) {
      var pts = prof.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
      var o = new THREE.Mesh(new THREE.LatheGeometry(pts, 64), m);
      o.scale.set(dx, 1, dz); return o;
    }

    var root = new THREE.Group();          // 외부에서 배치·회전
    var rig = new THREE.Group();           // 점프(y), 회전(y)
    var torso = new THREE.Group();         // 기울임(x,z), 스쿼시
    root.add(rig); rig.add(torso);

    // 발
    [-1, 1].forEach(function (s) {
      var sole = ell([s * 0.28, 0.072, 0.09], [0.233, 0.071, 0.249], M.shoe); sole.rotation.y = s * -0.11;
      var top = ell([s * 0.28, 0.132, 0.116], [0.228, 0.101, 0.244], M.cream); top.rotation.y = s * -0.11;
      rig.add(sole); rig.add(top);
    });
    // 몸통
    torso.add(ell([0, 1.02, 0], [0.79, 0.845, 0.585], M.cream));

    // 팔: 어깨 p 고정, 팔꿈치 q 와 손 e 를 포즈로 보간
    var POSE = {
      down: { q: [0.86, 0.73, 0.067], e: [0.878, 0.684, 0.115] },
      wave: { q: [0.825, 1.163, 0.084], e: [0.88, 1.30, 0.103] },
      up:   { q: [0.80, 1.27, 0.05], e: [0.83, 1.45, 0.06] },
      out:  { q: [0.90, 0.98, 0.10], e: [1.00, 1.06, 0.16] },
      chin: { q: [0.66, 0.80, 0.36], e: [0.47, 0.84, 0.52] }
    };
    var Z = v3(0, 0, 1);
    function makeArm(s) {
      var a = { s: s, p: s < 0 ? v3(-0.655, 0.91, 0.026) : v3(0.658, 0.98, 0.021), q: v3(0, 0, 0), e: v3(0, 0, 0) };
      a.sleeve = new THREE.Mesh(unitSphere, M.cream); a.mitten = ell([0, 0, 0], [0.141, 0.145, 0.135], M.cream);
      torso.add(a.sleeve); torso.add(a.mitten);
      return a;
    }
    function poseVec(name, key, s) { var p = POSE[name][key]; return v3(p[0] * s, p[1], p[2]); }
    function applyArm(a) {
      var d = a.q.clone().sub(a.p), len = d.length();
      a.sleeve.position.copy(a.p).add(a.q).multiplyScalar(0.5);
      a.sleeve.quaternion.setFromUnitVectors(Z, d.normalize());
      a.sleeve.scale.set(0.122, 0.131, len / 2 + 0.073);
      a.mitten.position.copy(a.e);
    }
    var armL = makeArm(-1), armR = makeArm(1);

    // 갓
    var hat = new THREE.Group(); hat.position.set(0, 1.74, 0); torso.add(hat);
    var hatIn = new THREE.Group(); hatIn.position.set(0, -1.74, 0); hat.add(hatIn);
    hatIn.add(lathe([[0.035, 1.742], [0.44, 1.734], [0.83, 1.711], [1.008, 1.717], [1.057, 1.732], [1.072, 1.755], [1.061, 1.773], [1.025, 1.781], [0.86, 1.768], [0.52, 1.759], [0.05, 1.769]], M.navy, 1.10, 0.79));
    hatIn.add(lathe([[1.053, 1.735], [1.062, 1.74], [1.066, 1.746], [1.06, 1.754], [1.055, 1.753]], M.shoe, 1.10, 0.79));
    hatIn.add(lathe([[0.44, 1.749], [0.454, 1.782], [0.453, 1.818], [0.385, 2.265], [0.367, 2.304], [0.326, 2.320], [0.180, 2.325], [0.001, 2.325]], M.navy, 1.10, 0.94));
    hatIn.add(lathe([[0.452, 1.807], [0.462, 1.814], [0.462, 1.828], [0.451, 1.880], [0.443, 1.896], [0.439, 1.898]], M.band, 1.10, 0.94));
    // 시계 배지 (바늘은 '생각 중'에 돕니다)
    hatIn.add(ell([0, 2.079, 0.388], [0.127, 0.127, 0.040], M.ink));
    var bezel = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.013, 8, 36), M.gold); bezel.position.set(0, 2.079, 0.425); hatIn.add(bezel);
    for (var k = 0; k < 4; k++) { var a4 = k * Math.PI / 2; hatIn.add(ell([0.081 * Math.sin(a4), 2.079 + 0.081 * Math.cos(a4), 0.427], [0.007, 0.007, 0.007], M.gold, true)); }
    function hand(len) {
      var g = new THREE.Group(); g.position.set(0, 2.079, 0.433);
      var geo = new THREE.CylinderGeometry(0.011, 0.011, len, 8); geo.translate(0, len / 2, 0);
      g.add(new THREE.Mesh(geo, M.ivory)); g.add(ell([0, len, 0], [0.011, 0.011, 0.011], M.ivory, true));
      hatIn.add(g); return g;
    }
    var minute = hand(0.062), hour = hand(0.056); hour.rotation.z = -Math.PI / 2;
    hatIn.add(ell([0, 2.079, 0.439], [0.014, 0.014, 0.011], M.ivory, true));

    // 얼굴
    var EYE_Y = 1.172, EYE_X = 0.220;
    var eyes = [-1, 1].map(function (s) {
      var x = s * EYE_X, g = new THREE.Group();
      var ball = ell([0, 0, 0], [0.045, 0.077, 0.034], M.ink); ball.rotation.y = s * 0.21; ball.rotation.z = s * 0.065;
      g.add(ball); g.add(ell([-0.011, 0.026, 0.031], [0.012, 0.014, 0.006], M.ivory, true));
      torso.add(g);
      var arc = [], shut = [];
      for (var i = -3; i <= 3; i++) {
        var t = i / 3;
        arc.push([x + t * 0.062, EYE_Y - 0.022 + 0.05 * (1 - t * t)]);
        shut.push([x + t * 0.062, EYE_Y + 0.012 - 0.03 * (1 - t * t)]);
      }
      var arcM = tube(arc, 0.019, M.ink), shutM = tube(shut, 0.017, M.ink);
      var inner = [x - s * 0.07, EYE_Y + 0.165], outer = [x + s * 0.06, EYE_Y + 0.125];
      var brow = tube([inner, [(inner[0] + outer[0]) / 2, (inner[1] + outer[1]) / 2 + 0.004], outer], 0.014, M.ink);
      torso.add(arcM); torso.add(shutM); torso.add(brow);
      return { s: s, x: x, g: g, arc: arcM, shut: shutM, brow: brow, lx: 0, ly: 0, sy: 1, sc: 1 };
    });
    [-1, 1].forEach(function (s) {
      var cx = s * 0.338, cy = 1.016, pos = [cx, cy, front(cx, cy, 0.0025)], idx = [];
      for (var i = 0; i < 32; i++) {
        var a = 2 * Math.PI * i / 32, x = cx + 0.103 * Math.cos(a), y = cy + 0.047 * Math.sin(a);
        pos.push(x, y, front(x, y, 0.003)); idx.push(0, 1 + i, 1 + ((i + 1) % 32));
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      torso.add(new THREE.Mesh(geo, M.blush));
    });
    var smilePts = [[-0.125, 1.016], [-0.09, 0.968], [-0.047, 0.942], [0, 0.933], [0.047, 0.942], [0.09, 0.968], [0.125, 1.016]];
    var mouthPivot = new THREE.Group(); mouthPivot.position.set(0, 0.965, front(0, 0.965, 0)); torso.add(mouthPivot);
    var mouthIn = new THREE.Group(); mouthIn.position.copy(mouthPivot.position).multiplyScalar(-1); mouthPivot.add(mouthIn);
    var mouths = {
      smile: tube(smilePts, 0.022, M.ink),
      frown: tube(smilePts.map(function (p) { return [p[0] * 0.85, 1.935 - p[1]]; }), 0.022, M.ink),
      small: tube([[-0.055, 0.985], [0, 0.962], [0.055, 0.985]], 0.021, M.ink),
      wavy: tube([[-0.11, 0.972], [-0.073, 0.992], [-0.037, 0.970], [0, 0.992], [0.037, 0.970], [0.073, 0.992], [0.11, 0.972]], 0.02, M.ink),
      open: new THREE.Group(), o: new THREE.Group()
    };
    mouths.open.add(ell([0, 0.968, front(0, 0.968, -0.004)], [0.112, 0.078, 0.03], M.ink));
    mouths.open.add(ell([0, 0.936, front(0, 0.936, 0.012)], [0.064, 0.034, 0.02], M.tongue));
    mouths.o.add(ell([0, 0.96, front(0, 0.96, -0.002)], [0.05, 0.062, 0.026], M.ink));
    for (var mk in mouths) mouthIn.add(mouths[mk]);

    // 넥타이
    var bow = new THREE.Group(); torso.add(bow);
    [-1, 1].forEach(function (sign) {
      var steps = [[0.022, 0.035, 0.030], [0.076, 0.049, 0.065], [0.149, 0.049, 0.097], [0.217, 0.035, 0.111], [0.244, 0.017, 0.096], [0.247, 0.004, 0.070]];
      var N = 20, pos = [], idx = [];
      steps.forEach(function (st) {
        for (var i = 0; i < N; i++) {
          var a = i * 2 * Math.PI / N;
          pos.push(sign * st[0], 0.573 + st[2] * Math.sin(a) + 0.058 * st[0], 0.529 + st[1] * Math.cos(a) - 0.10 * st[0]);
        }
      });
      for (var j = 0; j < steps.length - 1; j++) for (var i2 = 0; i2 < N; i2++) {
        var a0 = j * N + i2, b0 = j * N + (i2 + 1) % N, c0 = (j + 1) * N + (i2 + 1) % N, d0 = (j + 1) * N + i2;
        if (sign > 0) idx.push(a0, b0, c0, a0, c0, d0); else idx.push(a0, c0, b0, a0, d0, c0);
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      bow.add(new THREE.Mesh(geo, M.tie));
    });
    bow.add(ell([0, 0.575, 0.568], [0.079, 0.073, 0.066], M.tie));

    // 효과: 반짝임, 땀, 방울, 생각 점, 느낌표
    var fx = {};
    function fxGroup(name) { var g = new THREE.Group(); g.userData.k = 0; g.visible = false; rig.add(g); fx[name] = g; return g; }
    var sp = fxGroup('sparkle'), octa = new THREE.OctahedronGeometry(1);
    [[-1.3, 1.4, 0.25, 0.13], [1.32, 0.95, 0.25, 0.10], [1.22, 2.35, 0.1, 0.14], [-1.05, 2.3, 0.1, 0.10]].forEach(function (p) {
      var o = new THREE.Mesh(octa, M.spark); o.position.set(p[0], p[1], p[2]); o.userData.s = p[3]; sp.add(o);
    });
    var sw = fxGroup('sweat'), drop = new THREE.Group();
    drop.add(ell([0, 0, 0], [0.05, 0.055, 0.05], M.drop, true));
    var cone = new THREE.Mesh(new THREE.ConeGeometry(0.043, 0.09, 12), M.drop); cone.position.y = 0.07; drop.add(cone);
    sw.add(drop);
    var bb = fxGroup('bubbles'); for (var bi = 0; bi < 3; bi++) bb.add(ell([0, 0, 0], [1, 1, 1], M.bubble, true));
    var dt3 = fxGroup('dots');
    [[1.0, 1.98, 0.2, 0.045], [1.17, 2.17, 0.2, 0.065], [1.4, 2.42, 0.2, 0.095]].forEach(function (p) {
      var o = ell([p[0], p[1], p[2]], [p[3], p[3], p[3]], M.ink, true); o.userData.s = p[3]; dt3.add(o);
    });
    var ex = fxGroup('exclaim'), exIn = new THREE.Group(); exIn.position.set(1.12, 2.3, 0.1); exIn.rotation.z = -0.25; ex.add(exIn);
    var bar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.035, 0.3, 12), M.tongue); bar.position.y = 0.24; exIn.add(bar);
    exIn.add(ell([0, 0.39, 0], [0.055, 0.055, 0.055], M.tongue, true)); exIn.add(ell([0, 0, 0], [0.05, 0.05, 0.05], M.tongue, true));

    // 상태
    var mood = 'calm', motion = null, time = 0, kick = 0, blinkAt = 2.5, blink = 0, minuteA = 0, spinning = false;
    var cur = { y: 0, rx: 0, ry: 0, rz: 0, sq: 0 };
    function initArms() {
      armL.q.copy(poseVec(MOODS[mood].armL, 'q', -1)); armL.e.copy(poseVec(MOODS[mood].armL, 'e', -1));
      armR.q.copy(poseVec(MOODS[mood].armR, 'q', 1)); armR.e.copy(poseVec(MOODS[mood].armR, 'e', 1));
    }
    initArms();

    function applyFace() {
      var md = MOODS[mood];
      eyes.forEach(function (e) {
        var kind = md.eyes === 'wink' ? (e.s > 0 ? 'arc' : 'open') : (md.eyes === 'wide' ? 'open' : md.eyes);
        e.kind = kind; e.g.visible = kind === 'open'; e.arc.visible = kind === 'arc'; e.shut.visible = kind === 'closed';
        e.brow.visible = !!md.brow;
      });
      for (var k2 in mouths) mouths[k2].visible = k2 === md.mouth;
    }
    applyFace();

    function ease(u) { return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; }

    function update(dt) {
      dt = Math.min(dt, 0.05); time += dt;
      var md = MOODS[mood], k = 1 - Math.exp(-dt * 12), slow = 1 - Math.exp(-dt * 6);
      var tg = { y: 0, rx: 0, ry: 0, rz: md.tilt || 0, sq: 0 };
      var poseL = md.armL, poseR = md.armR, waveA = 0, direct = null;
      if (!reduce) tg.sq += Math.sin(time * (mood === 'sleepy' ? 1.3 : 2.1)) * (mood === 'sleepy' ? 0.02 : 0.012);
      if (motion) {
        motion.t += dt; var d = MOTIONS[motion.name].dur, u = Math.min(motion.t / d, 1), env = Math.sin(Math.PI * u);
        switch (motion.name) {
          case 'wave': poseR = 'wave'; waveA = Math.sin(motion.t * 13) * 0.38 * Math.min(1, env * 2); tg.rz += 0.05 * env; break;
          case 'nod': tg.rx = Math.max(0, Math.sin(u * Math.PI * 4)) * 0.2 * Math.min(1, env * 3); break;
          case 'shake': tg.ry = Math.sin(u * Math.PI * 5) * 0.42 * env; break;
          case 'tilt': tg.rz += Math.sin(Math.PI * u) * 0.24; break;
          case 'jump':
            if (u < 0.2) tg.sq = 0.14 * (u / 0.2);
            else if (u < 0.75) { var a = (u - 0.2) / 0.55; direct = { y: 0.55 * 4 * a * (1 - a) }; tg.sq = -0.09; }
            else tg.sq = 0.12 * (1 - (u - 0.75) / 0.25);
            break;
          case 'spin': direct = { ry: Math.PI * 2 * ease(u), y: 0.16 * env }; break;
          case 'bow': tg.rx = 0.5 * Math.pow(env, 0.6); poseL = 'down'; poseR = 'down'; break;
          case 'cheer': poseL = 'up'; poseR = 'up'; direct = { y: Math.abs(Math.sin(u * Math.PI * 2)) * 0.26 * (u < 1 ? 1 : 0) }; tg.sq = -0.04 * env; break;
        }
        if (u >= 1) motion = null;
      }
      kick *= Math.exp(-dt * 9); tg.sq += kick;
      cur.rx += (tg.rx - cur.rx) * k; cur.rz += (tg.rz - cur.rz) * k; cur.sq += (tg.sq - cur.sq) * k;
      cur.y = direct && direct.y != null ? direct.y : cur.y + (0 - cur.y) * k;
      cur.ry = direct && direct.ry != null ? direct.ry : (motion && motion.name === 'shake' ? cur.ry + (tg.ry - cur.ry) * k : (Math.abs(cur.ry) > 6 ? 0 : cur.ry + (0 - cur.ry) * k));
      rig.position.y = cur.y; rig.rotation.y = cur.ry;
      torso.rotation.x = cur.rx; torso.rotation.z = cur.rz;
      torso.scale.set(1 + cur.sq * 0.5, 1 - cur.sq, 1 + cur.sq * 0.5);
      hat.rotation.x = cur.rx * 0.35; hat.rotation.z = cur.rz * 0.5; hat.position.y = 1.74 - cur.sq * 0.25;

      // 팔
      [[armL, poseL], [armR, poseR]].forEach(function (pr) {
        var a = pr[0], q = poseVec(pr[1], 'q', a.s), e = poseVec(pr[1], 'e', a.s);
        if (a === armR && waveA) { q.sub(a.p).applyAxisAngle(Z, waveA * 0.6).add(a.p); e.sub(a.p).applyAxisAngle(Z, waveA).add(a.p); }
        a.q.lerp(q, k); a.e.lerp(e, k); applyArm(a);
      });

      // 눈: 시선, 깜박임
      if (!reduce) { blinkAt -= dt; if (blinkAt <= 0) { blink = 0.14; blinkAt = 2.4 + Math.random() * 2.6; } }
      blink = Math.max(0, blink - dt);
      eyes.forEach(function (e) {
        var lk = md.look || [0, 0];
        e.lx += (lk[0] - e.lx) * k; e.ly += (lk[1] - e.ly) * k;
        var x = e.x + e.lx, y = EYE_Y + e.ly;
        e.g.position.set(x, y, front(x, y, 0.004));
        var sy = blink > 0 ? 0.12 : 1, sc = md.eyes === 'wide' ? 1.22 : 1;
        e.sy += (sy - e.sy) * Math.min(1, k * 2.5); e.sc += (sc - e.sc) * k;
        e.g.scale.set(e.sc, e.sc * e.sy, e.sc);
      });
      var ms = md.mouthScale || 1; mouthPivot.scale.x += (ms - mouthPivot.scale.x) * k; mouthPivot.scale.y = mouthPivot.scale.x;

      // 시계 바늘
      if (mood === 'thinking' && !reduce) { minuteA -= dt * 4.2; spinning = true; }
      else if (spinning) { minuteA = minuteA % (Math.PI * 2); minuteA += (0 - minuteA) * slow; if (Math.abs(minuteA) < 0.01) { minuteA = 0; spinning = false; } }
      minute.rotation.z = minuteA; hour.rotation.z = -Math.PI / 2 + minuteA / 12;

      // 효과
      for (var name in fx) {
        var g = fx[name], on = md.fx === name ? 1 : 0;
        g.userData.k += (on - g.userData.k) * k; g.visible = g.userData.k > 0.02;
        if (!g.visible) continue;
        var kk = g.userData.k;
        if (name === 'sparkle') g.children.forEach(function (o, i) { var s = o.userData.s * kk * (0.75 + 0.35 * Math.sin(time * 5 + i * 1.7)); o.scale.set(s * 0.55, s, s * 0.55); o.rotation.y = time * 2 + i; });
        if (name === 'sweat') { var c = reduce ? 0.3 : (time * 0.7) % 1, sx = 0.5, sy2 = 1.52 - c * 0.16; drop.position.set(sx, sy2, front(sx, sy2, 0.05)); drop.scale.setScalar(kk * (1 - c * 0.3)); }
        if (name === 'bubbles') g.children.forEach(function (o, i) { var c2 = reduce ? (i + 1) / 4 : (time * 0.35 + i / 3) % 1; o.position.set(0.95 + c2 * 0.5 + Math.sin(c2 * 6 + i) * 0.05, 1.9 + c2 * 0.85, 0.2); var s2 = (0.04 + c2 * 0.09) * kk * (c2 > 0.9 ? (1 - c2) * 10 : 1); o.scale.setScalar(s2); });
        if (name === 'dots') g.children.forEach(function (o, i) { var s3 = o.userData.s * kk * (reduce ? 1 : (0.75 + 0.3 * Math.max(0, Math.sin(time * 4 - i * 0.9)))); o.scale.setScalar(s3); });
        if (name === 'exclaim') { exIn.scale.setScalar(kk * (1 + (reduce ? 0 : 0.06 * Math.sin(time * 9)))); }
      }
    }

    return {
      object: root, moods: MOODS, motions: MOTIONS, ties: TIES, update: update,
      get mood() { return mood; },
      get height() { return cur.y; },
      setMood: function (name) { if (!MOODS[name] || name === mood) return; mood = name; applyFace(); if (!reduce) kick = 0.07; },
      play: function (name) { if (!MOTIONS[name]) return; if (reduce && name !== 'wave' && name !== 'nod' && name !== 'tilt') return; motion = { name: name, t: 0 }; cur.ry = 0; },
      setTie: function (hex) { M.tie.color.set(TIES[hex] || hex).convertSRGBToLinear(); }
    };
  }

  // 캔버스, 조명, 그림자, 애니메이션 루프까지 한 번에 붙입니다. 좌우로 끌면 돌려 볼 수 있습니다.
  function mountMachimi(THREE, container, opts) {
    opts = opts || {};
    var mq = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var m = createMachimi(THREE, { reducedMotion: opts.reducedMotion != null ? opts.reducedMotion : !!(mq && mq.matches) });
    var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
    renderer.outputEncoding = THREE.sRGBEncoding; renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    var el = renderer.domElement; el.style.display = 'block'; el.style.width = '100%'; el.style.height = '100%'; el.style.touchAction = 'pan-y';
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', opts.label || '3D 캐릭터 마침이');
    container.appendChild(el);
    var scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd9ccb8, 0.62));
    var key = new THREE.DirectionalLight(0xfff4e6, 0.62); key.position.set(3, 5, 5); scene.add(key);
    var rim = new THREE.DirectionalLight(0xbfd0ff, 0.4); rim.position.set(-4, 3, -4); scene.add(rim);
    var fill = new THREE.DirectionalLight(0xffffff, 0.12); fill.position.set(-3, 1, 4); scene.add(fill);
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var cx = c.getContext('2d'), gr = cx.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, 'rgba(30,34,52,0.34)'); gr.addColorStop(1, 'rgba(30,34,52,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
    var shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.0), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.003; scene.add(shadow);
    var yaw = opts.yaw != null ? opts.yaw : -0.26; m.object.rotation.y = yaw; scene.add(m.object);
    function fit() {
      var w = container.clientWidth || 300, h = container.clientHeight || 300, asp = w / h, t = Math.tan(14 * Math.PI / 180);
      renderer.setSize(w, h, false); cam.aspect = asp;
      var d = Math.max(1.72 / t, 1.72 / (t * asp)); cam.position.set(0, 1.62, d); cam.lookAt(0, 1.32, 0); cam.updateProjectionMatrix();
    }
    fit();
    var ro = global.ResizeObserver ? new ResizeObserver(fit) : null; if (ro) ro.observe(container); else global.addEventListener('resize', fit);
    var drag = null;
    el.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, yaw: yaw }; try { el.setPointerCapture(e.pointerId); } catch (err) {} });
    el.addEventListener('pointermove', function (e) { if (drag) { yaw = Math.max(-1.3, Math.min(1.3, drag.yaw + (e.clientX - drag.x) * 0.01)); } });
    function end() { drag = null; } el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    var last = 0, raf = 0, alive = true;
    function frame(ts) {
      if (!alive) return; var dt = last ? (ts - last) / 1000 : 0.016; last = ts;
      m.update(dt); m.object.rotation.y += (yaw - m.object.rotation.y) * 0.2;
      var hgt = m.height; shadow.scale.setScalar(1 - Math.min(0.4, hgt * 0.5)); shadow.material.opacity = 1 - Math.min(0.5, hgt);
      renderer.render(scene, cam); raf = global.requestAnimationFrame(frame);
    }
    raf = global.requestAnimationFrame(frame);
    m.dispose = function () { alive = false; global.cancelAnimationFrame(raf); if (ro) ro.disconnect(); renderer.dispose(); if (el.parentNode) el.parentNode.removeChild(el); };
    m.renderer = renderer; m.setYaw = function (v) { yaw = v; };
    return m;
  }

  global.createMachimi = createMachimi; global.mountMachimi = mountMachimi;
  if (typeof module !== 'undefined' && module.exports) module.exports = { createMachimi: createMachimi, mountMachimi: mountMachimi };
})(typeof window !== 'undefined' ? window : this);
