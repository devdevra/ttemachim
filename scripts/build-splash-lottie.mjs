// 때마침 앱 안 스플래시 Lottie(public/assets/brand/splash.json)를 만듭니다. `node scripts/build-splash-lottie.mjs`
// 360×640 화면(1px = 1dp), 60fps, 84프레임(1.4초). 첫 프레임은 안드로이드 시스템 스플래시와 똑같이
// 화면 가운데 지름 160dp 딥 틸 원 + 마침이 얼굴이라, 시스템 스플래시가 사라진 자리에서 그대로 이어집니다.
// 순서(v2, Codex 3D 그림과 합침): 멈춤(0~8) → 아이콘이 위로 커지며 흐려지고 그 자리에 3D 마침이 그림이 떠오름(8~30,
//       그림은 public/splash.js가 뒤에 깔고 같은 시간에 나타나게 함) → 글자 '때마침' 아래쪽 빈 곳에서 올라옴(24~44)
//       → 마침표 톡(44~56). 그림 아래 35%가 비어 있어 글자 자리(y 약 492dp, 화면 가운데에서 +172dp)로 씁니다.
// 얼굴 좌표는 scripts/build-brand.mjs PARTS와 같은 108 캔버스입니다.
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const W=JSON.parse(fs.readFileSync(path.join(ROOT,'assets/brand/wordmark-glyphs.json')));
const hex=h=>[1,3,5].map(i=>+(parseInt(h.slice(i,i+2),16)/255).toFixed(4)).concat(1);
const C={T:'#09695D',INK:'#152D32',CREAM:'#F7FBF0',MINT:'#BCE7AC',GOLD:'#E0B354',CORAL:'#E8735A',NAVY:'#22385E',CHEEK:'#F2A5A0'};
const S=v=>({a:0,k:v});
const ease={o:{x:[.33],y:[0]},i:{x:[.2],y:[1]}};
const A=(kf)=>({a:1,k:kf.map(([t,s],j)=>j<kf.length-1?{t,s:Array.isArray(s)?s:[s],...ease}:{t,s:Array.isArray(s)?s:[s]})});
const tr=(o={})=>({ty:'tr',p:S([0,0]),a:S([0,0]),s:S([100,100]),r:S(0),o:S(100),sk:S(0),sa:S(0),...o});
const fl=(c,o=100)=>({ty:'fl',c:S(hex(c)),o:S(o),r:1});
const st=(c,w)=>({ty:'st',c:S(hex(c)),o:S(100),w:S(w),lc:2,lj:2});
const el=(x,y,w,h)=>({ty:'el',p:S([x,y]),s:S([w,h]),d:1});
const rc=(x,y,w,h,r)=>({ty:'rc',p:S([x,y]),s:S([w,h]),r:S(r),d:1});
const sh=(v,i,o,c=true)=>({ty:'sh',ks:S({c,v,i,o})});
const gr=(it,t)=>({ty:'gr',it:[...it,tr(t)]});
const OP=84;
let ind=0;
const layer=(nm,shapes,ks={},extra={})=>({ddd:0,ind:++ind,ty:shapes?4:3,nm,sr:1,ks:{o:S(100),r:S(0),p:S([0,0,0]),a:S([0,0,0]),s:S([100,100,100]),...ks},ao:0,...(shapes?{shapes}:{}),ip:0,op:OP,st:0,bm:0,...extra});
// icon root (null): 108-unit icon space, 222% = adaptive 108 → 240dp (Android 12 splash with icon background)
const Y0=320, Y1=185, S0=222.2, S1=270;
const root=layer('icon-root',null,{a:S([54,54,0]),p:A([[0,[180,Y0,0]],[8,[180,Y0,0]],[30,[180,Y1,0]]]),s:A([[0,[S0,S0,100]],[8,[S0,S0,100]],[30,[S1,S1,100]]])});
const FADE=A([[0,100],[12,100],[28,0]]);
const R=root.ind; const child=(nm,shapes,ks={})=>layer(nm,shapes,{o:FADE,...ks},{parent:R}); // 부모 null의 투명도는 자식에 안 넘어가서 각자 흐려짐
const hat=child('hat',[
  gr([el(54,46,58,10),fl(C.NAVY)]),
  gr([el(54,34,6.4,6.4),fl(C.CREAM),st(C.GOLD,1.3)]),
  gr([rc(54,41,28,4,0),fl(C.CORAL)]),
  gr([rc(54,36.5,28,19,7),fl(C.NAVY)])],
 {});
const eyes=child('eyes',[gr([el(47.5,61,4,5.4),fl(C.INK)]),gr([el(60.5,61,4,5.4),fl(C.INK)])]);
const face=child('face',[
  gr([sh([[49.5,67.5],[58.5,67.5]],[[0,0],[-3,2.67]],[[3,2.67],[0,0]],false),st(C.INK,2.2)]),
  gr([el(43.5,66.5,6,3.6),fl(C.CHEEK,85)]),gr([el(64.5,66.5,6,3.6),fl(C.CHEEK,85)]),
  gr([el(54,63,40,40),fl(C.CREAM)])]);
const disc=child('teal-disc',[gr([el(54,54,72,72),fl(C.T)])]);
// wordmark
const upm=W.upm, track=-0.04*upm, wmS=54/upm*100; // 글자 크기 약 54px(em)
let gi=0; const glyphShapes=[];
W.glyphs.forEach((cs,j)=>{const dx=j*track; glyphShapes.push(gr([...cs.map(c=>sh(c.v.map(([x,y])=>[x+dx,y]),c.i,c.o)),fl(C.INK)]))});
// bbox
let xs=[],ys=[];W.glyphs.forEach((cs,j)=>cs.forEach(c=>c.v.forEach(([x,y])=>{xs.push(x+j*track);ys.push(y)})));
const bx=[Math.min(...xs),Math.max(...xs)], by=[Math.min(...ys),Math.max(...ys)];
const cx=(bx[0]+bx[1])/2, cy=(by[0]+by[1])/2, wmW=(bx[1]-bx[0])*wmS/100;
const dotR=4.6, gap=4, wmX=180-(dotR*2+gap)/2;
const wm=layer('wordmark',[gr(glyphShapes)],{a:S([cx,cy,0]),p:A([[24,[wmX,508,0]],[44,[wmX,492,0]]]),s:S([wmS,wmS,100]),o:A([[24,0],[40,100]])});
const dot=layer('dot',[gr([el(0,0,dotR*2,dotR*2),fl(C.T)])],{p:S([wmX+wmW/2+gap+dotR,492+(by[1]-cy)*wmS/100-dotR,0]),s:A([[44,[0,0,100]],[51,[135,135,100]],[56,[100,100,100]]])});
const anim={v:'5.12.2',fr:60,ip:0,op:OP,w:360,h:640,nm:'ttemachim-splash',ddd:0,assets:[],layers:[dot,wm,hat,eyes,face,disc,root]};
const OUT=path.join(ROOT,'public/assets/brand/splash.json');
fs.writeFileSync(OUT,JSON.stringify(anim));
console.log('splash.json',(fs.statSync(OUT).size/1024).toFixed(1)+'KB');
