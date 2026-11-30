// 3D 마침이 묶음 만들기: client/machimi-3d.js → public/vendor/machimi-3d.js
// three.js r128(MIT)에서 쓰는 부품만 들어갑니다. 실행: npm run build:machimi
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
const license = readFileSync(new URL('../node_modules/three/LICENSE', import.meta.url), 'utf8').split('\n').slice(0, 3).join(' ').trim();
await build({
  entryPoints: [new URL('../client/machimi-3d.js', import.meta.url).pathname],
  outfile: new URL('../public/vendor/machimi-3d.js', import.meta.url).pathname,
  bundle: true, minify: true, format: 'esm', target: 'es2020', legalComments: 'none',
  banner: { js: `/* 마침이 3D: three.js r128 (${license}, https://github.com/mrdoob/three.js) + machimi.js. 생성 파일이니 고치지 마세요. */` }
});
console.log('public/vendor/machimi-3d.js');
