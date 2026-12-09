# 때마침 글자 모양(원티드 산스 800, OFL)을 Lottie용 곡선으로 뽑습니다. 필요: pip install fonttools brotli
# 결과: assets/brand/wordmark-glyphs.json (scripts/build-splash-lottie.mjs가 읽음)
import json, os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.basePen import BasePen
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','public','assets','fonts','wanted-sans','WantedSansVariable.split.%d.woff2')
class LP(BasePen):
    def __init__(s,gs): super().__init__(gs); s.cs=[]; s.cur=None
    def _moveTo(s,p): s.cur={'v':[list(p)],'i':[[0,0]],'o':[[0,0]]}; s.cs.append(s.cur)
    def _lineTo(s,p): c=s.cur; c['v'].append(list(p)); c['i'].append([0,0]); c['o'].append([0,0])
    def _curveToOne(s,p1,p2,p3):
        c=s.cur; v=c['v'][-1]; c['o'][-1]=[p1[0]-v[0],p1[1]-v[1]]
        c['v'].append(list(p3)); c['i'].append([p2[0]-p3[0],p2[1]-p3[1]]); c['o'].append([0,0])
    def _qCurveToOne(s,p1,p2):
        p0=s._getCurrentPoint(); c1=(p0[0]+2/3*(p1[0]-p0[0]),p0[1]+2/3*(p1[1]-p0[1])); c2=(p2[0]+2/3*(p1[0]-p2[0]),p2[1]+2/3*(p1[1]-p2[1]))
        s._curveToOne(c1,c2,p2)
    def _closePath(s):
        c=s.cur
        if len(c['v'])>1 and c['v'][0]==c['v'][-1]:
            c['i'][0]=c['i'][-1]; c['v'].pop(); c['i'].pop(); o=c['o'].pop()
    _endPath=_closePath
out=[]; x=0
for ch,n in [('때',86),('마',88),('침',87)]:
    f=TTFont(D%n); f=instantiateVariableFont(f,{'wght':800})
    gs=f.getGlyphSet(); g=f.getBestCmap()[ord(ch)]; p=LP(gs); gs[g].draw(p)
    for c in p.cs:
        c['v']=[[a+x,-b] for a,b in c['v']]; c['i']=[[a,-b] for a,b in c['i']]; c['o']=[[a,-b] for a,b in c['o']]
    out.append(p.cs); x+=gs[g].width
    upm=f['head'].unitsPerEm
print(upm, x)
json.dump({'upm':upm,'adv':x,'glyphs':out},open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','assets','brand','wordmark-glyphs.json'),'w'))
