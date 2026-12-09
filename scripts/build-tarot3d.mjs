// 나전 타로 3D 보기 묶음 만들기: client/tarot-3d.js → public/vendor/tarot-3d.js
// three.js r128(MIT)의 필요한 부품과 GLTFLoader만 들어갑니다. 실행: npm run build:tarot3d
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
const license = readFileSync(new URL('../node_modules/three/LICENSE', import.meta.url), 'utf8').split('\n').slice(0, 3).join(' ').trim();
await build({
  entryPoints: [new URL('../client/tarot-3d.js', import.meta.url).pathname],
  outfile: new URL('../public/vendor/tarot-3d.js', import.meta.url).pathname,
  bundle: true, minify: true, format: 'esm', target: 'es2020', legalComments: 'none',
  banner: { js: `/* 나전 타로 3D: three.js r128 (${license}, https://github.com/mrdoob/three.js) + GLTFLoader. 생성 파일이니 고치지 마세요. */` }
});
console.log('public/vendor/tarot-3d.js');
