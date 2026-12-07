// 때마침 앱 안 스플래시 Lottie(public/assets/brand/splash.json)를 만듭니다. `node scripts/build-splash-lottie.mjs`
// 360×640 화면(1px = 1dp), 60fps, 100프레임(약 1.7초). 첫 프레임은 안드로이드 시스템 스플래시와 똑같이
// 화면 가운데 지름 160dp 딥 틸 원 + 마침이 얼굴이라, 시스템 스플래시가 사라진 자리에서 그대로 이어집니다.
// 순서: 멈춤(0~10) → 아이콘이 위로 작아짐(10~34) → 모자 들어 인사(18~62) → 글자 '때마침' 올라옴(26~46)
//       → 마침표 톡(46~60) → 반짝(44~92), 눈 깜빡(64~72).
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
const OP=100;
let ind=0;
const layer=(nm,shapes,ks={},extra={})=>({ddd:0,ind:++ind,ty:shapes?4:3,nm,sr:1,ks:{o:S(100),r:S(0),p:S([0,0,0]),a:S([0,0,0]),s:S([100,100,100]),...ks},ao:0,...(shapes?{shapes}:{}),ip:0,op:OP,st:0,bm:0,...extra});
// icon root (null): 108-unit icon space, 222% = adaptive 108 → 240dp (Android 12 splash with icon background)
const Y0=320, Y1=258, S0=222.2, S1=176;
const root=layer('icon-root',null,{a:S([54,54,0]),p:A([[0,[180,Y0,0]],[10,[180,Y0,0]],[34,[180,Y1,0]]]),s:A([[0,[S0,S0,100]],[10,[S0,S0,100]],[34,[S1,S1,100]]])});
const R=root.ind; const child=(nm,shapes,ks={})=>layer(nm,shapes,ks,{parent:R});
// sparkle: four-point star pops near hat
const spark=child('sparkle',[gr([sh([[0,-7],[7,0],[0,7],[-7,0]],[[-.6,3.4],[-3.4,-.6],[.6,-3.4],[3.4,.6]],[[.6,3.4],[-3.4,.6],[-.6,-3.4],[3.4,-.6]]),fl(C.MINT)])],
 {p:S([76,28,0]),s:A([[44,[0,0,100]],[54,[120,120,100]],[62,[100,100,100]],[80,[100,100,100]],[92,[0,0,100]]]),r:A([[44,-30],[62,0],[92,40]])});
const hat=child('hat',[
  gr([el(54,46,58,10),fl(C.NAVY)]),
  gr([el(54,34,6.4,6.4),fl(C.CREAM),st(C.GOLD,1.3)]),
  gr([rc(54,41,28,4,0),fl(C.CORAL)]),
  gr([rc(54,36.5,28,19,7),fl(C.NAVY)])],
 {a:S([54,46,0]),p:A([[0,[54,46,0]],[18,[54,46,0]],[30,[52,39,0]],[44,[52,39,0]],[56,[54,46.6,0]],[62,[54,46,0]]]),r:A([[0,0],[18,0],[30,-16],[44,-16],[56,2],[62,0]])});
const eyes=child('eyes',[gr([el(47.5,61,4,5.4),fl(C.INK)]),gr([el(60.5,61,4,5.4),fl(C.INK)])],
 {a:S([54,61,0]),p:S([54,61,0]),s:A([[0,[100,100,100]],[64,[100,100,100]],[68,[100,10,100]],[72,[100,100,100]]])});
const face=child('face',[
  gr([sh([[49.5,67.5],[58.5,67.5]],[[0,0],[-3,2.67]],[[3,2.67],[0,0]],false),st(C.INK,2.2)]),
  gr([el(43.5,66.5,6,3.6),fl(C.CHEEK,85)]),gr([el(64.5,66.5,6,3.6),fl(C.CHEEK,85)]),
  gr([el(54,63,40,40),fl(C.CREAM)])]);
const disc=child('teal-disc',[gr([el(54,54,72,72),fl(C.T)])]);
// wordmark
const upm=W.upm, track=-0.04*upm, wmS=50/upm*100; // ~44px em
let gi=0; const glyphShapes=[];
W.glyphs.forEach((cs,j)=>{const dx=j*track; glyphShapes.push(gr([...cs.map(c=>sh(c.v.map(([x,y])=>[x+dx,y]),c.i,c.o)),fl(C.INK)]))});
// bbox
let xs=[],ys=[];W.glyphs.forEach((cs,j)=>cs.forEach(c=>c.v.forEach(([x,y])=>{xs.push(x+j*track);ys.push(y)})));
const bx=[Math.min(...xs),Math.max(...xs)], by=[Math.min(...ys),Math.max(...ys)];
const cx=(bx[0]+bx[1])/2, cy=(by[0]+by[1])/2, wmW=(bx[1]-bx[0])*wmS/100;
const dotR=4.6, gap=4, wmX=180-(dotR*2+gap)/2;
const wm=layer('wordmark',[gr(glyphShapes)],{a:S([cx,cy,0]),p:A([[26,[wmX,384,0]],[46,[wmX,368,0]]]),s:S([wmS,wmS,100]),o:A([[26,0],[44,100]])});
const dot=layer('dot',[gr([el(0,0,dotR*2,dotR*2),fl(C.T)])],{p:S([wmX+wmW/2+gap+dotR,368+(by[1]-cy)*wmS/100-dotR,0]),s:A([[46,[0,0,100]],[54,[135,135,100]],[60,[100,100,100]]])});
const anim={v:'5.12.2',fr:60,ip:0,op:OP,w:360,h:640,nm:'ttemachim-splash',ddd:0,assets:[],layers:[dot,wm,spark,hat,eyes,face,disc,root]};
const OUT=path.join(ROOT,'public/assets/brand/splash.json');
fs.writeFileSync(OUT,JSON.stringify(anim));
console.log('splash.json',(fs.statSync(OUT).size/1024).toFixed(1)+'KB');
